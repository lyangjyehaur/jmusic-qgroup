import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { z } from 'zod';
import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { GroupAccessSync, GroupBindingStart, GroupBindingConfirm, GroupAccessRevoke, type GroupAccessStatus } from '@qgroup/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Security } from './security';
import type { AdminSecurity } from './admin-security';
import { apiFailure } from './error-response';
import { withApiError } from './error-display';
import { clientAddress } from './client-address';
import { redactRequestURL } from './request-log';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const Config = z.object({ mode: z.enum(['off','observe','enforce']), sourceId: z.string().uuid(), token: z.string().regex(/^[A-Za-z0-9_-]{32,256}$/), groups: z.array(z.object({ ref: z.string().regex(/^[a-f0-9]{24}$/), label: z.string().min(1).max(80) }).strict()).min(1).max(20), maxAgeSeconds: z.number().int().min(60).max(3600).default(900), enforcementVerified: z.boolean().default(false) }).strict();
export type GroupAccessConfig = z.infer<typeof Config>;
export function groupAccessConfig(env: NodeJS.ProcessEnv) {
  const path = env.QGROUP_GROUP_ACCESS_CONFIG;
  if (!path) return undefined;
  if (!path.startsWith('/') || !lstatSync(path).isFile() || lstatSync(path).mode & 0o077) throw Error('Group access config requires a private absolute regular file');
  return Config.parse(JSON.parse(readFileSync(path,'utf8')));
}
type Binding = { group_ref: string; member_ref: string; qq_tail: string; revoked: number; revision: number };
type Challenge = { code_hash: string; group_ref: string; expires_at: string; member_ref: string|null; qq_tail: string|null; status: 'pending'|'observed'|'used' };
export function createGroupAccess(db: DB, security: Security, admin: AdminSecurity, now: () => Date, input?: GroupAccessConfig) {
  const config = input && Config.parse(input);
  if (config && (new Set(config.groups.map(g=>g.ref)).size !== config.groups.length || config.mode === 'enforce' && !config.enforcementVerified)) throw Error('Group access enforcement requires verified membership transport and reconciliation');
  const mode = config?.mode ?? 'off';
  const fresh = (stamp: string) => { const age = now().getTime()-Date.parse(stamp); return Number.isFinite(age) && age >= -30000 && age <= (config?.maxAgeSeconds ?? 900)*1000; };
  function state(binding: Binding): 'present'|'left'|'revoked'|'unconfirmed' {
    if (binding.revoked) return 'revoked';
    const member = db.prepare('SELECT present,confirmed_at FROM group_access_members WHERE group_ref=? AND member_ref=?').get(binding.group_ref,binding.member_ref) as {present:number;confirmed_at:string}|undefined;
    if (member && !member.present) return 'left';
    const source = config && db.prepare('SELECT online,gap,updated_at FROM group_access_sources WHERE source_id=?').get(config.sourceId) as {online:number;gap:number;updated_at:string}|undefined;
    return member?.present && fresh(member.confirmed_at) && source?.online && !source.gap && fresh(source.updated_at) ? 'present' : 'unconfirmed';
  }
  function status(userId?: string): z.infer<typeof GroupAccessStatus> {
    const bindings = userId ? db.prepare('SELECT * FROM group_access_bindings WHERE user_id=?').all(userId) as Binding[] : [];
    const groups = (config?.groups ?? []).map(group=> { const b = bindings.find(b=>b.group_ref===group.ref); return {...group, bound:!!b, qqTail:b?.qq_tail??'', state:b?state(b):'unbound' as const}; });
    const administrator = !!userId && !!db.prepare('SELECT 1 FROM user_admin_roles WHERE user_id=? AND is_admin=1').get(userId);
    const reason = mode === 'off' ? 'open' : administrator ? 'administrator' : !userId ? 'login_required' : groups.some(g=>g.state==='present') ? 'eligible' : groups.some(g=>g.state==='revoked') ? 'revoked' : groups.some(g=>g.state==='left') ? 'left' : groups.some(g=>g.bound) ? 'unconfirmed' : 'binding_required';
    return {mode,allowed:mode!=='enforce'||reason==='administrator'||reason==='eligible',reason,groups};
  }
  function requireMember(request: FastifyRequest, write = false) {
    const device = write ? security.write(request) : security.scoped(request);
    if (device.kind !== 'member') throw withApiError(new DomainError('LOGIN_REQUIRED','請先使用 QQ 登入。',401));
    security.assertAllowed(device.id);
    if (!db.prepare("SELECT 1 FROM external_identities WHERE provider='qq' AND user_id=?").get(device.id)) throw withApiError(new DomainError('QQ_BINDING_REQUIRED','請先完成網站 QQ 登入或綁定。',403));
    return device;
  }
  function challenge(userId: string) {
    const row = db.prepare('SELECT * FROM group_access_challenges WHERE user_id=? AND expires_at>?').get(userId,now().toISOString()) as Challenge|undefined;
    return row ? {codeHash:row.code_hash,groupRef:row.group_ref,expiresAt:row.expires_at,status:row.status,memberRef:row.member_ref,qqTail:row.qq_tail} : {codeHash:'',groupRef:'',expiresAt:'',status:'missing' as const,memberRef:null,qqTail:null};
  }
  const audit = (userId: string, groupRef: string, action: string, actor: string) => db.prepare('INSERT INTO group_access_audit(user_id,group_ref,action,actor,created_at) VALUES(?,?,?,?,?)').run(userId,groupRef,action,actor,now().toISOString());
  function sync(request: FastifyRequest, event: z.infer<typeof GroupAccessSync>) {
    if (!config || mode === 'off') throw withApiError(new DomainError('GROUP_SYNC_DISABLED','群同步尚未啟用。',503));
    const auth = request.headers.authorization;
    const count=request.raw.rawHeaders.filter((h,i)=>i%2===0&&h.toLowerCase()==='authorization').length;
    if (count!==1 || typeof auth !== 'string' || !timingSafeEqual(Buffer.from(digest(auth)),Buffer.from(digest('Bearer '+config.token)))) throw withApiError(new DomainError('GROUP_SYNC_UNAUTHORIZED','同步憑證無效。',401));
    if (!config.groups.some(g=>g.ref===event.groupRef) || Date.parse(event.eventAt)>now().getTime()+30000) throw withApiError(new DomainError('GROUP_SYNC_INVALID','同步群或時間不符。',400));
    return db.transaction(()=> {
      const eventAt = new Date(event.eventAt).toISOString();
      const payloadHash = digest(JSON.stringify(event));
      const duplicate = db.prepare('SELECT payload_hash FROM group_access_events WHERE source_id=? AND sequence=?').get(config.sourceId,event.sequence) as {payload_hash:string}|undefined;
      if (duplicate) { if (duplicate.payload_hash!==payloadHash) throw withApiError(new DomainError('GROUP_SYNC_CONFLICT','重複序號內容不同。',409)); return {sequence:event.sequence,duplicate:true}; }
      const prior = db.prepare('SELECT sequence,gap FROM group_access_sources WHERE source_id=?').get(config.sourceId) as {sequence:number;gap:number}|undefined;
      if (event.sequence <= (prior?.sequence??0)) throw withApiError(new DomainError('GROUP_SYNC_OLD','序號已過期，需重新核對完整名單。',409));
      let gap = Number(!!prior?.gap || event.sequence !== (prior?.sequence??0)+1);
      const memberRef = 'memberRef' in event ? event.memberRef : '';
      db.prepare('INSERT INTO group_access_events VALUES(?,?,?,?,?,?,?)').run(config.sourceId,event.sequence,event.groupRef,event.kind,eventAt,memberRef,payloadHash);
      function member(ref: string, present: boolean) {
        db.prepare(`INSERT INTO group_access_members VALUES(?,?,?,?,?) ON CONFLICT(group_ref,member_ref) DO UPDATE SET present=excluded.present,confirmed_at=excluded.confirmed_at,event_at=excluded.event_at
          WHERE excluded.event_at>group_access_members.event_at OR excluded.event_at=group_access_members.event_at AND excluded.present=0`).run(event.groupRef,ref,Number(present),eventAt,eventAt);
      }
      if (event.kind==='join'||event.kind==='leave') member(event.memberRef,event.kind==='join');
      if (event.kind==='snapshot' && event.authoritative && event.online && fresh(event.eventAt)) {
        if (new Set(event.members).size!==event.members.length || event.members.length===0) throw withApiError(new DomainError('GROUP_SNAPSHOT_INVALID','完整名單為空或包含重複成員。',400));
        const before = db.prepare('SELECT member_ref FROM group_access_members WHERE group_ref=?').all(event.groupRef) as {member_ref:string}[];
        const next = new Set(event.members); for (const row of before) if (!next.has(row.member_ref)) member(row.member_ref,false);
        for (const ref of next) member(ref,true);
        // A single configured production group can reconcile a missing stream.
        if (config.groups.length===1) gap=0;
      }
      if (event.kind==='binding' && event.online && fresh(event.eventAt)) {
        const row = db.prepare("SELECT user_id,status,member_ref FROM group_access_challenges WHERE code_hash=? AND group_ref=? AND expires_at>? AND status!='used'").get(event.codeHash,event.groupRef,now().toISOString()) as {user_id:string;status:string;member_ref:string|null}|undefined;
        if (row && (!row.member_ref || row.member_ref===event.memberRef)) {
          member(event.memberRef,true);
          db.prepare("UPDATE group_access_challenges SET status='observed',member_ref=?,qq_tail=? WHERE user_id=?").run(event.memberRef,event.qqTail,row.user_id);
        }
      }
      db.prepare('INSERT INTO group_access_sources VALUES(?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET sequence=excluded.sequence,updated_at=max(group_access_sources.updated_at,excluded.updated_at),online=CASE WHEN excluded.updated_at>=group_access_sources.updated_at THEN excluded.online ELSE group_access_sources.online END,gap=excluded.gap').run(config.sourceId,event.sequence,eventAt,Number(event.online),gap);
      return {sequence:event.sequence,duplicate:false};
    }).immediate();
  }
  function register(app: FastifyInstance) {
    app.post('/api/v2/internal/group-access/sync', {bodyLimit:512*1024}, async request => sync(request, GroupAccessSync.parse(request.body)));
    app.get('/api/v2/group-access', async request => { const d=security.read(request); return status(d?.kind==='member'?d.id:undefined); });
    app.get('/api/v2/group-access/challenge', async request => challenge(requireMember(request).id));
    app.post('/api/v2/group-access/challenge', {config:{rateLimit:{max:6,timeWindow:'1 minute'}}}, async request => {
      const device=requireMember(request,true),data=GroupBindingStart.parse(request.body);
      if (!config || mode==='off' || !config.groups.some(g=>g.ref===data.groupRef)) throw withApiError(new DomainError('GROUP_BINDING_DISABLED','群綁定尚未開放。',403));
      const code=randomBytes(24).toString('base64url');
      db.prepare(`INSERT INTO group_access_challenges VALUES(?,?,?,?,NULL,NULL,'pending') ON CONFLICT(user_id) DO UPDATE SET group_ref=excluded.group_ref,code_hash=excluded.code_hash,expires_at=excluded.expires_at,member_ref=NULL,qq_tail=NULL,status='pending'`).run(device.id,data.groupRef,digest(code),new Date(now().getTime()+300000).toISOString());
      return {...challenge(device.id),code};
    });
    app.post('/api/v2/group-access/confirm', async request => {
      const device=requireMember(request,true),data=GroupBindingConfirm.parse(request.body);
      return db.transaction(()=> {
        const row=challenge(device.id);
        if (row.status!=='observed'||row.codeHash!==data.codeHash||row.memberRef!==data.memberRef) throw withApiError(new DomainError('GROUP_BINDING_CHANGED','驗證已過期或變更，請重新取得驗證碼。',409));
        const old=db.prepare('SELECT * FROM group_access_bindings WHERE user_id=? AND group_ref=?').get(device.id,row.groupRef) as Binding|undefined;
        if (old?.revoked) throw withApiError(new DomainError('GROUP_REVOKED','管理員已撤銷放行，請聯絡管理員。',403));
        if (db.prepare('SELECT 1 FROM group_access_bindings WHERE group_ref=? AND member_ref=? AND user_id!=?').get(row.groupRef,data.memberRef,device.id)) throw withApiError(new DomainError('GROUP_BINDING_CONFLICT','此群成員已綁定另一帳號，請聯絡管理員。',409));
        const binding={group_ref:row.groupRef,member_ref:data.memberRef,qq_tail:row.qqTail??'',revoked:0,revision:old?.revision??0};
        if (state(binding)!=='present') throw withApiError(new DomainError('GROUP_UNCONFIRMED','群資格尚未確認，請待同步恢復後重試。',403));
        db.prepare('INSERT INTO group_access_bindings VALUES(?,?,?,?,?,0,?) ON CONFLICT(user_id,group_ref) DO UPDATE SET member_ref=excluded.member_ref,qq_tail=excluded.qq_tail,bound_at=excluded.bound_at,revision=excluded.revision').run(device.id,row.groupRef,data.memberRef,row.qqTail,now().toISOString(),(old?.revision??0)+1);
        db.prepare("UPDATE group_access_challenges SET status='used' WHERE user_id=?").run(device.id);audit(device.id,row.groupRef,'bind','account:'+device.id);
        return status(device.id);
      }).immediate();
    });
    app.get('/api/v2/admin/group-access', async request => {
      admin.authority(request);
      return {mode,sources:db.prepare('SELECT sequence,updated_at,online,gap FROM group_access_sources').all(),bindings:(db.prepare('SELECT b.*,u.nickname FROM group_access_bindings b JOIN users u ON u.id=b.user_id ORDER BY b.bound_at DESC LIMIT 1000').all() as (Binding&{user_id:string;nickname:string})[]).map(b=>({userId:b.user_id,nickname:b.nickname,groupRef:b.group_ref,qqTail:b.qq_tail,revoked:!!b.revoked,revision:b.revision,state:state(b)})),events:db.prepare('SELECT sequence,group_ref,kind,event_at,member_ref FROM group_access_events WHERE kind!=? ORDER BY sequence DESC LIMIT 100').all('heartbeat'),audit:db.prepare('SELECT * FROM group_access_audit ORDER BY id DESC LIMIT 100').all()};
    });
    app.post('/api/v2/admin/group-access/revoke', async request => {
      const access=admin.authority(request,true),data=GroupAccessRevoke.parse(request.body);
      return db.transaction(()=>{const b=db.prepare('SELECT * FROM group_access_bindings WHERE user_id=? AND group_ref=?').get(data.userId,data.groupRef) as Binding|undefined;
        if (!b||b.revision!==data.revision) throw withApiError(new DomainError('GROUP_BINDING_CHANGED','綁定已變更，請重新讀取。',409));
        if (!!b.revoked!==data.revoked) { admin.preserve(request); db.prepare('UPDATE group_access_bindings SET revoked=?,revision=revision+1 WHERE user_id=? AND group_ref=?').run(Number(data.revoked),data.userId,data.groupRef);audit(data.userId,data.groupRef,data.revoked?'revoke':'restore',access.actorRef); }
        return {ok:true as const};}).immediate();
    });
  }
  const recovery=new Set(['/api/v2/session','/api/v2/auth/logout','/api/v2/auth/qq/start','/api/v2/auth/qq/status','/api/v2/auth/qq/finish','/api/v2/auth/qq/cancel','/auth/qq/callback','/api/v2/health','/api/health','/api/v2/version','/api/v2/admin/login','/api/v2/me/accounts','/api/v2/me/accounts/switch','/api/v2/privacy/consent','/api/v2/internal/group-access/sync','/api/v2/group-access','/api/v2/group-access/challenge','/api/v2/group-access/confirm']);
  function denied(request: FastifyRequest) {
    const path=request.url.split('?')[0]!,route=request.routeOptions.url;
    if (mode!=='enforce'||route===path&&recovery.has(path)||route?.startsWith('/api/public/v1/')&&path.startsWith('/api/public/v1/')) return undefined;
    const protectedPath=(value:string)=>/^\/(?:api|auth)(?:\/|$)/.test(value)||/^\/music\/api(?:\/|$)/.test(value);
    if (!protectedPath(path)&&!(route&&protectedPath(route))) return undefined;
    const d=security.read(request);
    if (route?.startsWith('/api/v2/admin/')&&path.startsWith('/api/v2/admin/')) { try {admin.authority(request);return undefined;} catch { /* Continue to current group eligibility. */ } }
    const s=status(d?.kind==='member'?d.id:undefined);
    return s.allowed ? undefined : {userId:d?.kind==='member'?d.id:undefined,reason:s.reason};
  }
  function guard(app: FastifyInstance) {
    const recorded=new WeakSet<FastifyRequest>();
    function record(request: FastifyRequest, value:{userId?:string;reason:string}, kind:'denied'|'status'|'page') {
      if(value.userId&&db.prepare('SELECT 1 FROM panel_blacklist WHERE user_id=? AND blocked=1').get(value.userId))return;
      if (!recorded.has(request) && (!value.userId || !db.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(value.userId))) {
        const stamp=now().toISOString(),route=request.routeOptions.url,rawPath=request.url.split('?')[0]!;
        const pagePath=redactRequestURL(rawPath)?.replace(/\/(device-links|privacy\/receipts|reset|join)\/.*$/, '/$1/[redacted]')??'/[unknown]';
        const path=kind==='page'?pagePath:route&&!route.includes('*')?route:'/[unknown]';
        db.prepare('INSERT INTO group_access_visits(user_id,subject,minute,kind,method,path,address,reason,first_at,last_at,count) VALUES(?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(subject,minute,kind,method,path,address,reason) DO UPDATE SET last_at=excluded.last_at,count=min(count+1,1000000000)').run(value.userId??null,value.userId??'anonymous',stamp.slice(0,16),kind,request.method.slice(0,16),path.slice(0,256),clientAddress(request).slice(0,64),value.reason,stamp,stamp);recorded.add(request);
      }
    }
    function observe(request: FastifyRequest) {
      if(mode!=='enforce')return;
      const path=request.url.split('?')[0]!,isStatus=path==='/api/v2/session'&&request.routeOptions.url===path;
      const isPage=request.method==='GET'&&(request.headers['sec-fetch-dest']==='document'||request.headers.accept?.includes('text/html'))&&(path==='/'||/^\/(?:activities|admin|music|me|people|inbox|account|settings)(?:\/|$)/.test(path));
      if(!isStatus&&!isPage)return;
      const d=security.read(request),s=status(d?.kind==='member'?d.id:undefined);
      if(!s.allowed)record(request,{userId:d?.kind==='member'?d.id:undefined,reason:s.reason},isStatus?'status':'page');
    }
    function reject(request: FastifyRequest) {
      const value=denied(request);if (!value) return undefined;
      record(request,value,'denied');
      return withApiError(new DomainError('GROUP_ACCESS_REQUIRED',value.reason==='revoked'?'管理員已撤銷放行，請聯絡管理員。':value.reason==='left'?'已離群，請重新入群後確認資格。':value.reason==='unconfirmed'?'群資格同步待確認，請稍後重試。':'請先使用 QQ 登入並完成群資格綁定。',403));
    }
    app.addHook('onRequest',async(request,reply)=>{const error=reject(request);if(error)return reply.header('Cache-Control','no-store').header('Vary','Cookie').code(403).send(apiFailure(error));observe(request);});
    app.addHook('onSend',async(request,reply,payload)=>{observe(request);if(reply.statusCode>=400)return payload;const error=reject(request);if(!error)return payload;for(const key of ['Content-Length','Content-Encoding','Content-Disposition','ETag'])reply.removeHeader(key);reply.code(403).type('application/json').header('Cache-Control','no-store').header('Vary','Cookie');return JSON.stringify(apiFailure(error));});
  }
  return {status,register,guard};
}
