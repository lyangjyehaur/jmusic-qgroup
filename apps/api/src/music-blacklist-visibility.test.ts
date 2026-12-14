import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { createApp } from './app';
import { fixture } from '../testsupport/fixture';
import { matchId, musicMatchingFixture } from '../testsupport/music-matching-fixture';
import { musicShoutFixture } from '../testsupport/music-shout-fixture';
import { readBotMusicRanking } from '../../bot/src/music-ranking';
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
async function setup() {
  const db = openDatabase(':memory:'); fixture(db); musicMatchingFixture(db); musicShoutFixture(db);
  db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();
  // A bound legacy identity must be hidden by its owner, not its QQ text.
  db.prepare("INSERT INTO music_legacy_profiles VALUES(?,'20002','共同最多',1,'private-pin','234567','{}','[]','unlinked')").run(matchId(2));
  const app = createApp({ db, origin: 'https://rebuild.example', pairedBackupScheduling: false }); await app.ready();
  cleanup.push(async () => { await app.close(); db.close(); });
  const cookie = 'kanban_session=fixture-alice', session = (await app.inject({ url: '/api/v2/session', headers: { cookie } })).json();
  const headers = { cookie, origin: 'https://rebuild.example', 'x-account-scope': session.scope, 'x-csrf-token': session.csrf };
  const access = (await app.inject({ url: '/api/v2/admin/session', headers })).json();
  const get = (url: string) => app.inject({ url, headers });
  const post = (url: string, payload: object, extra = {}) => app.inject({ method: 'POST', url, payload, headers: { ...headers, ...extra } });
  const change = (blocked: boolean, revision: number) => post('/api/v2/admin/users/bob/blacklist', { blocked, revision, confirm: true }, { 'x-admin-csrf': access.adminCsrf, 'idempotency-key': randomUUID() });
  return { db, get, post, change };
}
it('hides blocked owners across discovery and all lookup aliases, preserving data and restoring results after unblock', async () => {
  const s = await setup(), id = matchId(2);
  const contents = () => ['music_profiles','music_selections','music_profile_fields','music_profile_contacts','music_legacy_profiles'].map(t => s.db.prepare('SELECT * FROM '+t).all());
  const before = contents(), catalog = (await s.get('/api/v2/music/catalog')).json();
  expect((await s.get('/api/v2/music/matches')).json().matches[0].member.id).toBe(id);
  expect((await s.change(true,0)).statusCode).toBe(200);
  for (const sort of ['rare','familiar']) {
    const response = await s.get('/api/v2/music/matches?sort='+sort); expect(response.statusCode,response.body).toBe(200);
    expect(response.body).not.toContain(id); expect(response.body).not.toContain('共同最多');
    expect(response.json().matches.some((r: any) => r.member.id === matchId(3))).toBe(true);
  }
  const hiddenCatalog = (await s.get('/api/v2/music/catalog')).json();
  expect(hiddenCatalog.stats.members).toBe(catalog.stats.members-1);
  expect(hiddenCatalog.entries.find((e: any) => e.id==='main-0').count).toBe(catalog.entries.find((e: any) => e.id==='main-0').count-1);
  for (const url of ['/api/v2/music/entries/main-0/members','/api/v2/music/trend/members','/api/v2/music/rooms/source','/api/v2/me/music/share','/api/v2/search?q='+encodeURIComponent('共同最多')]) {
    const response = await s.get(url); expect(response.statusCode,response.body).toBe(200); expect(response.body).not.toContain(id); if (url.includes('/search?')) expect(response.json().people.items).toEqual([]); else expect(response.body).not.toContain('共同最多');
  }
  expect((await s.get('/api/v2/music/trend')).json().totals.members).toBe(hiddenCatalog.stats.members);
  for (const alias of [id,'20002','234567']) for (const url of ['/api/v2/music/compare','/api/v2/music/profiles/lookup']) {
    const response = await s.post(url,{query:alias}); expect(response.statusCode,response.body).toBe(404); expect(response.json().code).toBe('NOT_FOUND');
  }
  for (const suffix of ['', '/comparison']) expect((await s.get('/api/v2/music/profiles/'+id+suffix)).statusCode).toBe(404);
  const ranking = readBotMusicRanking(s.db);
  expect(ranking.main.find(e=>e.id==='main-0')!.count).toBe(hiddenCatalog.entries.find((e:any)=>e.id==='main-0').count);
  // Moderators retain canonical data and ownership for review/recovery.
  expect((await s.get('/api/v2/admin/music/'+id)).json()).toMatchObject({id,name:'共同最多'});
  expect(contents()).toEqual(before);
  expect((await s.change(false,1)).statusCode).toBe(200);
  expect((await s.get('/api/v2/music/profiles/'+id)).statusCode).toBe(200);
  expect((await s.get('/api/v2/music/matches')).json().matches[0].member.id).toBe(id);
  expect((await s.get('/api/v2/music/catalog')).json().stats.members).toBe(catalog.stats.members);
  expect(contents()).toEqual(before);
});
it('hides active and historical shouts and their direct links while preserving moderation access', async () => {
  const s = await setup(), active = (await s.get('/api/v2/music/shouts')).json(), history = (await s.get('/api/v2/music/shouts/history')).json();
  expect(active.items.some((r:any)=>r.author?.id===matchId(2))).toBe(true);
  expect((await s.change(true,0)).statusCode).toBe(200);
  for (const path of ['/api/v2/music/shouts','/api/v2/music/shouts/history']) {
    const response = await s.get(path); expect(response.statusCode,response.body).toBe(200); expect(response.body).not.toContain('發布時乙'); expect(response.body).not.toContain(matchId(2));
  }
  for (const row of [...active.items,...history.items].filter((r:any)=>r.author?.id===matchId(2))) expect((await s.get('/api/v2/music/shouts/'+row.id)).statusCode).toBe(404);
  expect((await s.get('/api/v2/admin/shouts')).json().items.some((r:any)=>r.author?.id===matchId(2))).toBe(true);
  expect((await s.get('/api/v2/admin/shouts?period=history')).json().items.some((r:any)=>r.author?.id===matchId(2))).toBe(true);
  expect((await s.change(false,1)).statusCode).toBe(200);
  expect((await s.get('/api/v2/music/shouts')).json().items).toEqual(active.items);
});
