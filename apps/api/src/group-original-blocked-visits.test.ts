import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase,migrateGroupIsolation,provisionGroup } from '@qgroup/database';
import { PRIVACY_VERSION } from '@qgroup/contracts';
import { createApp,hash } from './app';
import {createGroupApplication} from './group-application';
import { fixture } from '../testsupport/fixture';
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); });
async function setup(route?: (app: ReturnType<typeof createApp>) => void, seed?: (db: ReturnType<typeof openDatabase>) => void) {
  const db = openDatabase(':memory:'); fixture(db);
  db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();
  db.prepare("INSERT INTO external_identities VALUES('qq','12345',?,'bob','QQ member','before')").run('A'.repeat(32));
  seed?.(db);
  migrateGroupIsolation(db,{sourceId:'current-single21-visits',groupId:'g_'+ 'a'.repeat(32),name:'原群',membershipBasis:'existing_site_accounts',actorRef:'isolated-validation'},new Date('2026-12-14T00:00:00.000Z'));
  let time = new Date('2026-12-14T00:00:00.000Z'); const origin = 'https://rebuild.example';
  const app = createGroupApplication({ db, origin, now: () => time, pairedBackupScheduling: false, qq: { clientId: '12345', authorize: state => 'https://qq.test/?state=' + state, exchange: async () => ({ subject: 'A'.repeat(32), nickname: 'QQ member', avatarUrl: '', unionId: '' }) } }).app;
  route?.(app); await app.ready(); cleanups.push(async () => { await app.close(); db.close(); });
  async function browser(cookie: string) { const response = await app.inject({ url: '/api/v2/session', headers: { cookie } }); return { cookie: String(response.headers['set-cookie'] ?? cookie).split(';')[0]!, ...response.json() }; }
  const alice = await browser('kanban_session=fixture-alice'), bob = await browser('kanban_session=fixture-bob');
  const get = (b: typeof alice, url: string, extra = {}, remoteAddress?: string) => app.inject({ url, remoteAddress, headers: { cookie: b.cookie, 'x-account-scope': b.scope, ...extra } });
  const post = (b: typeof alice, url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { cookie: b.cookie, origin, 'x-account-scope': b.scope, 'x-csrf-token': b.csrf } });
  return { db, app, alice, bob, get, post, browser, block: () => db.prepare("INSERT INTO panel_blacklist VALUES('bob',1,1,'now')").run(), advance: (stamp: string) => { time = new Date(stamp); } };
}
describe('original-group blocked visits preserve current main behavior', () => {
  it('keeps other-group accounts and metadata outside original administration despite caller group hints', async () => {
    const s = await setup();
    s.db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other-member', hash('synthetic-other-token'), '他群私人稱呼', 'before');
    s.db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('synthetic-other-token'),'other-member','2026-12-14T00:00:00.000Z');
    const other = provisionGroup(s.db, { name: '他群', adminUserIds: ['other-member'] }, 'isolated-validation', new Date('2026-12-14T00:00:00.000Z')).id;
    const insert = s.db.prepare("INSERT INTO panel_blocked_visits(user_id,minute,kind,method,path,address,first_at,last_at,count) VALUES(?,'before','denied','GET','/api/test','198.51.100.1','before','before',1)");
    insert.run('bob'); insert.run('other-member');
    s.db.prepare("UPDATE users SET nickname='全域新稱呼' WHERE id='bob'").run();
    s.db.prepare("INSERT INTO admin_user_metadata(group_id,user_id,note,manual_qq,revision,updated_at,updated_by) VALUES(?, 'other-member', '', '987654321', 1, 'before', 'isolated-validation')").run(other);
    const endpoint = '/api/v2/admin/blocked-visits', response = await s.get(s.alice, endpoint, { 'x-group-id': other });
    expect(response.statusCode).toBe(200);
    expect(response.json().visits).toEqual([expect.objectContaining({ userId: 'bob', nickname: '小白' })]);
    expect(response.body).not.toMatch(/他群私人稱呼|全域新稱呼|other-member|987654321/);
    expect((await s.get(s.alice, endpoint + '?search=987654321')).json().visits).toEqual([]);
    expect((await s.get(s.alice, endpoint + '?userId=other-member')).statusCode).toBe(404);
    expect((await s.get(s.alice, '/api/v2/admin/users/other-member/blocked-visits')).statusCode).toBe(404);
    const member = await s.browser('kanban_session=synthetic-other-token');
    expect((await s.get(member, endpoint)).statusCode).toBe(403);
    expect((await s.get(member, '/api/v2/groups/' + other + '/admin/blocked-visits')).statusCode).toBe(404);
  });
  it('queries every account together, including unblocked history, with stable pagination and literal account filters', async () => {
    const s = await setup(undefined, db => {
      for (const [id, nickname] of [['charlie', '歷史帳號'], ['closed', '已關閉帳號']]) db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, 'synthetic-' + id, nickname, 'before');
      db.prepare("INSERT INTO panel_blacklist VALUES('bob',0,1,'before'),('charlie',0,2,'before')").run();
      db.prepare("INSERT INTO admin_user_metadata(user_id,manual_qq,note,revision,updated_at,updated_by) VALUES('charlie','123456','private-note',1,'before','account:alice')").run();
      const insert = db.prepare('INSERT INTO panel_blocked_visits(user_id,minute,kind,method,path,address,first_at,last_at,count) VALUES(?,?,?,\'GET\',\'/api/test\',\'198.51.100.1\',?,?,1)');
      for (let i = 0; i < 60; i++) { const stamp = new Date(Date.UTC(2026,11,14,0,i)).toISOString(); insert.run(i % 2 ? 'bob' : 'charlie', stamp, i % 3 ? 'denied' : 'status', stamp, stamp); }
      insert.run('closed', 'before', 'denied', 'before', 'before');
      db.prepare("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('closure','closed','completed','before','before')").run();
    });
    s.db.prepare("UPDATE panel_blacklist SET blocked=1 WHERE user_id='bob'").run();
    const endpoint = '/api/v2/admin/blocked-visits';
    const first = await s.get(s.alice, endpoint); expect(first.statusCode).toBe(200);
    const page = first.json(); expect(page.visits).toHaveLength(50); expect(page.retention).toBe('permanent');
    const second = (await s.get(s.alice, endpoint + '?before=' + page.nextCursor)).json(); expect(second.visits).toHaveLength(10); expect(second.nextCursor).toBeNull();
    const rows = [...page.visits, ...second.visits]; expect(new Set(rows.map(row => row.id)).size).toBe(60);
    expect(rows.map(row => row.id)).toEqual([...rows.map(row => row.id)].sort((a, b) => b - a));
    expect(rows.filter(row => row.userId === 'bob').every(row => row.blocked === true && row.nickname === '小白')).toBe(true);
    expect(rows.filter(row => row.userId === 'charlie').every(row => row.blocked === false)).toBe(true);
    expect(first.body).not.toMatch(/private-note|synthetic-|已關閉帳號|token_hash|subject/);
    for (const [query, id] of [['userId=bob', 'bob'], ['search=BOB', 'bob'], ['search=' + encodeURIComponent('歷史'), 'charlie'], ['search=123456', 'charlie']]) {
      const result = (await s.get(s.alice, endpoint + '?' + query)).json(); expect(result.visits).toHaveLength(30); expect(result.visits.every((row: { userId: string }) => row.userId === id)).toBe(true);
    }
    expect((await s.get(s.alice, endpoint + '?search=%25')).json().visits).toEqual([]);
    const range = new URLSearchParams({ kind: 'status', from: '2026-12-14T00:10:00Z', to: '2026-12-14T00:20:00.000Z' });
    const filtered = (await s.get(s.alice, endpoint + '?' + range)).json(); expect(filtered.visits).toHaveLength(3); expect(filtered.visits.every((row: { kind: string }) => row.kind === 'status')).toBe(true);
    for (const id of ['missing', 'closed']) expect((await s.get(s.alice, endpoint + '?userId=' + id)).statusCode).toBe(404);
  });
  it('guards the unified history with current administrator authority and strict filters', async () => {
    const s = await setup(), endpoint = '/api/v2/admin/blocked-visits';
    expect((await s.get(s.bob, endpoint)).statusCode).toBe(403);
    const guest = await s.browser(''); expect((await s.get(guest, endpoint)).statusCode).toBe(401);
    expect((await s.get(s.alice, endpoint, { 'x-account-scope': 'stale-scope' })).statusCode).toBe(409);
    for (const query of ['kind=bad', 'before=0', 'before=1.5', 'unknown=x', 'userId=', 'from=invalid', 'search=' + 'x'.repeat(101), 'from=2026-12-15T00:00:00Z&to=2026-12-14T00:00:00Z']) expect((await s.get(s.alice, endpoint + '?' + query)).statusCode).toBe(400);
    s.db.prepare("UPDATE user_admin_roles SET is_admin=0,revision=2 WHERE user_id='alice'").run(); expect((await s.get(s.alice, endpoint)).statusCode).toBe(403);
  });
  it('records denied APIs, restriction status and pages once, omitting secrets, assets and unblocked users', async () => {
    const s = await setup(); s.block();
    for (let i = 0; i < 2; i++) expect((await s.get(s.bob, '/api/v2/me/music?code=secret-token', { 'x-real-ip': '203.0.113.9' }, '127.0.0.1')).statusCode).toBe(403);
    expect((await s.post(s.bob, '/api/v2/me/music', { privateValue: 'secret-body' })).statusCode).toBe(403);
    await s.get(s.bob, '/api/v2/session'); await s.get(s.bob, '/me/music', { accept: 'text/html' }); await s.get(s.bob, '/assets/test.js'); await s.get(s.alice, '/api/v2/me/music');
    const result = await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits'); expect(result.statusCode).toBe(200);
    const rows = result.json().visits; expect(rows).toHaveLength(4);
    expect(rows.find((row: any) => row.method === 'GET' && row.kind === 'denied')).toMatchObject({ path: '/api/v2/me/music', address: '203.0.113.9', count: 2 });
    expect(rows.map((row: any) => row.kind).sort()).toEqual(['denied','denied','page','status']); expect(result.body).not.toMatch(/secret-token|secret-body|kanban_session|assets\/test/);
    expect((await s.get(s.bob, '/api/v2/admin/users/bob/blocked-visits')).statusCode).toBe(403);
    const guest = await s.browser(''); expect((await s.get(guest, '/api/v2/admin/users/bob/blocked-visits')).statusCode).toBe(401);
    s.db.prepare("UPDATE panel_blacklist SET blocked=0 WHERE user_id='bob'").run(); const before = s.db.prepare('SELECT count(*) n FROM panel_blocked_visits').get();
    expect((await s.get(s.bob, '/api/v2/me/music')).statusCode).toBe(200); expect(s.db.prepare('SELECT count(*) n FROM panel_blocked_visits').get()).toEqual(before);
    expect((await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits')).json().visits.length).toBeGreaterThan(0);
  });
  it('ignores forged forwarded addresses and redacts secret path parameters', async () => {
    const s = await setup(); s.block(); await s.get(s.bob, '/api/v2/activities/event/access/private-invite?state=secret', { 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '203.0.113.9' }, '198.51.100.4');
    expect(s.db.prepare('SELECT path,address FROM panel_blocked_visits').get()).toEqual({ path: '/api/v2/activities/:id/access/:token', address: '198.51.100.4' });
  });
  it('records a newly blocked async response once without exposing its result', async () => {
    let entered!: () => void, release!: () => void; const begun = new Promise<void>(resolve => { entered = resolve; }), wait = new Promise<void>(resolve => { release = resolve; });
    const s = await setup(app => app.get('/api/v2/slow-visit', async () => { entered(); await wait; return { secret: true }; }));
    const request = s.get(s.bob, '/api/v2/slow-visit'); await begun; s.block(); release(); const response = await request;
    expect(response.statusCode).toBe(403); expect(response.body).not.toContain('secret'); expect(s.db.prepare('SELECT kind,count FROM panel_blocked_visits').all()).toEqual([{ kind: 'denied', count: 1 }]);
  });
  it('records a blocked identity after fresh QQ login rotates the visitor cookie', async () => {
    const s = await setup(); s.block(); const guest = await s.browser('');
    const start = await s.post(guest, '/api/v2/auth/qq/start', { mode: 'login', confirm: true, acceptPrivacy: true, privacyVersion: PRIVACY_VERSION, returnTo: '/me/music' });
    const state = new URL(start.json().authorizeUrl).searchParams.get('state')!; await s.get(guest, '/auth/qq/callback?' + new URLSearchParams({ state, code: 'private-oauth-code' }));
    const status = (await s.get(guest, '/api/v2/auth/qq/status')).json(); expect((await s.post(guest, '/api/v2/auth/qq/finish', { attemptId: status.attemptId, confirm: true })).statusCode).toBe(200);
    expect(s.db.prepare('SELECT user_id,kind,path,count FROM panel_blocked_visits').all()).toEqual([{ user_id: 'bob', kind: 'login', path: '/api/v2/auth/qq/finish', count: 1 }]);
  });
  it('filters and paginates only the target account', async () => {
    const s = await setup(); s.block(); for (let i = 0; i < 60; i++) { s.advance(new Date(Date.UTC(2026,11,14,0,i)).toISOString()); await s.get(s.bob, '/api/v2/me/music'); }
    const first = (await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits?kind=denied')).json(); expect(first.visits).toHaveLength(50);
    const second = (await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits?kind=denied&before=' + first.nextCursor)).json(); expect(second.visits).toHaveLength(10); expect(second.nextCursor).toBeNull();
    expect(new Set([...first.visits, ...second.visits].map(row => row.id)).size).toBe(60);
    const range = new URLSearchParams({ from: '2026-12-14T00:10:00.000Z', to: '2026-12-14T00:20:00.000Z' }); expect((await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits?' + range)).json().visits).toHaveLength(10);
    const shortRange = new URLSearchParams({ from: '2026-12-14T00:10:00Z', to: '2026-12-14T00:20:00Z' }); expect((await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits?' + shortRange)).json().visits).toHaveLength(10);
    const equalRange = new URLSearchParams({ from: '2026-12-14T00:10:00.000Z', to: '2026-12-14T00:10:00Z' }); expect((await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits?' + equalRange)).statusCode).toBe(400);
    expect((await s.get(s.alice, '/api/v2/admin/users/alice/blocked-visits')).json().visits).toEqual([]); expect((await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits?kind=bad')).statusCode).toBe(400);
  });
  it('retains and queries old records beyond the former row limit across startup and new writes', async () => {
    const s = await setup(undefined, db => {
      db.prepare("INSERT INTO panel_blacklist VALUES('bob',1,1,'before')").run();
      const insert = db.prepare("INSERT INTO panel_blocked_visits(user_id,minute,kind,method,path,address,first_at,last_at,count) VALUES('bob',?,'denied','GET','/api/test','198.51.100.1','2010-01-01T00:00:00.000Z','2010-01-01T00:00:00.000Z',1)");
      db.transaction(() => { for (let i = 0; i < 10005; i++) insert.run('historical-' + i); })();
    });
    expect((await s.get(s.bob, '/api/v2/me/music')).statusCode).toBe(403);
    expect(s.db.prepare('SELECT count(*) n FROM panel_blocked_visits').get()).toEqual({ n: 10007 });
    const oldest = await s.get(s.alice, '/api/v2/admin/users/bob/blocked-visits?before=2&to=2011-01-01T00:00:00.000Z');
    expect(oldest.statusCode).toBe(200);
    expect(oldest.json()).toMatchObject({ retention: 'permanent', nextCursor: null, visits: [{ id: 1, firstAt: '2010-01-01T00:00:00.000Z', count: 1 }] });
  });
});
