import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requirePublicAnimeCatalogGroup, requirePublicMusicCatalogGroup, requireActivityGrantGroup, changeGroupMemberships, readGroupPolicy, updateGroupPolicy, withGroupTransaction, updateGroupNickname, type DB } from '@qgroup/database';
import { AnimeMetadata } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';
import { createSecurity, accountScope, hash } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupAnime } from './group-anime';
import { registerAnime, animeMatches } from './anime';
import { groupAnimeCatalog, groupAnimeMatches, myGroupAnime } from './group-anime-data';
import type { AnimeProvider } from './anime-provider';

const groupA = 'g_' + 'a'.repeat(32), entryA = 'a_' + '1'.repeat(24), origin = 'https://anime.invalid', time = new Date('2026-12-06T08:00:00Z');
const standard = AnimeMetadata.parse({ sourceId: 328609, title: '孤獨搖滾', originalTitle: 'ぼっち・ざ・ろっく！', aliases: ['Bocchi the Rock!'], airDate: '2022-10-08', format: 'TV', episodes: 12, summary: '來源簡介', posterUrl: null });
const song = { title: '青春コンプレックス', artist: '結束バンド', version: '', role: 'OP' as const, sequence: 1, note: 'eps 1-12' };
const provider: AnimeProvider = {
  search: async () => [standard], subject: async sourceId => ({ entry: { ...standard, sourceId }, related: [{ sourceId: 537409, title: '第二季', relation: '续集' }] }),
  themeSearch: async () => [{ sourceId: 'bgm_328609', title: standard.title, originalTitle: standard.originalTitle, year: 2022, format: 'TV' }],
  themes: async sourceId => ({ candidate: { sourceId, title: standard.title, originalTitle: standard.originalTitle, year: 2022, format: 'TV' }, songs: [song], sourceUrls: ['https://bgm.tv/subject/328609'] }),
};
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const snapshot = (db: DB, groupId: string) => groupOwnedTables.map(table => db.prepare('SELECT * FROM ' + table + ' WHERE group_id=?').all(groupId));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
async function setup(custom = provider) {
  const db = openDatabase(':memory:'), old = openDatabase(':memory:');
  for (const d of [db, old]) {
    fixture(d);
    d.prepare('INSERT INTO anime_entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(entryA, standard.sourceId, 'bangumi:' + standard.sourceId, standard.title, standard.originalTitle, JSON.stringify(standard.aliases), standard.airDate, standard.format, standard.episodes, standard.summary, standard.posterUrl, 'alice', 0, time.toISOString());
    d.prepare('INSERT INTO anime_songs VALUES(?,?,?,?,?,NULL)').run('s_source', 'source-song', song.title, song.artist, '');
    d.prepare('INSERT INTO anime_themes VALUES(?,?,?,?,?,?)').run(entryA, 's_source', song.role, song.sequence, song.note, 'https://bgm.tv/subject/328609');
    for (const userId of ['alice', 'bob']) {
      d.prepare('INSERT INTO anime_preferences VALUES(?,?,?,?,?,?)').run(userId, entryA, 'completed', 2, 12, 1);
      d.prepare('INSERT INTO anime_song_skills VALUES(?,?,?,?)').run(userId, 's_source', 'yes', 1);
      d.prepare('INSERT INTO anime_sharing VALUES(?,?,?)').run(userId, 1, 1);
    }
    d.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'unit')").run();
  }
  migrateGroupIsolation(db, { sourceId: 'unit-anime', groupId: groupA, name: 'A', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, time);
  const b = provisionGroup(db, { name: 'B', adminUserIds: ['alice'] }, 'offline:unit', time);
  changeGroupMemberships(db, requireGroupMember(db, b.id, 'alice'), { members: [{ userId: 'bob', role: 'member', status: 'active', revision: 0 }] }, time);
  const app = Fastify(), oldApp = Fastify(), security = createSecurity(db, origin, () => time, 'unit'), oldSecurity = createSecurity(old, origin, () => time, 'unit');
  for (const a of [app, oldApp]) {
    await a.register(cookie); registerHttpResponseValidation(a);
    a.setErrorHandler((error, _request, reply) => {
      if (error instanceof DomainError) return reply.code(error.status).send({ code: error.code, message: error instanceof Error ? error.message : 'unknown' });
      if (error instanceof z.ZodError) return reply.code(400).send({ code: 'INVALID_INPUT' });
      return reply.code(500).send({ code: 'INTERNAL_ERROR', message: error instanceof Error ? error.message : 'unknown' });
    });
  }
  registerGroupAnime(app, db, security, () => time, custom); registerAnime(oldApp, old, oldSecurity, () => time, provider);
  await app.ready(); await oldApp.ready(); cleanup.push(async () => { await app.close(); await oldApp.close(); db.close(); old.close(); });
  const headers = (userId = 'alice'): Record<string, string> => ({ cookie: 'kanban_session=fixture-' + userId, 'x-account-scope': accountScope(userId) });
  const writeHeaders = (groupId = b.id, userId = 'alice') => ({ ...headers(userId), origin, 'x-csrf-token': security.csrf({ kind: 'member', id: userId, nickname: userId, tokenHash: hash('fixture-' + userId), scope: accountScope(userId) }), 'x-group-scope': groupAuthorityScope(accountScope(userId), requireGroupMember(db, groupId, userId)) });
  const read = (path = 'anime', groupId = b.id, userId: string | null = 'alice', patch: object = {}) => app.inject({ url: '/api/v2/groups/' + groupId + '/' + path, headers: { ...(userId ? headers(userId) : {}), ...patch } });
  const write = (path: string, body: object, groupId = b.id, userId = 'alice', key = randomUUID(), patch: object = {}) => app.inject({ method: 'POST', url: '/api/v2/groups/' + groupId + '/' + path, headers: { ...writeHeaders(groupId, userId), 'idempotency-key': key, ...patch }, payload: body });
  const add = async (groupId = b.id, userId = 'alice', key = randomUUID()) => { const result = await write('anime', { command: 'import', sourceId: standard.sourceId, confirm: true }, groupId, userId, key); expect(result.statusCode, result.body).toBe(200); return result.json().id as string; };
  const role = (userId: string, role: 'admin' | 'member', status: 'active' | 'left', groupId = b.id) => {
    const revision = (db.prepare('SELECT revision FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId, userId) as { revision: number }).revision;
    changeGroupMemberships(db, requireGroupMember(db, groupId, 'alice'), { members: [{ userId, role, status, revision }] }, time);
  };
  const metadata = { command: 'metadata', title: '修正', originalTitle: standard.originalTitle, aliases: [], airDate: standard.airDate, format: 'TV', episodes: 12 };
  const policy = (groupId = b.id, isPublic = true) => { const context = requireGroupMember(db, groupId, 'alice'), value = readGroupPolicy(db, context); updateGroupPolicy(db, context, { ...value, policy: { ...value.policy, publicAnimeCatalog: isPublic } }, time); };
  return { db, old, app, oldApp, groupB: b.id, security, headers, writeHeaders, read, write, add, role, metadata, policy };
}
it('preserves source catalog, detail, personal records and matches while the new group starts empty', async () => {
  const s = await setup();
  expect(() => registerAnime(s.app, s.db, s.security, () => time, provider)).toThrow('Legacy anime adapter requires schema 19');
  expect(() => animeMatches(s.db, 'alice')).toThrow('Legacy anime adapter requires schema 19');
  for (const userId of ['alice', 'bob', null]) for (const path of ['anime', 'anime/' + entryA, ...(userId ? ['me/anime', 'anime/matches'] : [])]) {
    const next = await s.read(path, groupA, userId), previous = await s.oldApp.inject({ url: '/api/v2/' + path, headers: userId ? s.headers(userId) : {} });
    expect(next.statusCode, next.body).toBe(200); expect(next.json()).toEqual(previous.json()); expect(next.headers['cache-control']).toBe('no-store');
  }
  expect((await s.read()).json()).toEqual({ entries: [] }); expect((await s.read('me/anime')).json()).toEqual({ shared: false, revision: 0, preferences: [], skills: [] });
  expect((await s.read('anime', s.groupB, null)).statusCode).toBe(404);
  expect((await s.read('anime/' + entryA)).json().code).toBe('ANIME_NOT_FOUND');
  expect((await s.read('anime/' + entryA, groupA, 'alice', { 'x-account-scope': 'stale' })).statusCode).toBe(409);
  expect((await s.read('anime?qq=10001')).statusCode).toBe(400);
});
it('makes source and song identities independent, imports metadata only, and recovers exact results without rewriting newer data', async () => {
  const s = await setup(), before = snapshot(s.db, groupA), key = randomUUID(), id = await s.add(s.groupB, 'alice', key);
  expect(id).not.toBe(entryA); expect((await s.read('anime/' + id)).json()).toMatchObject({ songs: [], related: [{ sourceId: 537409 }] });
  expect(await s.add(s.groupB, 'bob')).toBe(id); const first = (await s.read('anime/operation-results/' + key)).json().result;
  expect((await s.write('anime/' + id, { ...s.metadata, revision: 0 })).statusCode).toBe(200);
  expect((await s.write('anime', { command: 'import', sourceId: standard.sourceId, confirm: true }, s.groupB, 'alice', key)).json()).toEqual(first);
  expect((await s.read('anime/' + id)).json().entry.title).toBe('修正'); expect((await s.read('anime/operation-results/' + key, groupA)).json()).toEqual({ state: 'not_found' });
  expect((await s.write('anime', { command: 'import', sourceId: 1, confirm: true }, s.groupB, 'alice', key)).statusCode).toBe(409);
  expect(snapshot(s.db, groupA)).toEqual(before); expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('keeps shared viewing counts, matching names, profile links and singing skills in the current group', async () => {
  const s = await setup(), before = snapshot(s.db, groupA), id = await s.add();
  expect((await s.write('anime/' + id, { command: 'song', revision: 0, ...song })).statusCode).toBe(200);
  const songId = (await s.read('anime/' + id)).json().songs[0].id as string; expect(songId).not.toBe('s_source');
  for (const userId of ['alice', 'bob']) {
    expect((await s.write('me/anime', { command: 'watch', entryId: id, status: 'watching', liking: 2, progress: 3, revision: 0 }, s.groupB, userId)).statusCode).toBe(200);
    expect((await s.write('me/anime', { command: 'skill', songId, level: 'partial', revision: 0 }, s.groupB, userId)).statusCode).toBe(200);
    expect((await s.write('me/anime', { command: 'sharing', shared: true, revision: 0 }, s.groupB, userId)).statusCode).toBe(200);
  }
  updateGroupNickname(s.db, requireGroupMember(s.db, s.groupB, 'bob'), { nickname: 'B 群稱呼', revision: 1 }, time);
  s.db.prepare("UPDATE users SET nickname='全站私人稱呼' WHERE id='bob'").run();
  expect((await s.read('anime/matches')).json()).toMatchObject({ shared: true, matches: [{ name: 'B 群稱呼', musicProfileId: null, anime: [{ id }], songs: [{ id: songId }] }] });
  expect((await s.read()).json().entries[0].viewerCount).toBe(2); s.role('bob', 'member', 'left');
  expect((await s.read()).json().entries[0].viewerCount).toBe(1); expect((await s.read('anime/matches')).json().matches).toEqual([]);
  s.policy(); expect((await s.read('anime', s.groupB, null)).json().entries[0].viewerCount).toBeNull();
  expect(snapshot(s.db, groupA)).toEqual(before);
});
it('limits public anime authority to metadata and rejects activity grants, copied proofs and public music policy', async () => {
  const s = await setup(), id = await s.add();
  expect(() => groupAnimeCatalog(s.db, requirePublicMusicCatalogGroup(s.db, groupA))).toThrow();
  s.db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupA, 'listen', 'bob', time.toISOString());
  expect(() => groupAnimeCatalog(s.db, requireActivityGrantGroup(s.db, groupA, 'listen', 'bob'))).toThrow();
  s.policy(); const publicContext = requirePublicAnimeCatalogGroup(s.db, s.groupB);
  expect(groupAnimeCatalog(s.db, publicContext).entries[0]!.viewerCount).toBeNull(); expect(() => myGroupAnime(s.db, publicContext)).toThrow(); expect(() => groupAnimeMatches(s.db, publicContext)).toThrow();
  expect(() => groupAnimeCatalog(s.db, { ...publicContext })).toThrow(); expect((await s.read('anime/' + id, s.groupB, null)).json().canEdit).toBe(false);
  s.policy(s.groupB, false); expect(() => withGroupTransaction(s.db, publicContext, () => undefined)).toThrow();
});
it('does not use global admin roles, another group scope, wrong-group resources or lost editor roles', async () => {
  const s = await setup(), id = await s.add(), body = { ...s.metadata, revision: 0 }, key = randomUUID();
  expect((await s.write('anime/' + id, body, s.groupB, 'bob')).statusCode).toBe(403);
  for (const patch of [{ origin: 'https://evil.invalid' }, { 'x-csrf-token': 'bad' }, { 'x-account-scope': 'stale' }, { 'x-group-scope': s.writeHeaders(groupA)['x-group-scope'] }]) expect((await s.write('anime/' + id, body, s.groupB, 'alice', key, patch)).statusCode).toBeGreaterThanOrEqual(400);
  expect((await s.write('anime/' + entryA, body)).statusCode).toBe(404); expect((await s.write('me/anime', { command: 'watch', entryId: entryA, status: 'completed', liking: 2, progress: 12, revision: 0 })).statusCode).toBe(404);
  expect((await s.write('me/anime', { command: 'skill', songId: 's_source', level: 'yes', revision: 0 })).statusCode).toBe(404);
  s.role('bob', 'admin', 'active'); const result = await s.write('anime/' + id, body, s.groupB, 'bob', key); expect(result.statusCode, result.body).toBe(200);
  s.role('bob', 'member', 'active'); expect((await s.read('anime/operation-results/' + key, s.groupB, 'bob')).statusCode).toBe(403); expect((await s.write('anime/' + id, body, s.groupB, 'bob', key)).statusCode).toBe(403);
});
it('binds explicit theme selections to source, fields and attribution and preserves same-group music links', async () => {
  const s = await setup(), before = snapshot(s.db, groupA), id = await s.add();
  const preview = (await s.read('anime/' + id + '/theme-preview?sourceId=bgm_328609')).json(); expect(preview.available).toBe(true);
  expect((await s.write('anime/' + id, { command: 'themes', revision: 0, sourceId: 'bgm_328609', confirm: true, selectedKeys: [] })).json().code).toBe('ANIME_SELECTION_REQUIRED');
  expect((await s.write('anime/' + id, { command: 'themes', revision: 0, sourceId: 'bgm_328609', confirm: true, selectedKeys: ['0'.repeat(64)] })).json().code).toBe('ANIME_SELECTION_CHANGED');
  expect((await s.write('anime/' + id, { command: 'themes', revision: 0, sourceId: 'bgm_328609', confirm: true, selectedKeys: [preview.songs[0].selectionKey] })).statusCode).toBe(200);
  const songId = (await s.read('anime/' + id)).json().songs[0].id as string;
  expect((await s.write('anime/' + id, { command: 'link-music', revision: 1, songId, musicEntryId: 'sub-0' })).json().code).toBe('ANIME_MUSIC_NOT_FOUND');
  s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b_music','B 音樂','sub')").run(s.groupB);
  expect((await s.write('anime/' + id, { command: 'link-music', revision: 1, songId, musicEntryId: 'b_music' })).statusCode).toBe(200);
  expect((await s.write('anime/' + id, { command: 'remove-song', revision: 2, songId, role: 'OP', sequence: 1 })).statusCode).toBe(200);
  expect((await s.read('anime/' + id)).json().songs).toEqual([]); expect(snapshot(s.db, groupA)).toEqual(before); expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('commits result evidence with the business write and forbids cross-group replacement of its permanent root proof', async () => {
  const s = await setup(), before = snapshot(s.db, s.groupB), key = randomUUID();
  s.db.exec("CREATE TRIGGER fail_anime_result BEFORE INSERT ON group_anime_operations BEGIN SELECT RAISE(ABORT,'unit'); END");
  const failed = await s.write('anime', { command: 'import', sourceId: standard.sourceId, confirm: true }, s.groupB, 'alice', key); expect(failed.statusCode).toBe(500);
  expect(snapshot(s.db, s.groupB)).toEqual(before); expect(s.db.prepare('SELECT * FROM group_request_results WHERE request_key=?').get(key)).toBeUndefined();
  s.db.exec('DROP TRIGGER fail_anime_result'); const id = await s.add(s.groupB, 'alice', key);
  const row = s.db.prepare('SELECT * FROM group_anime_operations WHERE group_id=? AND request_key=?').get(s.groupB, key) as { root_table: string; root_id: string };
  expect(row).toMatchObject({ root_table: 'anime_entries', root_id: id });
  expect(() => s.db.prepare('UPDATE group_anime_operations SET root_id=? WHERE group_id=? AND request_key=?').run(entryA, s.groupB, key)).toThrow();
  expect(() => s.db.prepare('INSERT INTO group_anime_operations SELECT group_id,user_id,?,operation,command,root_table,?,response_id,response_revision,duplicate,source_complete FROM group_anime_operations WHERE request_key=?').run(randomUUID(), entryA, key)).toThrow();
});
it.each(['search', 'theme-search', 'preview', 'import', 'source', 'themes'] as const)('rejects revoked then regranted authority after a delayed %s result', async method => {
  const started = deferred<void>(), released = deferred<void>();
  const delay = async <T>(result: T) => { started.resolve(); await released.promise; return result; };
  const custom: AnimeProvider = { ...provider, search: async () => delay(await provider.search('x')), themeSearch: async () => delay(await provider.themeSearch('x')), subject: async sourceId => delay(await provider.subject(sourceId)), themes: async sourceId => delay(await provider.themes(sourceId)) };
  const s = await setup(custom), headers = { ...s.writeHeaders(s.groupB, 'bob'), 'idempotency-key': randomUUID() };
  s.db.prepare('INSERT INTO anime_entries SELECT ?,?,source_id,identity_key,title,original_title,aliases_json,air_date,format,episodes,summary,poster_url,?,revision,created_at FROM anime_entries WHERE group_id=? AND id=?').run(s.groupB, 'a_' + '2'.repeat(24), 'bob', groupA, entryA);
  const id = 'a_' + '2'.repeat(24), before = snapshot(s.db, s.groupB);
  const path = method === 'search' ? 'anime/search?term=x' : method === 'theme-search' ? 'anime/' + id + '/theme-search?term=x' : method === 'preview' ? 'anime/' + id + '/theme-preview?sourceId=bgm_328609' : method === 'import' ? 'anime' : 'anime/' + id;
  const body = method === 'import' ? { command: 'import', sourceId: standard.sourceId, confirm: true } : method === 'source' ? { command: 'source', revision: 0, sourceId: standard.sourceId, confirm: true } : { command: 'themes', revision: 0, sourceId: 'bgm_328609', selectedKeys: ['0'.repeat(64)], confirm: true };
  const pending = s.app.inject({ method: ['search', 'theme-search', 'preview'].includes(method) ? 'GET' : 'POST', url: '/api/v2/groups/' + s.groupB + '/' + path, headers, ...(['search', 'theme-search', 'preview'].includes(method) ? {} : { payload: body }) }).then(response => response);
  await started.promise; s.role('bob', 'member', 'left'); s.role('bob', 'member', 'active'); released.resolve();
  const response = await pending; expect(response.statusCode, response.body).toBe(409); expect(response.json().code).toBe('GROUP_AUTHORITY_CHANGED'); expect(snapshot(s.db, s.groupB)).toEqual(before);
});
it('rejects late same-group source edits but permits an unrelated group edit during a preview', async () => {
  for (const sameGroup of [true, false]) {
    const started = deferred<void>(), released = deferred<void>();
    const s = await setup({ ...provider, themes: async sourceId => { started.resolve(); await released.promise; return provider.themes(sourceId); } }), id = await s.add();
    const pending = s.read('anime/' + id + '/theme-preview?sourceId=bgm_328609').then(response => response); await started.promise;
    expect((await s.write('anime/' + (sameGroup ? id : entryA), { ...s.metadata, revision: 0 }, sameGroup ? s.groupB : groupA)).statusCode).toBe(200);
    released.resolve(); const result = await pending; expect(result.statusCode, result.body).toBe(sameGroup ? 409 : 200);
  }
});
it('updates metadata without fetching songs and retains manual names, existing marks and exact receipt replay', async () => {
  let subjects = 0, themes = 0;
  const s = await setup({ ...provider, subject: async id => { subjects++; return provider.subject(id); }, themes: async id => { themes++; return provider.themes(id); } });
  const key = randomUUID(), created = await s.write('anime', { command: 'manual', title: '手動名稱', originalTitle: '', aliases: [], airDate: '', format: '電影', episodes: null });
  expect(created.statusCode, created.body).toBe(200); const id = created.json().id as string;
  expect((await s.write('anime/' + id, { command: 'song', revision: 0, ...song })).statusCode).toBe(200);
  const before = (await s.read('anime/' + id)).json().songs;
  const body = { command: 'source', revision: 1, sourceId: standard.sourceId, confirm: true }, result = await s.write('anime/' + id, body, s.groupB, 'alice', key);
  expect(result.statusCode, result.body).toBe(200); expect((await s.read('anime/' + id)).json()).toMatchObject({ entry: { title: '手動名稱', format: '電影', sourceId: standard.sourceId, episodes: 12 }, songs: before });
  expect(subjects).toBe(1); expect(themes).toBe(0); expect((await s.write('anime/' + id, body, s.groupB, 'alice', key)).json()).toEqual(result.json()); expect(subjects).toBe(1);
  const watchKey = randomUUID(), watch = { command: 'watch', entryId: id, status: 'watching', liking: 3, progress: 2, revision: 0 };
  const saved = await s.write('me/anime', watch, s.groupB, 'alice', watchKey); expect(saved.statusCode).toBe(200);
  expect((await s.write('me/anime', { ...watch, status: 'completed', progress: 12, revision: 1 })).statusCode).toBe(200);
  expect((await s.write('me/anime', watch, s.groupB, 'alice', watchKey)).json()).toEqual(saved.json()); expect((await s.read('me/anime')).json().preferences[0].status).toBe('completed');
});
it.each(['membership', 'session'] as const)('does not return fallback metadata after a delayed failure and %s revocation', async kind => {
  const started = deferred<void>(), released = deferred<void>();
  const s = await setup({ ...provider, search: async () => { started.resolve(); await released.promise; throw Error('unavailable'); } });
  const pending = s.read('anime/search?term=x', s.groupB, 'bob').then(response => response); await started.promise;
  if (kind === 'membership') s.role('bob', 'member', 'left');
  else s.db.prepare('DELETE FROM browser_sessions WHERE token_hash=?').run(hash('fixture-bob'));
  released.resolve(); const result = await pending; expect(result.statusCode, result.body).toBeGreaterThanOrEqual(400); expect(result.json()).not.toHaveProperty('available');
});
