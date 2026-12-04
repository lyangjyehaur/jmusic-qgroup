import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { createApp } from './app';
import { fixture } from '../testsupport/fixture';
import { saveProfile } from './repositories';
import { blankProfile } from './music-catalog';
import { musicAccessSetting, musicProtectedAPI } from './music-access';

const origin = 'https://rebuild.example', closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
async function setup() {
  const db = openDatabase(':memory:'); fixture(db);
  db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();
  const app = createApp({ db, origin }); await app.ready();
  closers.push(async () => { await app.close(); db.close(); });
  const viewer = async (id: string) => {
    const cookie = 'kanban_session=fixture-' + id, session = (await app.inject({ url: '/api/v2/session', headers: { cookie } })).json();
    return { cookie, origin, 'x-account-scope': session.scope, 'x-csrf-token': session.csrf };
  };
  const admin = await viewer('alice'), member = await viewer('bob');
  const read = (url: string, headers: Record<string, string> = member) => app.inject({ url, headers });
  const post = (url: string, payload: object, headers: Record<string, string> = member) => app.inject({ method: 'POST', url, payload, headers: { ...headers, 'idempotency-key': randomUUID() } });
  const settings = () => read('/api/v2/admin/music-access', admin);
  const change = async (enabled: boolean) => { const before = (await settings()).json(); return post('/api/v2/admin/music-access', { enabled, revision: before.revision, confirm: true }, { ...admin, 'x-admin-csrf': before.adminCsrf }); };
  const fill = () => saveProfile(db, 'bob', { profileId: null, musicEpoch: 0, revision: 0, selections: [{ entryId: 'sub-2', level: 3 }] }, new Date());
  return { db, app, member, admin, read, post, settings, change, fill };
}
it('session includes the same fresh music policy without weakening protected server reads', async () => {
  const s = await setup();
  async function compare(headers: Record<string,string> = {}) {
    const session = (await s.app.inject({url:'/api/v2/session',headers})).json();
    const policy = (await s.app.inject({url:'/api/v2/music-access',headers})).json();
    expect(session.musicAccess).toEqual(policy);
    return session.musicAccess;
  }
  expect(await compare()).toMatchObject({enabled:false,ready:false});
  await s.change(true);
  expect(await compare()).toMatchObject({enabled:true,ready:false});
  expect(await compare(s.member)).toMatchObject({enabled:true,ready:false});
  s.fill();
  expect(await compare(s.member)).toMatchObject({enabled:true,ready:true});
  expect(await compare(s.admin)).toMatchObject({enabled:true,ready:false});
  expect((await s.read('/api/v2/activities/listen',s.admin)).statusCode).toBe(403);
  expect((await s.read('/api/v2/activities/listen',{...s.member,'x-account-scope':'wrong'})).statusCode).toBe(409);
  s.db.prepare("UPDATE music_profiles SET user_id=NULL,erased_at='erased' WHERE user_id='bob'").run();
  expect(await compare(s.member)).toMatchObject({enabled:true,ready:false});
  expect((await s.read('/api/v2/activities/listen')).statusCode).toBe(403);
});
it('defaults off, requires administrator confirmation and audits changes without schema or bot changes', async () => {
  const s = await setup(), schema = s.db.pragma('user_version'), bot = s.db.prepare('SELECT * FROM bot_settings').all();
  expect(musicAccessSetting(s.db)).toEqual({ enabled: false, revision: 0 });
  expect((await s.app.inject({ url: '/api/v2/activities' })).statusCode).toBe(200);
  expect((await s.post('/api/v2/admin/music-access', { enabled: true, revision: 0, confirm: true })).statusCode).toBe(403);
  const initial = (await s.settings()).json(), headers = { ...s.admin, 'x-admin-csrf': initial.adminCsrf };
  expect((await s.post('/api/v2/admin/music-access', { enabled: true, revision: 0, confirm: false }, headers)).statusCode).toBe(400);
  expect((await s.post('/api/v2/admin/music-access', { enabled: true, revision: 0, confirm: true }, { ...headers, 'x-admin-csrf': 'forged' })).statusCode).toBe(403);
  expect((await s.change(true)).json()).toMatchObject({ enabled: true });
  expect((await s.change(true)).json()).toMatchObject({ enabled: true });
  expect(s.db.prepare("SELECT count(*) n FROM admin_audit WHERE action='music_access_required'").get()).toEqual({ n: 1 });
  expect(s.db.pragma('user_version')).toEqual(schema); expect(s.db.prepare('SELECT * FROM bot_settings').all()).toEqual(bot);
});
it('enforces activities, polls, people and legacy signup on the server while keeping filling and recovery reachable', async () => {
  const s = await setup(); await s.change(true);
  for (const url of ['/api/v2/activities', '/api/v2/activities/listen', '/api/v2/activities/listen/roster', '/api/v2/activities/listen/registration', '/api/v2/time-polls', '/api/v2/music/matches', '/api/v2/music/shouts', '/api/v2/music/entries/sub-2/members']) {
    const blocked = await s.read(url); expect(blocked.statusCode, url + blocked.body).toBe(403); expect(blocked.json().code).toBe('MUSIC_ACCESS_REQUIRED');
    expect((await s.app.inject({ url })).statusCode, url).toBe(401);
  }
  for (const url of ['/api/v2/activities/listen/registration/preview', '/api/v2/activities/listen/registration', '/api/v2/me/legacy-requests/registration/retry']) expect((await s.post(url, {})).statusCode, url).toBe(403);
  expect((await s.app.inject({ method: 'HEAD', url: '/api/v2/activities/listen', headers: s.member })).statusCode).toBe(403);
  for (const url of ['/api/v2/music/catalog', '/api/v2/me/music', '/api/v2/me/onboarding', '/api/v2/session', '/api/v2/admin/music-access']) expect((await s.read(url, url.includes('/admin/') ? s.admin : s.member)).statusCode, url).toBe(200);
});
it('a blank profile and dismissed or skipped onboarding cannot satisfy the requirement; saved selections do', async () => {
  const s = await setup(); await s.change(true);
  const profileId = blankProfile(s.db, { id: 'bob', nickname: '小白' }, new Date().toISOString());
  expect((await s.read('/api/v2/music-access')).json()).toMatchObject({ enabled: true, ready: false });
  expect((await s.read('/api/v2/activities/listen')).statusCode).toBe(403);
  let state = (await s.read('/api/v2/me/onboarding')).json();
  expect((await s.post('/api/v2/me/onboarding', { command: 'reminder', reminder: 'dismissed', revision: state.revision, musicEpoch: 0 })).statusCode).toBe(200);
  state = (await s.read('/api/v2/me/onboarding')).json();
  for (const command of [{ command: 'finish' }, { command: 'progress', step: 'complete' }, { command: 'progress', step: 'anime' }]) expect((await s.post('/api/v2/me/onboarding', { ...command, revision: state.revision, musicEpoch: 0 })).statusCode).toBe(403);
  saveProfile(s.db, 'bob', { profileId, musicEpoch: 0, revision: 0, selections: [{ entryId: 'sub-2', level: 3 }] }, new Date());
  expect((await s.read('/api/v2/music-access')).json()).toMatchObject({ ready: true });
  expect((await s.read('/api/v2/activities/listen')).statusCode).toBe(200);
  expect((await s.post('/api/v2/me/onboarding', { command: 'finish', revision: state.revision, musicEpoch: 0 })).statusCode).toBe(200);
});
it('saved members pass without refilling, scope mismatches fail, and unlinking or erasure immediately revokes access', async () => {
  const s = await setup(), profile = s.fill(); await s.change(true);
  expect((await s.read('/api/v2/activities')).statusCode).toBe(200);
  expect((await s.read('/api/v2/activities', { ...s.member, 'x-account-scope': 'stale' })).statusCode).toBe(409);
  s.db.prepare('UPDATE music_profiles SET user_id=NULL WHERE id=?').run(profile.id);
  expect((await s.read('/api/v2/activities')).statusCode).toBe(403);
  s.db.prepare("UPDATE music_profiles SET erased_at='erased' WHERE id=?").run(profile.id);
  expect((await s.read('/api/v2/activities')).statusCode).toBe(403);
  await s.change(false);
  expect((await s.app.inject({ url: '/api/v2/activities' })).statusCode).toBe(200);
});
it('search hides both activity details and member names until music is saved but still searches the catalog', async () => {
  const s = await setup(); await s.change(true);
  const result = (await s.read('/api/v2/search?q=小')).json();
  expect(result.activities).toEqual({ items: [], total: 0, hasMore: false }); expect(result.people.access).toBe('music_required');
  expect((await s.read('/api/v2/search?q=Aimer')).json().music.total).toBe(1);
});
it('rejects stale writes and rolls back the switch if its history cannot be saved', async () => {
  const s = await setup(), first = (await s.settings()).json(); await s.change(true);
  expect((await s.post('/api/v2/admin/music-access', { enabled: false, revision: first.revision, confirm: true }, { ...s.admin, 'x-admin-csrf': first.adminCsrf })).statusCode).toBe(409);
  s.db.exec("CREATE TRIGGER reject_music_switch BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT,'failure'); END");
  expect((await s.change(false)).statusCode).toBe(500); expect((await s.settings()).json()).toMatchObject({ enabled: true });
});
it('classifies paths independently from query strings and leaves administrator and partner boundaries intact', () => {
  for (const path of ['/api/v2/activities/:id/registration', '/api/v2/me/legacy-requests/registration/retry', '/api/v2/music/profiles/:id/comparison']) expect(musicProtectedAPI(path)).toBe(true);
  for (const path of ['/api/v2/admin/music-access', '/api/v2/me/music', '/api/v2/me/privacy', '/api/public/v1/activities']) expect(musicProtectedAPI(path)).toBe(false);
});
