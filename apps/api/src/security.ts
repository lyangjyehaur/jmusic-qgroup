import type { GroupAdmission } from './group-admission';
import { assertPanelAccess } from './panel-blacklist';
import { withApiError } from './error-display';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';

export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const accountScope = (id: string) => hash('kanban-drafts-v1:' + id);
export type Device = { tokenHash: string; scope: string } & ({ kind: 'member'; id: string; nickname: string } | { kind: 'visitor' });
export interface SessionCookie { name: string; path: string }
export function createSecurity(db: DB, origin: string, now: () => Date, secret = randomBytes(32).toString('hex'), admission?: GroupAdmission, admissionApplies:(request:FastifyRequest,attemptId?:string,userId?:string)=>boolean=()=>true, sessionCookie: SessionCookie = { name: 'kanban_session', path: '/' }) {
  if (!/^[a-zA-Z0-9_]+$/.test(sessionCookie.name) || !/^\/(?:[a-z0-9-]+\/)?$/.test(sessionCookie.path)) throw Error('Invalid session cookie');
  function read(request: FastifyRequest): Device | null {
    const token = request.cookies[sessionCookie.name];
    if (!token || token.length > 512) return null;
    const tokenHash = hash(token);
    const row = db.prepare(`SELECT u.id,u.nickname FROM browser_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)`).get(tokenHash) as { id: string; nickname: string } | undefined;
    if (row) return { ...row, kind: 'member', tokenHash, scope: accountScope(row.id) };
    if (db.prepare('SELECT 1 FROM visitor_sessions WHERE token_hash=? AND expires_at>?').get(tokenHash, now().toISOString())) return { kind: 'visitor', tokenHash, scope: hash('kanban-visitor-v1:' + tokenHash) };
    return null;
  }
  function setCookie(reply: FastifyReply, token: string, visitor = false) {
    reply.setCookie(sessionCookie.name, token, { path: sessionCookie.path, httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https:'), maxAge: visitor ? 86400 : 31536000 });
  }
  function ensure(request: FastifyRequest, reply: FastifyReply): Device {
    const existing = read(request);
    if (existing) return existing;
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hash(token);
    db.transaction(() => {
      db.prepare('DELETE FROM visitor_sessions WHERE expires_at<=?').run(now().toISOString());
      db.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(tokenHash, new Date(now().getTime() + 86400000).toISOString(), now().toISOString());
    }).immediate();
    setCookie(reply, token, true);
    return { kind: 'visitor', tokenHash, scope: hash('kanban-visitor-v1:' + tokenHash) };
  }
  function requireDevice(request: FastifyRequest): Device {
    const device = read(request);
    if (!device) throw withApiError(new DomainError('SESSION_EXPIRED', '工作階段已失效，請重新整理', 401));
    return device;
  }
  function accountMember(request: FastifyRequest): Extract<Device, { kind: 'member' }> {
    const device = read(request);
    if (device?.kind !== 'member') throw withApiError(new DomainError('LOGIN_REQUIRED', '請先登入', 401));
    assertPanelAccess(db, device.id);
    return device;
  }
  function member(request: FastifyRequest): Extract<Device, { kind: 'member' }> {
    const device = accountMember(request);
    if (admission&&!/^\/api\/v2\/me\/privacy(?:\/|$)/.test(request.url.split('?')[0]!)&&admissionApplies(request,undefined,device.id)) admission.assert(device.id);
    return device;
  }
  function assertAllowed(userId: string,request?:FastifyRequest) { assertPanelAccess(db, userId); if(!request||admissionApplies(request,undefined,userId))admission?.assert(userId); }
  function scoped(request: FastifyRequest): Device {
    const device = requireDevice(request);
    if (request.headers['x-account-scope'] !== device.scope) throw withApiError(new DomainError('ACCOUNT_CHANGED', '目前帳號已變更；請重新整理並確認帳號', 409));
    return device;
  }
  const csrf = (device: Device) => createHmac('sha256', secret).update(device.tokenHash + ':' + device.scope).digest('hex');
  function write(request: FastifyRequest): Device {
    const device = scoped(request);
    if (request.headers.origin !== origin) throw withApiError(new DomainError('ORIGIN_REJECTED', '請從本站重新開啟操作', 403));
    const token = request.headers['x-csrf-token'];
    if (typeof token !== 'string' || token.length !== 64 || !/^[a-f0-9]{64}$/.test(token) || !timingSafeEqual(Buffer.from(token), Buffer.from(csrf(device)))) throw withApiError(new DomainError('CSRF_REJECTED', '操作驗證已失效，請重新整理', 403));
    return device;
  }
  function memberWrite(request: FastifyRequest) { member(request); return write(request) as Extract<Device, { kind: 'member' }>; }
  function scopedMember(request: FastifyRequest) { member(request); return scoped(request) as Extract<Device, { kind: 'member' }>; }
  const privateSignature = (value: string) => {
    const groupStorage = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get();
    const key = groupStorage ? (db.prepare('SELECT secret FROM group_operation_security WHERE id=1').get() as {secret:string}|undefined)?.secret : secret;
    if (!key) throw Error('Missing operation security key');
    return createHmac('sha256', key).update('qgroup-private-operation:' + value).digest('hex');
  };
  return { sessionToken:(request:FastifyRequest)=>request.cookies[sessionCookie.name], groupAccess:(userId?:string,request?:FastifyRequest,attemptId?:string)=>!request||admissionApplies(request,attemptId,userId)?admission?.check(userId):undefined, assertAllowed, accountMember, origin, read, ensure, member, scoped, write, memberWrite, scopedMember, csrf, setCookie, clearCookie:(reply:FastifyReply)=>reply.clearCookie(sessionCookie.name,{path:sessionCookie.path,httpOnly:true,sameSite:'lax',secure:origin.startsWith('https:')}), privateSignature };
}
export type Security = ReturnType<typeof createSecurity>;
