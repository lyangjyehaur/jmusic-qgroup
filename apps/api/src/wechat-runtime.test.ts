import { afterEach, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { chmodSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, openRuntimeStorage, migrateGroupIsolation } from '@qgroup/database';
import { PRIVACY_VERSION } from '@qgroup/contracts';
import { createApp } from './app';
import { createGroupApplication } from './group-application';
import { wechatRuntime } from './wechat-runtime';
import { fixture } from '../testsupport/fixture';

const roots: string[] = [];
afterEach(context => { const current=roots.splice(0); if(context.task.result?.state!=='fail') for (const root of current) rmSync(root, { recursive: true, force: true }); });
const setup = () => {
  const root = mkdtempSync(join(tmpdir(), 'wechat-retained-')); roots.push(root);
  const secret = join(root, 'session-secret'); writeFileSync(secret, 'a'.repeat(64) + '\n', { mode: 0o600 });
  return { root, secret, env: { NODE_ENV: 'production', REBUILD_WECHAT_APP_ID: 'wx1234567890abcdef', REBUILD_WECHAT_APP_SECRET: 'b'.repeat(32), REBUILD_WECHAT_SESSION_SECRET_FILE: secret } };
};
const simulated: typeof fetch = async url => new Response(JSON.stringify(String(url).includes('stable_token')?{access_token:'isolated-token',expires_in:7200}:String(url).includes('msg_sec_check')?{errcode:0,result:{suggest:'pass'},trace_id:'isolated'}:{openid:'retained-wechat-subject',session_key:'simulated-provider-key'}));
it('requires a retained key when WeChat is enabled in production and keeps unconfigured web behavior', () => {
  expect(wechatRuntime({ NODE_ENV: 'production' })).toEqual({});
  const s = setup();
  expect(() => wechatRuntime({ ...s.env, REBUILD_WECHAT_SESSION_SECRET_FILE: undefined })).toThrow(/retained private/);
  expect(wechatRuntime(s.env, simulated).wechatSigningSecret).toBe('a'.repeat(64));
});
it.each(['public', 'symlink', 'hardlink', 'directory', 'relative', 'invalid', 'oversized'])('rejects an unsafe retained key (%s) without exposing contents', kind => {
  const s = setup(); let path = s.secret;
  if (kind === 'public') chmodSync(path, 0o644);
  if (kind === 'symlink') { path = join(s.root, 'link'); symlinkSync(s.secret, path); }
  if (kind === 'hardlink') linkSync(path, join(s.root, 'alias'));
  if (kind === 'directory') { path = join(s.root, 'directory'); mkdirSync(path); }
  if (kind === 'relative') path = 'relative-key';
  if (kind === 'invalid') writeFileSync(path, 'private-value-that-must-not-be-logged');
  if (kind === 'oversized') writeFileSync(path, 'a'.repeat(129));
  expect(() => wechatRuntime({ ...s.env, REBUILD_WECHAT_SESSION_SECRET_FILE: path }, simulated)).toThrow(/^Invalid private WeChat session signing key file$/);
});
it.each([false, true])('recovers pending and confirmed login after restart and a SQLite backup restore (grouped=%s)', async grouped => {
  const s = setup(), path = join(s.root, 'state.sqlite3'), backup = join(s.root, 'backup.sqlite3');
  const initial = openDatabase(path); fixture(initial);
  if (grouped) migrateGroupIsolation(initial, { sourceId: 'retained-wechat-test', groupId: 'g_' + 'a'.repeat(32), name: 'Original', membershipBasis: 'existing_site_accounts', actorRef: 'offline:test' });
  initial.close();
  const origin = 'https://kanban.danndann.cn';
  const boot = async (file: string) => {
    const { db, kind } = openRuntimeStorage(file);
    const options = { db, origin, ...wechatRuntime(s.env, simulated), pairedBackupScheduling: false, musicTrendSampling: false, activityFormationScheduling: false, botEnabledDefault: false, activityBot: { enabled: false } };
    const app = kind === 'group' ? createGroupApplication(options).app : createApp(options); await app.ready();
    return { db, app, close: async () => { await app.close(); db.close(); } };
  };
  const read = async (app: ReturnType<typeof createApp>, cookie = '') => {
    const r = await app.inject({ url: '/api/v2/session', headers: { cookie } }); expect(r.statusCode, r.body).toBe(200);
    return { cookie: String(r.headers['set-cookie'] ?? cookie).split(';')[0]!, viewer: r.json() };
  };
  let running = await boot(path);
  try {
    let guest = await read(running.app); const requestId = randomUUID();
    let headers = { cookie: guest.cookie, origin, 'x-account-scope': guest.viewer.scope, 'x-csrf-token': guest.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01' };
    const write = (route: string, payload: object) => running.app.inject({ method: 'POST', url: '/api/v2/auth/wechat/' + route, payload, headers });
    const started = await write('start', { requestId, code: 'simulated-first-code', confirm: true, acceptPrivacy: true, privacyVersion: PRIVACY_VERSION });
    expect(started.statusCode, started.body).toBe(200); const bindingUrl = started.json().bindingUrl;
    await running.close(); running = await boot(path);
    guest=await read(running.app,guest.cookie);headers={cookie:guest.cookie,origin,'x-account-scope':guest.viewer.scope,'x-csrf-token':guest.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'};
    const status = await running.app.inject({ url: '/api/v2/auth/wechat/status?requestId=' + requestId, headers });
    expect(status.statusCode, status.body).toBe(200); expect(status.json().bindingUrl).toBe(bindingUrl);
    const body = { requestId, confirm: true, createAccount: true, nickname: '獨立微信帳號', acceptPrivacy: true, privacyVersion: PRIVACY_VERSION };
    const created = await write('finish', body); expect(created.statusCode, created.body).toBe(200);
    const memberCookie = String(created.headers['set-cookie']).split(';')[0]!;
    await running.db.backup(backup);
    await running.close(); running = await boot(backup);
    guest=await read(running.app,guest.cookie);headers={cookie:guest.cookie,origin,'x-account-scope':guest.viewer.scope,'x-csrf-token':guest.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'};
    const member = await read(running.app, memberCookie); expect(member.viewer).toMatchObject({ authenticated: true, nickname: '獨立微信帳號', privacyAccepted: true });
    const repeated = await write('finish', body); expect(repeated.statusCode, repeated.body).toBe(200); expect(repeated.headers['set-cookie']).toBe(created.headers['set-cookie']);
    expect(running.db.prepare("SELECT count(*) n FROM account_audit WHERE action='wechat_registered'").get()).toEqual({ n: 1 });
    const logout = await running.app.inject({ method: 'POST', url: '/api/v2/auth/logout', payload: { confirm: true }, headers: { cookie: member.cookie, origin, 'x-account-scope': member.viewer.scope, 'x-csrf-token': member.viewer.csrf } });
    expect(logout.statusCode, logout.body).toBe(200);
    await running.close(); running = await boot(backup);
    guest=await read(running.app,guest.cookie);headers={cookie:guest.cookie,origin,'x-account-scope':guest.viewer.scope,'x-csrf-token':guest.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'};
    expect((await write('finish', body)).statusCode).toBe(409);
    expect(running.db.pragma('integrity_check', { simple: true })).toBe('ok'); expect(running.db.pragma('foreign_key_check')).toEqual([]);
  } finally { await running.close(); }
});
