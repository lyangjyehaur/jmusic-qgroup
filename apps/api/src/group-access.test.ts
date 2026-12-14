import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '@qgroup/database';
import { createApp, hash } from './app';
import { fixture } from '../testsupport/fixture';

const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const origin='https://rebuild.example',groupRef='a'.repeat(24),memberRef='b'.repeat(24),token='t'.repeat(48);
async function setup(mode:'off'|'observe'|'enforce'='enforce',extra?:(app:ReturnType<typeof createApp>)=>void){
  const db=openDatabase(':memory:');fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();
  db.prepare("INSERT INTO external_identities VALUES('qq','12345',?,'bob','QQ member','before')").run('A'.repeat(32));
  let clock=new Date('2026-12-14T12:00:00Z');
  const app=createApp({db,origin,now:()=>clock,pairedBackupScheduling:false,groupAccess:{mode,sourceId:randomUUID(),token,groups:[{ref:groupRef,label:'正式群'}],maxAgeSeconds:900,enforcementVerified:true}});extra?.(app);await app.ready();closes.push(async()=>{await app.close();db.close();});
  async function browser(cookie:string){const r=await app.inject({url:'/api/v2/session',headers:{cookie}});return {cookie:String(r.headers['set-cookie']??cookie).split(';')[0]!,viewer:r.json()};}
  type Browser=Awaited<ReturnType<typeof browser>>;
  const get=(b:Browser,url:string)=>app.inject({url,headers:{cookie:b.cookie,'x-account-scope':b.viewer.scope}});
  const post=(b:Browser,url:string,payload:object,extra={})=>app.inject({method:'POST',url,payload,headers:{cookie:b.cookie,origin,'x-account-scope':b.viewer.scope,'x-csrf-token':b.viewer.csrf,...extra}});
  const alice=await browser('kanban_session=fixture-alice'),bob=await browser('kanban_session=fixture-bob'),guest=await browser('');
  let sequence=0;
  const sync=(body:object,auth=token)=>app.inject({method:'POST',url:'/api/v2/internal/group-access/sync',headers:{authorization:'Bearer '+auth},payload:{sequence:++sequence,groupRef,eventAt:clock.toISOString(),online:true,...body}});
  const tick=(ms=1000)=>{clock=new Date(clock.getTime()+ms);};
  async function bind(){const c=await post(bob,'/api/v2/group-access/challenge',{groupRef,confirm:true});expect(c.statusCode,c.body).toBe(200);const data=c.json();const r=await sync({kind:'binding',memberRef,codeHash:data.codeHash,qqTail:'1234'});expect(r.statusCode,r.body).toBe(200);const f=await post(bob,'/api/v2/group-access/confirm',{codeHash:data.codeHash,memberRef,confirm:true});expect(f.statusCode,f.body).toBe(200);return data;}
  return {db,app,get,post,alice,bob,guest,browser,sync,tick,bind};
}
describe('group qualification',()=>{
  it('records restricted document and session visits even when the browser stops before requesting private APIs',async()=>{
    const s=await setup('enforce',app=>app.get('/activities',async(_request,reply)=>reply.type('text/html').send('<main>shell</main>')));
    for(let i=0;i<2;i++)expect((await s.app.inject({url:'/activities?private=must-not-be-stored',headers:{cookie:s.bob.cookie,accept:'text/html','sec-fetch-dest':'document'}})).statusCode).toBe(200);
    expect((await s.get(s.bob,'/api/v2/session')).statusCode).toBe(200);
    const rows=s.db.prepare("SELECT kind,path,count,reason FROM group_access_visits WHERE user_id='bob' ORDER BY kind").all();
    expect(rows).toEqual([{kind:'page',path:'/activities',count:2,reason:'binding_required'},{kind:'status',path:'/api/v2/session',count:2,reason:'binding_required'}]);
    const before=JSON.stringify(rows);s.db.prepare("INSERT INTO panel_blacklist VALUES('bob',1,1,'now')").run();await s.get(s.bob,'/api/v2/session');
    expect(JSON.stringify(s.db.prepare("SELECT kind,path,count,reason FROM group_access_visits WHERE user_id='bob' ORDER BY kind").all())).toBe(before);
  });
  it('keeps open mode compatible; staged observation does not close public access',async()=>{
    for(const mode of ['off','observe'] as const){const s=await setup(mode);expect((await s.get(s.guest,'/api/v2/activities')).statusCode).toBe(200);expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(200);}
  });
  it('closes anonymous and existing unbound sessions across current, legacy and music APIs, keeps login and admin recovery',async()=>{
    const s=await setup();
    for(const b of [s.bob,s.guest])for(const path of ['/api/v2/activities','/api/v2/music/catalog','/api/v2/search?q=secret','/api/events','/music/api/state','/api/v2/nonexistent']){const r=await s.get(b,path);expect(r.statusCode,path).toBe(403);expect(r.json().code).toBe('GROUP_ACCESS_REQUIRED');}
    expect((await s.get(s.alice,'/api/v2/activities')).statusCode).toBe(200);expect((await s.get(s.alice,'/api/v2/admin/session')).statusCode).toBe(200);
    expect((await s.get(s.guest,'/api/v2/session')).statusCode).toBe(200);expect((await s.post(s.guest,'/api/v2/auth/qq/start',{})).statusCode).not.toBe(403);
    expect((await s.get(s.guest,'/api/public/v1/activities')).statusCode).toBe(503);
    expect(s.db.prepare("SELECT path FROM group_access_visits WHERE path LIKE '%secret%'").all()).toEqual([]);
  });
  it('binds only a short-lived hashed group code with account confirmation and no QQ plaintext',async()=>{
    const s=await setup(),c=await s.bind();expect(c.code).toHaveLength(32);
    expect(JSON.stringify(s.db.prepare('SELECT * FROM group_access_challenges').all())).not.toContain(c.code);
    expect((await s.get(s.bob,'/api/v2/activities')).statusCode).toBe(200);
    expect((await s.get(s.bob,'/api/v2/session')).json().groupAccess).toMatchObject({allowed:true,reason:'eligible'});
    expect((await s.post(s.bob,'/api/v2/group-access/confirm',{codeHash:c.codeHash,memberRef,confirm:true})).statusCode).toBe(409);
    expect(s.db.prepare('SELECT qq_tail,member_ref FROM group_access_bindings').get()).toEqual({qq_tail:'1234',member_ref:memberRef});
  });
  it('does not extend recovery exemptions to unknown, encoded or normalized private paths',async()=>{
    const s=await setup('enforce',app=>{
      for(const path of ['/api/v2/group-access/private','/api/v2/activities','/api/v2/music/catalog']) if(path.endsWith('/private')) app.get(path,async()=>({privateResult:'must not escape'}));
    });
    for(const path of ['/api/v2/group-access/private','/api/v2/group-access/../activities','/api/v2/group-access/%2e%2e/activities','/api/public/v1/../../../api/v2/activities','/api/v2/group-access/%70rivate','/api/v2/group-access/not-found']){
      const r=await s.get(s.guest,path);expect(r.statusCode,path+': '+r.body).toBe(403);expect(r.body).not.toContain('privateResult');
    }
    expect((await s.get(s.guest,'/api/v2/group-access')).statusCode).toBe(200);
  });
  it('denies every device after leave, restores on rejoin, preserves business and outbox rows',async()=>{
    const s=await setup();await s.bind();s.db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('second-bob'),'bob','before');const second=await s.browser('kanban_session=second-bob');
    const tables=['users','events','attendees','music_profiles','bot_outbox'];const before=tables.map(t=>s.db.prepare('SELECT * FROM '+t).all());
    s.tick();await s.sync({kind:'leave',memberRef});for(const b of [s.bob,second])expect((await s.get(b,'/api/v2/music/catalog')).statusCode).toBe(403);
    s.tick();await s.sync({kind:'join',memberRef});for(const b of [s.bob,second])expect((await s.get(b,'/api/v2/music/catalog')).statusCode).toBe(200);
    expect(tables.map(t=>s.db.prepare('SELECT * FROM '+t).all())).toEqual(before);
  });
  it('does not let delayed leave reverse a later join; ignores exact duplicate and rejects conflicting retries',async()=>{
    const s=await setup();await s.bind();s.tick();await s.sync({kind:'join',memberRef});
    const r=await s.sync({kind:'leave',memberRef,eventAt:'2026-12-14T11:59:00Z'});expect(r.statusCode).toBe(200);expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(200);
    const data={sequence:3,groupRef,eventAt:'2026-12-14T11:59:00Z',online:true,kind:'leave',memberRef};
    const retry=await s.app.inject({method:'POST',url:'/api/v2/internal/group-access/sync',headers:{authorization:'Bearer '+token},payload:data});expect(retry.json()).toMatchObject({sequence:3,duplicate:true});
    expect((await s.app.inject({method:'POST',url:'/api/v2/internal/group-access/sync',headers:{authorization:'Bearer '+token},payload:{...data,kind:'join'}})).statusCode).toBe(409);
  });
  it('suspends stale, offline or missing-sequence eligibility; only a validated complete snapshot reconciles a gap',async()=>{
    const s=await setup();await s.bind();s.tick(901000);expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(403);
    await s.sync({kind:'heartbeat'});expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(403);
    await s.sync({kind:'snapshot',authoritative:false,members:[]});expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(403);
    await s.sync({kind:'join',memberRef,sequence:10});expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(403);
    await s.sync({kind:'snapshot',authoritative:true,members:[memberRef],sequence:11});expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(200);
    await s.sync({kind:'heartbeat',online:false,sequence:12});expect((await s.get(s.bob,'/api/v2/music/catalog')).statusCode).toBe(403);
  });
  it('rejects wrong source credentials, group, future dates, code rotation, expiration and missing CSRF',async()=>{
    const s=await setup();expect((await s.sync({kind:'heartbeat'},'wrong')).statusCode).toBe(401);
    expect((await s.sync({kind:'heartbeat',groupRef:'c'.repeat(24)})).statusCode).toBe(400);expect((await s.sync({kind:'heartbeat',eventAt:'2099-01-01T00:00:00Z'})).statusCode).toBe(400);
    expect((await s.post(s.bob,'/api/v2/group-access/challenge',{groupRef,confirm:true},{'x-csrf-token':'wrong'})).statusCode).toBe(403);
    const a=(await s.post(s.bob,'/api/v2/group-access/challenge',{groupRef,confirm:true})).json(),b=(await s.post(s.bob,'/api/v2/group-access/challenge',{groupRef,confirm:true})).json();expect(a.codeHash).not.toBe(b.codeHash);
    await s.sync({kind:'binding',memberRef,codeHash:a.codeHash,qqTail:'1234',sequence:1});expect((await s.get(s.bob,'/api/v2/group-access/challenge')).json().status).toBe('pending');
    s.tick(301000);expect((await s.get(s.bob,'/api/v2/group-access/challenge')).json().status).toBe('missing');
  });
  it('lets administrators revoke and restore with CSRF/revision; rejoin and rebinding cannot override manual revocation or blacklist',async()=>{
    const s=await setup();await s.bind();const admin=(await s.get(s.alice,'/api/v2/admin/session')).json();
    const input={userId:'bob',groupRef,revoked:true,revision:1,confirm:true};
    expect((await s.post(s.bob,'/api/v2/admin/group-access/revoke',input)).statusCode).toBe(403);
    expect((await s.post(s.alice,'/api/v2/admin/group-access/revoke',input,{'x-admin-csrf':admin.adminCsrf})).statusCode).toBe(200);
    s.tick();await s.sync({kind:'join',memberRef});const denied=await s.get(s.bob,'/api/v2/music/catalog');expect(denied.statusCode).toBe(403);expect(denied.body).toContain('管理員已撤銷');
    expect((await s.post(s.alice,'/api/v2/admin/group-access/revoke',{...input,revoked:false}, {'x-admin-csrf':admin.adminCsrf})).statusCode).toBe(409);
    expect((await s.post(s.alice,'/api/v2/admin/group-access/revoke',{...input,revoked:false,revision:2},{'x-admin-csrf':admin.adminCsrf})).statusCode).toBe(200);
    s.db.prepare("INSERT INTO panel_blacklist VALUES('bob',1,1,'now')").run();const result=await s.get(s.bob,'/api/v2/music/catalog');expect(result.statusCode).toBe(403);expect(result.json().code).toBe('ACCOUNT_BLOCKED');
  });
  it('fences private data when membership changes during an asynchronous request',async()=>{
    let started!:()=>void,release!:()=>void;const entered=new Promise<void>(r=>started=r),pending=new Promise<void>(r=>release=r);
    const s=await setup('enforce',app=>app.get('/api/v2/group-slow-test',async()=>{started();await pending;return {privateResult:'must not escape'};}));await s.bind();
    const response=s.get(s.bob,'/api/v2/group-slow-test');await entered;s.tick();await s.sync({kind:'leave',memberRef});release();const r=await response;expect(r.statusCode).toBe(403);expect(r.body).not.toContain('privateResult');
  });
  it('unifies anonymous/group and blacklisted visits, preserves old IDs, paginates and erases account-associated evidence',async()=>{
    const s=await setup();for(let i=0;i<55;i++){s.tick(60000);await s.get(s.guest,'/api/v2/not-found-'+i);}
    s.db.prepare("INSERT INTO panel_blacklist VALUES('bob',1,1,'now')").run();await s.get(s.bob,'/api/v2/music/catalog');
    const first=(await s.get(s.alice,'/api/v2/admin/blocked-visits')).json();expect(first.visits).toHaveLength(50);expect(first.visits.some((v:{reason:string})=>v.reason==='blacklist')).toBe(true);
    const second=(await s.get(s.alice,'/api/v2/admin/blocked-visits?before='+first.nextCursor)).json();expect(second.visits.length).toBeGreaterThan(0);expect(new Set([...first.visits,...second.visits].map(v=>v.id)).size).toBe(first.visits.length+second.visits.length);
    const search=(await s.get(s.alice,'/api/v2/admin/blocked-visits?reason=login_required')).json();expect(search.visits.every((v:{userId:string})=>v.userId==='')).toBe(true);
    s.db.prepare("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('close','bob','completed','now','now')").run();expect(s.db.prepare("SELECT * FROM panel_blocked_visits WHERE user_id='bob'").all()).toEqual([]);expect(s.db.pragma('foreign_key_check')).toEqual([]);
  });
});
