import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '@qgroup/database';
import { PRIVACY_VERSION } from '@qgroup/contracts';
import { createApp, hash } from './app';
import { fixture } from '../testsupport/fixture';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); });
const origin = 'https://rebuild.example', subject = 'A'.repeat(32);
async function setup(routes?: (app: ReturnType<typeof createApp>) => void) {
  const db = openDatabase(':memory:'); fixture(db);
  db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();
  db.prepare("INSERT INTO external_identities VALUES('qq','12345',?,'bob','QQ member','before')").run(subject);
  const app = createApp({ db, origin, pairedBackupScheduling: false, qq: { clientId: '12345', authorize: state => 'https://qq.test/?state=' + state, exchange: async () => ({ subject, nickname: 'Changed nickname', avatarUrl: '', unionId: '' }) } });
  routes?.(app);
  await app.ready(); cleanups.push(async () => { await app.close(); db.close(); });
  async function browser(cookie: string) {
    const response = await app.inject({ url: '/api/v2/session', headers: { cookie } });
    return { cookie: String(response.headers['set-cookie'] ?? cookie).split(';')[0]!, viewer: response.json() };
  }
  type Browser = Awaited<ReturnType<typeof browser>>;
  const get = (b: Browser, url: string) => app.inject({ url, headers: { cookie: b.cookie, 'x-account-scope': b.viewer.scope } });
  const post = (b: Browser, url: string, payload: object, extra = {}) => app.inject({ method: 'POST', url, payload, headers: { cookie: b.cookie, origin, 'x-account-scope': b.viewer.scope, 'x-csrf-token': b.viewer.csrf, ...extra } });
  const alice = await browser('kanban_session=fixture-alice'), bob = await browser('kanban_session=fixture-bob');
  const access = (await get(alice, '/api/v2/admin/session')).json();
  const change = (blocked: boolean, revision: number, key = randomUUID(), id = 'bob', extra = {}) => post(alice, '/api/v2/admin/users/' + id + '/blacklist', { blocked, revision, confirm: true }, { 'x-admin-csrf': access.adminCsrf, 'idempotency-key': key, ...extra });
  return { db, app, browser, get, post, alice, bob, change };
}
describe('panel blacklist', () => {
  it('fences an async response when an administrator blocks its viewer during the request', async () => {
    let started!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; }), pending = new Promise<void>(resolve => { release = resolve; });
    const s = await setup(app => app.get('/api/v2/slow-panel-test', async () => { started(); await pending; return { privateResult: 'must not escape' }; }));
    const response = s.get(s.bob, '/api/v2/slow-panel-test');
    await entered; expect((await s.change(true, 0)).statusCode).toBe(200); release();
    const result = await response; expect(result.statusCode).toBe(403); expect(result.json().code).toBe('ACCOUNT_BLOCKED'); expect(result.body).not.toContain('privateResult');
  });
  it('blocks all read/write entrances on existing sessions, retains data and restores access after unblocking', async () => {
    const s = await setup();
    const tables = ['users','external_identities','attendees','events','music_profiles','music_selections','bot_outbox','bot_settings','finance_entries'];
    const before = tables.map(table => s.db.prepare('SELECT * FROM ' + table).all());
    s.db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('second-bob'), 'bob', 'before');
    const second = await s.browser('kanban_session=second-bob');
    expect((await s.change(true, 0)).statusCode).toBe(200);
    for (const device of [s.bob, second]) {
      for (const url of ['/api/v2/activities','/api/v2/music','/api/v2/music/catalog','/api/v2/me/music','/api/v2/search?q=music','/api/events','/music/api/state','/api/v2/admin/session','/api/public/v1/activities','/api/v2/nonexistent','/auth/qq/callback']) {
        const result = await s.get(device, url);
        expect(result.statusCode, url).toBe(403); expect(result.json().code).toBe('ACCOUNT_BLOCKED'); expect(result.json().message).toContain('看板'); expect(result.json().message).not.toContain('面板');
      }
      for (const url of ['/api/v2/me/music','/api/v2/auth/qq/start','/api/v2/admin/login','/music/api/save']) expect((await s.post(device, url, {})).statusCode).toBe(403);
      expect((await s.browser(device.cookie)).viewer).toMatchObject({ authenticated: true, blocked: true });
    }
    expect(tables.map(table => s.db.prepare('SELECT * FROM ' + table).all())).toEqual(before);
    expect((await s.get(s.alice, '/api/v2/activities')).statusCode).toBe(200);
    expect((await s.get(s.alice, '/api/v2/admin/users/bob')).json()).toMatchObject({ blocked: true, blockRevision: 1 });
    expect((await s.change(false, 1)).statusCode).toBe(200);
    expect((await s.get(s.bob, '/api/v2/activities')).statusCode).toBe(200);
    expect((await s.browser(second.cookie)).viewer.blocked).toBe(false);
    expect(s.db.pragma('foreign_key_check')).toEqual([]);
  });
  it('requires administrator, origin, CSRF, confirmation, revision and a stable retry receipt; rejects self blocking', async () => {
    const s = await setup(), key = randomUUID();
    expect((await s.post(s.bob, '/api/v2/admin/users/bob/blacklist', { blocked: true, revision: 0, confirm: true }, { 'idempotency-key': key })).statusCode).toBe(403);
    for (const extra of [{ origin: 'https://evil.test' }, { 'x-admin-csrf': 'bad' }, { 'x-csrf-token': 'bad' }]) expect((await s.change(true, 0, randomUUID(), 'bob', extra)).statusCode).toBe(403);
    expect((await s.change(true, 0, randomUUID(), 'alice')).statusCode).toBe(403);
    expect((await s.change(true, 0, key)).statusCode).toBe(200);
    expect((await s.change(true, 0, key)).statusCode).toBe(200);
    expect((await s.change(false, 1, key)).statusCode).toBe(409);
    expect((await s.change(false, 0)).statusCode).toBe(409);
    expect(s.db.prepare('SELECT count(*) n FROM panel_blacklist_history').get()).toEqual({ n: 1 });
  });
  it('identifies the same blocked QQ after a fresh authorization and allows only logout and restriction status', async () => {
    const s = await setup(); await s.change(true, 0);
    const guest = await s.browser('');
    const start = await s.post(guest, '/api/v2/auth/qq/start', { mode: 'login', confirm: true, acceptPrivacy: true, privacyVersion: PRIVACY_VERSION, returnTo: '/me/music' });
    const state = new URL(start.json().authorizeUrl).searchParams.get('state')!;
    await s.get(guest, '/auth/qq/callback?' + new URLSearchParams({ state, code: 'test' }));
    const status = (await s.get(guest, '/api/v2/auth/qq/status')).json();
    const finish = await s.post(guest, '/api/v2/auth/qq/finish', { attemptId: status.attemptId, confirm: true });
    expect(finish.statusCode).toBe(200);
    const logged = await s.browser(String(finish.headers['set-cookie']).split(';')[0]!);
    expect(logged.viewer).toMatchObject({ authenticated: true, blocked: true });
    expect((await s.get(logged, '/api/v2/me/music')).statusCode).toBe(403);
    expect((await s.post(logged, '/api/v2/auth/logout', { confirm: true })).statusCode).toBe(200);
    expect((await s.browser(logged.cookie)).viewer.authenticated).toBe(false);
  });
  it('refuses a saved account switch or a preexisting device grant to a blocked account', async () => {
    const s = await setup();
    s.db.prepare('INSERT INTO browser_accounts VALUES(?,?,?)').run(hash('fixture-alice'), 'bob', 'before');
    s.db.prepare("INSERT INTO device_links VALUES('link','SSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSS','bob','pending','2099-01-01','before',NULL)").run();
    await s.change(true, 0);
    expect((await s.post(s.alice, '/api/v2/me/accounts/switch', { scope: s.bob.viewer.scope, confirm: true })).statusCode).toBe(403);
    expect((await s.post(s.alice, '/api/v2/device-links/view', { token: 'SSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSS' })).statusCode).toBe(403);
    expect(s.db.prepare('SELECT user_id FROM browser_sessions WHERE token_hash=?').get(hash('fixture-alice'))).toEqual({ user_id: 'alice' });
  });
});
