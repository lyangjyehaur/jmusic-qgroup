import { afterEach, expect, it, vi } from 'vitest';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, readGroupPolicy, updateGroupPolicy } from '@qgroup/database';
import { PRIVACY_VERSION } from '@qgroup/contracts';
import { randomUUID } from 'node:crypto';
import { createApp, accountScope, hash } from './app';
import { fixture } from '../testsupport/fixture';
import { wechatProvider } from './wechat-provider';
import { createGroupRehearsalApp } from '../testsupport/group-app';

const origin = 'https://kanban.danndann.cn', clientId = 'wx1234567890abcdef', subject = 'wechat-openid';
const resources: (() => Promise<unknown>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of resources.splice(0).reverse()) await close(); });
const groupId = 'g_' + 'a'.repeat(32);
async function setup(exchange = vi.fn(async (_code:string) => ({ subject })), cookieName = 'kanban_session', grouped = false) {
  const db = openDatabase(':memory:'); fixture(db); let clock = new Date('2026-12-30T08:00:00Z');
  if (grouped) {
    db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();
    migrateGroupIsolation(db, { sourceId: 'wechat-original', groupId, name: '原群', membershipBasis: 'existing_site_accounts', actorRef: 'offline:test' }, clock);
  }
  const options = { db, origin, now: () => clock, csrfSecret: 'test-stable-key', wechat: { clientId, exchange, checkText: vi.fn(async () => ({suggest: 'pass' as const,traceId: 'isolated'})) }, sessionCookie: { name: cookieName, path: cookieName === 'kanban_session' ? '/' : '/mini-preview/' }, wechatPublicPath: cookieName === 'kanban_session' ? '' : '/mini-preview' };
  const app = grouped ? createGroupRehearsalApp(options).app : createApp(options);
  await app.ready(); resources.push(async () => { await app.close(); db.close(); });
  const read = async (cookie = '') => { const r = await app.inject({ url:'/api/v2/session', headers:{cookie} }); return { cookie:String(r.headers['set-cookie']??cookie).split(';')[0]!, viewer:r.json() }; };
  const write = (browser:Awaited<ReturnType<typeof read>>, path:string, payload:object, override:Record<string,string>={}) => app.inject({ method:'POST',url:'/api/v2/auth/wechat/'+path,payload,headers:{cookie:browser.cookie,origin,'x-account-scope':browser.viewer.scope,'x-csrf-token':browser.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01',...override} });
  const start = (browser:Awaited<ReturnType<typeof read>>, requestId:string = randomUUID(), code:string = randomUUID()) => write(browser,'start',{requestId,code,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});
  const status = (browser:Awaited<ReturnType<typeof read>>,requestId:string) => app.inject({url:'/api/v2/auth/wechat/status?requestId='+requestId,headers:{cookie:browser.cookie,'x-account-scope':browser.viewer.scope}});
  const pair = (value:{bindingUrl:string}) => Object.fromEntries(new URLSearchParams(new URL(value.bindingUrl).hash.slice(1)));
  return {db,app,read,write,start,status,pair,exchange,advance:(ms:number)=>{clock=new Date(clock.getTime()+ms);} };
}
const registration = (requestId: string, nickname = '微信用戶') => ({ requestId, confirm: true, createAccount: true, nickname, acceptPrivacy: true, privacyVersion: PRIVACY_VERSION });
it('creates a durable WeChat-only account without a website session and recovers the original creation exactly once', async () => {
  const s = await setup(), guest = await s.read(), started = (await s.start(guest)).json();
  expect(started.status).toBe('unbound');
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({ n: 2 });
  const body = registration(started.requestId, '  🖤微信用戶  '), first = await s.write(guest, 'finish', body);
  expect(first.statusCode, first.body).toBe(200);
  const member = await s.read(String(first.headers['set-cookie']).split(';')[0]);
  expect(member.viewer).toMatchObject({ authenticated: true, nickname: '🖤微信用戶', administrator: false, privacyAccepted: true, qq: { bound: false } });
  const second = await s.write(guest, 'finish', body);
  expect(second.statusCode).toBe(200); expect(second.headers['set-cookie']).toBe(first.headers['set-cookie']);
  expect((await s.write(guest, 'finish', { requestId: started.requestId, confirm: true })).headers['set-cookie']).toBe(first.headers['set-cookie']);
  expect((await s.status(guest, started.requestId)).json()).toMatchObject({ status: 'used', nickname: '🖤微信用戶' });
  expect((await s.write(guest, 'finish', registration(started.requestId, '改名'))).statusCode).toBe(409);
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({ n: 3 });
  for (const action of ['wechat_registered', 'wechat_login']) expect(s.db.prepare('SELECT count(*) n FROM account_audit WHERE action=?').get(action)).toEqual({ n: 1 });
  expect(s.db.prepare('SELECT count(*) n FROM external_identities').get()).toEqual({ n: 1 });
  expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('logs the same WeChat into its existing standalone account on another device without creating a second account', async () => {
  const s = await setup(), firstGuest = await s.read(), first = (await s.start(firstGuest)).json();
  const created = await s.write(firstGuest, 'finish', registration(first.requestId)), other = await s.read();
  expect(created.statusCode).toBe(200);
  const next = (await s.start(other)).json(); expect(next).toMatchObject({ status: 'ready', nickname: '微信用戶' });
  expect((await s.write(other, 'finish', registration(next.requestId))).statusCode).toBe(409);
  const logged = await s.write(other, 'finish', { requestId: next.requestId, confirm: true });
  expect(logged.statusCode).toBe(200); expect(logged.json().scope).toBe(created.json().scope);
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({ n: 3 });
});
it('requires explicit creation, a valid Unicode name and current privacy consent before adding any account', async () => {
  const s = await setup(), guest = await s.read(), result = (await s.start(guest)).json(), body = registration(result.requestId);
  expect((await s.write(guest, 'finish', { requestId: result.requestId, confirm: true })).statusCode).toBe(409);
  for (const patch of [{ confirm: false }, { createAccount: false }, { acceptPrivacy: false }, { privacyVersion: 'old' }, { nickname: '' }, { nickname: '𠮷'.repeat(25) }, { nickname: 'x\u0000' }, { userId: 'alice' }]) {
    expect((await s.write(guest, 'finish', { ...body, ...patch })).statusCode).toBe(400);
  }
  const headersList: Record<string, string>[] = [{ origin: 'https://evil.example' }, { 'x-csrf-token': '0'.repeat(64) }, { 'x-account-scope': accountScope('alice') }];
  for (const headers of headersList) expect((await s.write(guest, 'finish', body, headers)).statusCode).toBeGreaterThanOrEqual(400);
  const other = await s.read(); expect((await s.write(other, 'finish', body)).statusCode).toBe(409);
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({ n: 2 });
  s.advance(600001); expect((await s.write(guest, 'finish', body)).statusCode).toBe(409);
  expect(s.db.prepare('SELECT count(*) n FROM external_identities').get()).toEqual({ n: 0 });
});
it('does not create over a website binding completed while the creation form is open', async () => {
  const s = await setup(), guest = await s.read(), alice = await s.read('kanban_session=fixture-alice'), result = (await s.start(guest)).json();
  const bound = await s.write(alice, 'bind', { ...s.pair(result), confirm: true, acceptPrivacy: true, privacyVersion: PRIVACY_VERSION }); expect(bound.statusCode).toBe(200);
  expect((await s.write(guest, 'finish', registration(result.requestId))).statusCode).toBe(409);
  expect((await s.status(guest, result.requestId)).json()).toMatchObject({ status: 'ready', nickname: '小青' });
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({ n: 2 });
});
it('serializes simultaneous standalone registrations and keeps the winning account without changing its name', async () => {
  const s = await setup(), guests = await Promise.all([s.read(), s.read()]), attempts = await Promise.all(guests.map(async guest => (await s.start(guest)).json()));
  const results = await Promise.all(guests.map((guest, i) => s.write(guest, 'finish', registration(attempts[i].requestId, '用戶' + i))));
  expect(results.map(result => result.statusCode).sort()).toEqual([200, 409]);
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({ n: 3 });
  expect(s.db.prepare('SELECT count(*) n FROM external_identities').get()).toEqual({ n: 1 });
});
it('rolls back the new account, identity, consent and session together on a failed transaction', async () => {
  const s = await setup(), guest = await s.read(), result = (await s.start(guest)).json(), tables = ['users', 'external_identities', 'unified_privacy_consents', 'account_audit', 'browser_sessions', 'visitor_sessions'];
  const before = tables.map(table => s.db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all());
  s.db.exec("CREATE TRIGGER fail_creation BEFORE INSERT ON account_audit BEGIN SELECT RAISE(ABORT,'private-failure'); END");
  const failed = await s.write(guest, 'finish', registration(result.requestId)); expect(failed.statusCode).toBe(500); expect(failed.headers['set-cookie']).toBeUndefined();
  expect(tables.map(table => s.db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all())).toEqual(before);
  expect((await s.status(guest, result.requestId)).json().status).toBe('unbound');
  s.db.exec('DROP TRIGGER fail_creation'); expect((await s.write(guest, 'finish', registration(result.requestId))).statusCode).toBe(200);
});
it('creates only ordinary membership in the original self-join board, independently of name-registration settings', async () => {
  const s = await setup(undefined, 'kanban_mini_preview', true);
  const unrelated = provisionGroup(s.db, { name: '其他群', adminUserIds: ['bob'] }, 'offline:test', new Date()).id;
  const context = requireGroupMember(s.db, groupId, 'alice'), policy = readGroupPolicy(s.db, context);
  updateGroupPolicy(s.db, context, { ...policy, policy: { ...policy.policy, nameRegistrationAllowed: false, musicAccessRequired: false } }, new Date());
  const guest = await s.read(), result = (await s.start(guest)).json(), done = await s.write(guest, 'finish', registration(result.requestId));
  expect(done.statusCode, done.body).toBe(200);
  const member = await s.read(String(done.headers['set-cookie']).split(';')[0]); expect(member.viewer).toMatchObject({ authenticated: true, nickname: '微信用戶', administrator: false, qq: { bound: false } });
  const user = s.db.prepare("SELECT user_id FROM external_identities WHERE provider='wechat'").get() as { user_id: string };
  expect(requireGroupMember(s.db, groupId, user.user_id).role).toBe('member');
  expect(s.db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(unrelated, user.user_id)).toBeUndefined();
  for (const url of ['/api/v2/activities', '/api/v2/me/music', '/api/v2/me/anime', '/api/v2/me/todos']) expect((await s.app.inject({ url, headers: { cookie: member.cookie, 'x-account-scope': member.viewer.scope } })).statusCode).toBe(200);
  expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('does not recreate a standalone session after logout or create another account for a closed WeChat identity', async () => {
  const s = await setup(), guest = await s.read(), attempt = (await s.start(guest)).json(), created = await s.write(guest, 'finish', registration(attempt.requestId)), member = await s.read(String(created.headers['set-cookie']).split(';')[0]);
  const headers = { cookie: member.cookie, origin, 'x-account-scope': member.viewer.scope, 'x-csrf-token': member.viewer.csrf };
  expect((await s.app.inject({ method: 'POST', url: '/api/v2/auth/logout', payload: { confirm: true }, headers })).statusCode).toBe(200);
  expect((await s.write(guest, 'finish', registration(attempt.requestId))).statusCode).toBe(409);
  const user = s.db.prepare("SELECT user_id FROM external_identities WHERE provider='wechat'").get() as { user_id: string };
  s.db.prepare("INSERT INTO privacy_requests VALUES('closed',?,'pending','now','now','')").run(user.user_id);
  const next = await s.read(); expect((await s.start(next)).statusCode).toBe(403);
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({ n: 3 });
});
it('keeps restricted-group admission and rolls back failed membership creation', async () => {
  const s = await setup(undefined, 'kanban_mini_preview', true), guest = await s.read(), result = (await s.start(guest)).json();
  const tables = ['users', 'external_identities', 'group_memberships', 'group_member_profiles', 'browser_sessions'];
  const before = tables.map(table => s.db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all());
  s.db.exec("CREATE TRIGGER fail_membership BEFORE INSERT ON group_member_profile_history BEGIN SELECT RAISE(ABORT,'private-failure'); END");
  expect((await s.write(guest, 'finish', registration(result.requestId))).statusCode).toBe(500);
  expect(tables.map(table => s.db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all())).toEqual(before);
  s.db.exec('DROP TRIGGER fail_membership');
  const context = requireGroupMember(s.db, groupId, 'alice'), policy = readGroupPolicy(s.db, context);
  updateGroupPolicy(s.db, context, { ...policy, policy: { ...policy.policy, admission: 'listed' } }, new Date());
  expect((await s.write(guest, 'finish', registration(result.requestId))).statusCode).toBeGreaterThanOrEqual(400);
  expect(tables.map(table => s.db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all())).toEqual(before);
});
it('binds only an explicitly confirmed existing account and logs the mini device into that same stable account',async()=>{
  const s=await setup(),guest=await s.read(),alice=await s.read('kanban_session=fixture-alice');
  const result=(await s.start(guest)).json();expect(result.status).toBe('unbound');expect(result.bindingUrl).toContain(origin+'/auth/wechat/bind#');
  const binding=s.pair(result), body={...binding,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION};
  expect((await s.write(guest,'bind',body)).statusCode).toBe(401);
  expect((await s.write(alice,'bind',{...body,confirm:false})).statusCode).toBe(400);
  expect((await s.write(alice,'bind',{...body,pairingCode:'999999',key:'0'.repeat(64)})).statusCode).toBe(409);
  expect((await s.write(alice,'bind',body)).statusCode).toBe(200);
  expect((await s.write(alice,'bind',body)).statusCode).toBe(200);
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({n:2});
  expect((await s.status(guest,result.requestId)).json()).toMatchObject({status:'ready',nickname:'小青'});
  expect((await s.write(guest,'finish',{requestId:result.requestId,confirm:false})).statusCode).toBe(400);
  const done=await s.write(guest,'finish',{requestId:result.requestId,confirm:true});expect(done.statusCode).toBe(200);expect(done.json().scope).toBe(accountScope('alice'));
  const member=await s.read(String(done.headers['set-cookie']).split(';')[0]);expect(member.viewer.authenticated).toBe(true);expect(member.viewer.nickname).toBe('小青');
  expect((await s.read(alice.cookie)).viewer.scope).toBe(alice.viewer.scope);
  expect(s.db.prepare('SELECT nickname FROM users WHERE id=?').get('alice')).toEqual({nickname:'小青'});
  expect(s.db.prepare("SELECT count(*) n FROM account_audit WHERE action='wechat_bound'").get()).toEqual({n:1});
  expect(JSON.stringify(result)).not.toContain(subject);
});
it('reserves each request before exchanging, supports status recovery and rejects altered replay or another device',async()=>{
  let release!:(value:{subject:string})=>void;const s=await setup(vi.fn(()=>new Promise<{subject:string}>(resolve=>{release=resolve;}))),guest=await s.read(),other=await s.read(),id=randomUUID(),code=randomUUID();
  const pending=s.start(guest,id,code);await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
  expect((await s.start(guest,id,code)).json().status).toBe('exchanging');expect(s.exchange).toHaveBeenCalledTimes(1);
  expect((await s.start(guest,id,'different')).statusCode).toBe(409);
  expect((await s.status(other,id)).json().status).toBe('not_found');
  release({subject});expect((await pending).json().status).toBe('unbound');
  expect((await s.start(guest,id,code)).json().status).toBe('unbound');expect(s.exchange).toHaveBeenCalledTimes(1);
});
it('checks origin, scope, CSRF, consent, expiry and provider failure without creating identities',async()=>{
  const s=await setup(),guest=await s.read(),body={requestId:randomUUID(),code:'test',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION};
  const overrides:Record<string,string>[]=[{origin:'https://evil.example'},{'x-csrf-token':'0'.repeat(64)},{'x-account-scope':accountScope('alice')}];
  for(const override of overrides)expect((await s.write(guest,'start',body,override)).statusCode).toBeGreaterThanOrEqual(400);
  expect((await s.write(guest,'start',{...body,acceptPrivacy:false})).statusCode).toBe(400);
  s.exchange.mockRejectedValueOnce(Error('upstream-secret'));const failed=await s.start(guest);expect(failed.json().status).toBe('failed');expect(failed.body).not.toContain('upstream-secret');
  const result=(await s.start(guest)).json();s.advance(600001);expect((await s.status(guest,result.requestId)).json().status).toBe('expired');expect((await s.write(guest,'finish',{requestId:result.requestId,confirm:true})).statusCode).toBe(409);
  expect(s.db.prepare('SELECT count(*) n FROM external_identities').get()).toEqual({n:0});
});
it('recovers a lost finish response once, grants the bound account, and cannot revive a logged-out session',async()=>{
  const s=await setup(),guest=await s.read();s.db.prepare("INSERT INTO external_identities VALUES('wechat',?,?,'alice','','before')").run(clientId,subject);
  const result=(await s.start(guest)).json(),payload={requestId:result.requestId,confirm:true};
  const first=await s.write(guest,'finish',payload),second=await s.write(guest,'finish',payload);expect(first.statusCode).toBe(200);expect(second.headers['set-cookie']).toBe(first.headers['set-cookie']);
  expect(s.db.prepare("SELECT count(*) n FROM account_audit WHERE action='wechat_login'").get()).toEqual({n:1});
  const member=await s.read(String(first.headers['set-cookie']).split(';')[0]);expect(s.db.prepare('SELECT 1 FROM browser_accounts WHERE token_hash=? AND user_id=?').get(hash(member.cookie.split('=')[1]!),'alice')).toBeTruthy();
  expect(s.db.pragma('foreign_key_check')).toEqual([]);
  await s.app.inject({method:'POST',url:'/api/v2/auth/logout',payload:{confirm:true},headers:{cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf}});
  expect((await s.status(guest,result.requestId)).json().status).toBe('expired');expect((await s.write(guest,'finish',payload)).statusCode).toBe(409);
});
it('rejects both binding conflicts and closed or blocked target accounts without transferring data',async()=>{
  const s=await setup(),guest=await s.read(),alice=await s.read('kanban_session=fixture-alice'),bob=await s.read('kanban_session=fixture-bob'),result=(await s.start(guest)).json(),body={...s.pair(result),confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION};
  s.db.prepare("INSERT INTO external_identities VALUES('wechat',?,'other','alice','','before')").run(clientId);expect((await s.write(alice,'bind',body)).statusCode).toBe(409);
  expect((await s.write(bob,'bind',body)).statusCode).toBe(200);expect((await s.write(alice,'bind',body)).statusCode).toBe(409);
  s.db.prepare("INSERT INTO privacy_requests VALUES('erased','bob','pending','now','now','')").run();expect((await s.write(guest,'finish',{requestId:result.requestId,confirm:true})).statusCode).toBe(403);
  expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({n:2});
});
it('does not resurrect superseded or revoked exchanges and rolls back a failed final transaction',async()=>{
  let release!:(value:{subject:string})=>void;const s=await setup(vi.fn(()=>new Promise<{subject:string}>(resolve=>{release=resolve;}))),guest=await s.read(),id=randomUUID();
  const pending=s.start(guest,id);await vi.waitFor(()=>expect(release).toBeTypeOf('function'));s.db.prepare('DELETE FROM visitor_sessions WHERE token_hash=?').run(hash(guest.cookie.split('=')[1]!));release({subject});await pending;expect(s.db.prepare("SELECT count(*) n FROM login_attempts WHERE status='verified'").get()).toEqual({n:0});
  s.exchange.mockImplementation(async()=>({subject}));const next=await s.read();s.db.prepare("INSERT INTO external_identities VALUES('wechat',?,?,'alice','','before')").run(clientId,subject);const result=(await s.start(next)).json();
  s.db.exec("CREATE TRIGGER fail_wechat_audit BEFORE INSERT ON account_audit BEGIN SELECT RAISE(ABORT,'private-failure'); END");const failed=await s.write(next,'finish',{requestId:result.requestId,confirm:true});expect(failed.statusCode).toBe(500);expect(failed.headers['set-cookie']).toBeUndefined();expect(failed.body).not.toContain('private-failure');expect((await s.status(next,result.requestId)).json().status).toBe('ready');
});
it('isolates staging cookies and serves a CSP compatible binding page without putting capabilities in request URLs',async()=>{
  const s=await setup(undefined,'kanban_mini_preview'),guest=await s.read('kanban_session=fixture-alice');expect(guest.viewer.authenticated).toBe(false);expect(guest.cookie).toContain('kanban_mini_preview=');
  const result=(await s.start(guest)).json();expect(result.bindingUrl).toContain('/mini-preview/auth/wechat/bind#');
  const page=await s.app.inject('/auth/wechat/bind');expect(page.headers['content-security-policy']).toContain("script-src 'self'");expect(page.body).toContain('/mini-preview/auth/wechat/bind.js');expect(page.body).not.toContain('<script>');expect(page.headers['referrer-policy']).toBe('no-referrer');
});
it('returns disabled configuration honestly and never forwards provider secrets, remote errors or oversized responses',async()=>{
  expect(wechatProvider({})).toBeUndefined();expect(()=>wechatProvider({REBUILD_WECHAT_APP_ID:clientId})).toThrow('configuration');
  const environment={REBUILD_WECHAT_APP_ID:clientId,REBUILD_WECHAT_APP_SECRET:'a'.repeat(32)};
  const fetcher=vi.fn(async (_input:string|URL|Request,_init?:RequestInit)=>new Response(JSON.stringify({openid:subject,session_key:'private-session-key',unionid:'private-union'})));
  const wx=wechatProvider(environment,fetcher)!;expect(await wx.exchange('test-code')).toEqual({subject});expect(fetcher.mock.calls[0]?.[1]).toMatchObject({redirect:'error'});
  for(const response of [new Response(JSON.stringify({errcode:40029,errmsg:'private-upstream'})),new Response('x'.repeat(16385)),new Response('[]'),new Response('{}')]){fetcher.mockResolvedValueOnce(response);await expect(wx.exchange('test-code')).rejects.toMatchObject({code:'WECHAT_UNAVAILABLE'});}
});
