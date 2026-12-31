import { afterEach, expect, it, vi } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { PRIVACY_VERSION } from '@qgroup/contracts';
import { randomUUID } from 'node:crypto';
import { createApp, accountScope, hash } from './app';
import { fixture } from '../testsupport/fixture';
import { wechatProvider } from './wechat-provider';

const origin = 'https://kanban.danndann.cn', clientId = 'wx1234567890abcdef', subject = 'wechat-openid';
const resources: (() => Promise<unknown>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of resources.splice(0).reverse()) await close(); });
async function setup(exchange = vi.fn(async (_code:string) => ({ subject })), cookieName = 'kanban_session') {
  const db = openDatabase(':memory:'); fixture(db); let clock = new Date('2026-12-30T08:00:00Z');
  const app = createApp({ db, origin, now: () => clock, csrfSecret: 'test-stable-key', wechat: { clientId, exchange }, sessionCookie: { name: cookieName, path: cookieName === 'kanban_session' ? '/' : '/mini-preview/' }, wechatPublicPath: cookieName === 'kanban_session' ? '' : '/mini-preview' });
  await app.ready(); resources.push(async () => { await app.close(); db.close(); });
  const read = async (cookie = '') => { const r = await app.inject({ url:'/api/v2/session', headers:{cookie} }); return { cookie:String(r.headers['set-cookie']??cookie).split(';')[0]!, viewer:r.json() }; };
  const write = (browser:Awaited<ReturnType<typeof read>>, path:string, payload:object, override:Record<string,string>={}) => app.inject({ method:'POST',url:'/api/v2/auth/wechat/'+path,payload,headers:{cookie:browser.cookie,origin,'x-account-scope':browser.viewer.scope,'x-csrf-token':browser.viewer.csrf,...override} });
  const start = (browser:Awaited<ReturnType<typeof read>>, requestId:string = randomUUID(), code:string = randomUUID()) => write(browser,'start',{requestId,code,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});
  const status = (browser:Awaited<ReturnType<typeof read>>,requestId:string) => app.inject({url:'/api/v2/auth/wechat/status?requestId='+requestId,headers:{cookie:browser.cookie,'x-account-scope':browser.viewer.scope}});
  const pair = (value:{bindingUrl:string}) => Object.fromEntries(new URLSearchParams(new URL(value.bindingUrl).hash.slice(1)));
  return {db,app,read,write,start,status,pair,exchange,advance:(ms:number)=>{clock=new Date(clock.getTime()+ms);} };
}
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
