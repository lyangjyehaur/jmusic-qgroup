import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { openDatabase, migrateGroupIsolation, provisionGroup } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { musicMatchingFixture, matchId } from '../testsupport/music-matching-fixture';
import { musicShoutFixture } from '../testsupport/music-shout-fixture';
import { settlementFixture } from '../testsupport/settlement-fixture';
import { createApp } from './app';
import { createGroupApplication } from './group-application';
import { readBotMusicRanking, readGroupBotMusicRanking } from '../../bot/src/music-ranking';
import { requireBotGroup } from '@qgroup/database';
import {hash} from './security';

const groupId = 'g_' + 'a'.repeat(32), origin = 'https://original-blacklist.invalid', now = new Date('2026-12-14T00:00:00.000Z');
const closes: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closes.splice(0).reverse()) await close(); });
async function setup(blocked = false, secondGroup = false, slow?: { entered: () => void; pending: Promise<void> }, rooms = false) {
  const old = openDatabase(':memory:'); fixture(old); musicMatchingFixture(old); musicShoutFixture(old, now);
  if (rooms) settlementFixture(old);
  old.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before');");
  old.prepare("INSERT INTO music_legacy_profiles VALUES(?,'20002','共同最多',1,'private-pin','234567','{}','[]','unlinked')").run(matchId(2));
  if (blocked) old.exec("INSERT INTO panel_blacklist VALUES('bob',1,2,'before'); INSERT INTO panel_blacklist_history VALUES(37,'bob','account:alice',1,2,'before');");
  const db = new Database(old.serialize()); db.pragma('foreign_keys=ON');
  migrateGroupIsolation(db, { sourceId: 'blacklist-schema20-unit', groupId, name: '原群', membershipBasis: 'existing_site_accounts', actorRef: 'offline:synthetic' }, now);
  // A synthetic local binding supplies the sealed read context; no QQ client runs.
  db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','unit-app','unit-qq',NULL,'active',1,'unit')").run(groupId);
  const other = secondGroup ? provisionGroup(db, { name: '其他群', adminUserIds: ['bob'] }, 'offline:synthetic', now).id : undefined;
  const options = { origin, now: () => now, csrfSecret: 'original-blacklist-unit', adminCredentialHash:()=>hash('unit-rescue-only'), pairedBackupScheduling: false, musicTrendSampling: false };
  const reference = createApp({ ...options, db: old }), app = createGroupApplication({ ...options, db }).app;
  if (slow) app.get('/api/v2/slow-panel-test', async () => { slow.entered(); await slow.pending; return { privateResult: 'must not escape' }; });
  await reference.ready(); await app.ready();
  closes.push(async () => { await app.close(); await reference.close(); db.close(); old.close(); });
  async function browser(actor: string, target = app) {
    const cookie = 'kanban_session=fixture-' + actor;
    const response = await target.inject({ url: '/api/v2/session', headers: { cookie } });
    return { cookie, ...response.json() };
  }
  const headers = async (actor: string, target = app) => { const b = await browser(actor, target); return { cookie: b.cookie, origin, 'x-account-scope': b.scope, 'x-csrf-token': b.csrf }; };
  const get = async (url: string, actor = 'alice', target = app) => target.inject({ url, headers: await headers(actor, target) });
  const change = async (blocked: boolean, revision: number, key = randomUUID(), actor = 'alice', target = app) => {
    const h = await headers(actor, target), access = (await target.inject({ url: '/api/v2/admin/session', headers: h })).json();
    return target.inject({ method: 'POST', url: '/api/v2/admin/users/bob/blacklist', payload: { blocked, revision, confirm: true }, headers: { ...h, 'x-admin-csrf': access.adminCsrf ?? 'unavailable', 'idempotency-key': key } });
  };
  const pairedChange = async (blocked: boolean, revision: number, key = randomUUID()) => {
    const expected = await change(blocked, revision, key, 'alice', reference), actual = await change(blocked, revision, key);
    expect(actual.statusCode).toBe(expected.statusCode); expect(actual.rawPayload).toEqual(expected.rawPayload); return actual;
  };
  const pairedGet = async (url: string, actor = 'alice') => { const expected = await get(url, actor, reference), actual = await get(url, actor); expect(actual.statusCode, url).toBe(expected.statusCode); expect(actual.rawPayload, url).toEqual(expected.rawPayload); return actual; };
  return { db, old, app, reference, other, browser, headers, get, change, pairedChange, pairedGet };
}

it('retains preexisting blocked sessions, full restriction bodies and original history without any new group', async () => {
  const s = await setup(true);
  expect(s.db.prepare('SELECT count(*) n FROM groups').get()).toEqual({ n: 1 });
  const before = s.db.prepare('SELECT * FROM browser_sessions ORDER BY rowid').all();
  for (const url of ['/api/v2/session', '/api/v2/activities', '/api/v2/music/catalog', '/api/v2/me/music', '/api/v2/search?q=music', '/api/events', '/music/api/state', '/api/v2/admin/session', '/api/v2/nonexistent', '/auth/qq/callback']) {
    const result = await s.pairedGet(url, 'bob');
    if (url !== '/api/v2/session') { expect(result.statusCode).toBe(403); expect(result.json().code).toBe('ACCOUNT_BLOCKED'); }
    else expect(result.json()).toMatchObject({ authenticated: true, blocked: true });
  }
  expect(s.db.prepare('SELECT * FROM browser_sessions ORDER BY rowid').all()).toEqual(before);
  expect(s.db.prepare('SELECT rowid,* FROM panel_blacklist ORDER BY rowid').all()).toEqual(s.old.prepare('SELECT rowid,* FROM panel_blacklist ORDER BY rowid').all());
  expect(s.db.prepare('SELECT * FROM panel_blacklist_history ORDER BY id').all()).toEqual(s.old.prepare('SELECT * FROM panel_blacklist_history ORDER BY id').all());
  expect((await s.pairedChange(false, 2)).statusCode).toBe(200);
  expect((await s.pairedGet('/api/v2/activities', 'bob')).statusCode).toBe(200);
  expect((await s.pairedGet('/api/v2/session', 'bob')).json()).toMatchObject({ authenticated: true, blocked: false });
});

it('keeps public discovery, all lookup aliases, shouts, moderation and bot ranking in parity through block and unblock', async () => {
  const s = await setup(), id = matchId(2);
  const contents = () => ['users','browser_sessions','music_profiles','music_selections','music_profile_fields','music_profile_contacts','music_legacy_profiles','bot_outbox'].map(t => {
    const columns = (s.old.prepare('PRAGMA table_info(' + t + ')').all() as { name: string }[]).map(r => '"' + r.name + '"').join(',');
    return s.db.prepare('SELECT ' + columns + ' FROM ' + t + ' ORDER BY rowid').all();
  });
  const before = contents();
  const discovery = ['/api/v2/music/catalog','/api/v2/music/matches?sort=rare','/api/v2/music/matches?sort=familiar','/api/v2/music/entries/main-0/members','/api/v2/music/trend/members','/api/v2/music/trend','/api/v2/music/rooms/source','/api/v2/me/music/share','/api/v2/search?q='+encodeURIComponent('共同最多'),'/api/v2/music/shouts','/api/v2/music/shouts/history'];
  for (const url of discovery) await s.pairedGet(url);
  const active = (await s.get('/api/v2/music/shouts')).json(), history = (await s.get('/api/v2/music/shouts/history')).json();
  const key = randomUUID(); expect((await s.pairedChange(true, 0, key)).statusCode).toBe(200);
  expect((await s.pairedChange(true, 0, key)).statusCode).toBe(200);
  expect((await s.pairedChange(false, 1, key)).statusCode).toBe(409);
  for (const url of discovery) {
    const r = await s.pairedGet(url); expect(r.body).not.toContain(id);
    // Search returns the submitted query verbatim; only results must omit the owner.
    if (url.startsWith('/api/v2/search?')) { expect(r.json().q).toBe('共同最多'); expect(r.json().people.items).toEqual([]); }
    else expect(r.body).not.toContain('共同最多');
  }
  for (const alias of [id, '20002', '234567']) for (const url of ['/api/v2/music/compare', '/api/v2/music/profiles/lookup']) {
    const expected = await s.reference.inject({ method: 'POST', url, payload: { query: alias }, headers: await s.headers('alice', s.reference) });
    const actual = await s.app.inject({ method: 'POST', url, payload: { query: alias }, headers: await s.headers('alice') });
    expect(actual.statusCode).toBe(404); expect(actual.rawPayload).toEqual(expected.rawPayload);
  }
  for (const row of [...active.items, ...history.items].filter((r: { author?: { id: string } }) => r.author?.id === id)) expect((await s.pairedGet('/api/v2/music/shouts/' + row.id)).statusCode).toBe(404);
  expect((await s.pairedGet('/api/v2/admin/music/' + id)).json()).toMatchObject({ id, name: '共同最多' });
  await s.pairedGet('/api/v2/admin/shouts'); await s.pairedGet('/api/v2/admin/shouts?period=history');
  const ranking = readGroupBotMusicRanking(s.db, requireBotGroup(s.db, 'unit-app', 'unit-qq'));
  expect(ranking).toEqual(readBotMusicRanking(s.old));
  expect(contents()).toEqual(before);
  expect((await s.pairedChange(false, 1)).statusCode).toBe(200);
  for (const url of discovery) await s.pairedGet(url);
  expect(contents()).toEqual(before); expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('fences an async candidate response after an original administrator blocks the viewer', async () => {
  let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; }), pending = new Promise<void>(resolve => { release = resolve; });
  const s = await setup(false, false, { entered, pending }), response = s.get('/api/v2/slow-panel-test', 'bob');
  await ready; expect((await s.change(true, 0)).statusCode).toBe(200); release();
  const result = await response; expect(result.statusCode).toBe(403); expect(result.json().code).toBe('ACCOUNT_BLOCKED'); expect(result.body).not.toContain('privateResult');
});

it.each([false, true].flatMap(secondGroup => [null, 'listen', 'past', 'karaoke'].map(eventId => ({ secondGroup, eventId }))))(
  'accepts pre-migration room calculations and isolates fingerprints (secondGroup=$secondGroup, event=$eventId)', async ({secondGroup,eventId}) => {
    const s = await setup(false, secondGroup, undefined, true);
      const suffix = eventId ? '?eventId=' + eventId : '', url = '/api/v2/music/rooms';
      const expected = await s.get(url + '/source' + suffix, 'alice', s.reference);
      const original = await s.get(url + '/source' + suffix);
      expect(expected.statusCode, expected.body).toBe(200);
      expect(original.statusCode, original.body).toBe(200); expect(original.rawPayload).toEqual(expected.rawPayload);
      const source = expected.json(), input = { command: 'analyze', sourceVersion: source.sourceVersion,
        selected: source.members.filter((m: { profileId: string | null }) => m.profileId).map((m: { id: string }) => m.id) };
      const before = await s.reference.inject({ method: 'POST', url: url + '/calculate' + suffix, payload: input, headers: await s.headers('alice', s.reference) });
      const after = await s.app.inject({ method: 'POST', url: url + '/calculate' + suffix, payload: input, headers: await s.headers('alice') });
      expect(before.statusCode, before.body).toBe(200); expect(after.statusCode, after.body).toBe(200); expect(after.rawPayload).toEqual(before.rawPayload);
      const scoped = await s.get('/api/v2/groups/' + groupId + '/music/rooms/source' + suffix);
      expect(scoped.statusCode, scoped.body).toBe(200); expect(scoped.json().sourceVersion).not.toBe(source.sourceVersion);
      // Neither a group hint nor an explicit group's source can switch the legacy alias.
      const hinted = await s.app.inject({ url: url + '/source' + suffix, headers: { ...await s.headers('alice'), 'x-group-id': s.other ?? groupId } });
      expect(hinted.rawPayload).toEqual(expected.rawPayload);
      const rejected = await s.app.inject({ method: 'POST', url: url + '/calculate' + suffix,
        headers: await s.headers('alice'), payload: { ...input, sourceVersion: scoped.json().sourceVersion } });
      expect(rejected.statusCode).toBe(409); expect(rejected.json().code).toBe('ROOM_SOURCE_CHANGED');
    expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('rejects a new group administrator at the original global blacklist entrance without changing any row', async () => {
  const s = await setup(false, true), before = s.db.serialize();
  expect((await s.get('/api/v2/admin/users', 'bob')).statusCode).toBe(403);
  expect((await s.change(true, 0, randomUUID(), 'bob')).statusCode).toBe(403);
  expect(s.db.serialize()).toEqual(before);
  expect(s.db.prepare('SELECT * FROM panel_blacklist').all()).toEqual([]);
});

it.each(['account','rescue'] as const)('retains original shout revisions, delete receipts and retry authority (%s)',async method=>{
  const s=await setup(false,true),id='shout-bob';
  const credentialCookie='kanban_session=unit-rescue-visitor; kanban_admin=unit-rescue-admin';
  for(const db of [s.old,s.db]){
    db.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('unit-rescue-visitor'),new Date(now.getTime()+3600000).toISOString(),now.toISOString());
    db.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash('unit-rescue-admin'),hash('unit-rescue-only'),new Date(now.getTime()+3600000).toISOString(),now.toISOString());
  }
  async function headers(target=s.app){
    if(method==='account')return s.headers('alice',target);
    const session=(await target.inject({url:'/api/v2/session',headers:{cookie:credentialCookie}})).json();
    return {cookie:credentialCookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};
  }
  const expected=await s.reference.inject({url:'/api/v2/admin/shouts/'+id,headers:await headers(s.reference)}),actual=await s.app.inject({url:'/api/v2/admin/shouts/'+id,headers:await headers()});
  expect(expected.statusCode,expected.body).toBe(200);expect(actual.rawPayload).toEqual(expected.rawPayload);
  const payload={revision:expected.json().revision,confirm:true},key=randomUUID();
  async function remove(target=s.app){
    const h=await headers(target),access=(await target.inject({url:'/api/v2/admin/session',headers:h})).json();
    return target.inject({method:'POST',url:'/api/v2/admin/shouts/'+id+'/delete',headers:{...h,'x-admin-csrf':access.adminCsrf,'idempotency-key':key},payload});
  }
  const oldResult=await remove(s.reference),result=await remove();expect(oldResult.statusCode,oldResult.body).toBe(200);expect(result.statusCode,result.body).toBe(200);expect(result.rawPayload).toEqual(oldResult.rawPayload);
  expect(s.db.prepare('SELECT * FROM auth_requests ORDER BY rowid').all()).toEqual(s.old.prepare('SELECT * FROM auth_requests ORDER BY rowid').all());
  const unchanged=s.db.serialize();expect((await remove()).rawPayload).toEqual((await remove(s.reference)).rawPayload);expect(s.db.serialize()).toEqual(unchanged);
  expect(s.db.prepare('SELECT id FROM music_shouts WHERE group_id=? AND id=?').get(groupId,id)).toBeUndefined();
  const originalColumns='id,shout_id,actor_ref,created_at';expect(s.db.prepare('SELECT '+originalColumns+' FROM music_shout_deletions ORDER BY id').all()).toEqual(s.old.prepare('SELECT '+originalColumns+' FROM music_shout_deletions ORDER BY id').all());
  expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
