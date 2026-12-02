import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { createApp, hash } from './app';
import { fixture } from '../testsupport/fixture';

const origin = 'https://rebuild.example', cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); vi.unstubAllGlobals(); });
async function setup() {
  const db = openDatabase(':memory:'); fixture(db);
  const app = createApp({ db, origin, now: () => new Date('2026-12-02T08:00:00Z'), pairedBackupScheduling: false });
  cleanups.push(async () => { await app.close(); db.close(); });
  async function headers(user: string) {
    const cookie = 'kanban_session=fixture-' + user;
    const session = (await app.inject({ url: '/api/v2/session', headers: { cookie } })).json();
    return { cookie, origin, 'x-account-scope': session.scope, 'x-csrf-token': session.csrf };
  }
  const alice = await headers('alice'), bob = await headers('bob');
  const read = (h = alice) => app.inject({ url: '/api/v2/me/songs', headers: h });
  const write = (input: object, h = alice, key: string = randomUUID()) => app.inject({ method: 'POST', url: '/api/v2/me/songs', headers: { ...h, 'idempotency-key': key }, payload: input });
  const add = async (title = '夜に駆ける', h = alice) => {
    const revision = (await read(h)).json().revision;
    const result = await write({ command: 'add', revision, song: { title, artist: 'YOASOBI' }, level: 'yes' }, h);
    expect(result.statusCode, result.body).toBe(200); return result.json();
  };
  return { db, app, alice, bob, read, write, add };
}
describe('private personal repertoires', () => {
  it('adds, revises, changes ability and removes only the current account songs without changing any shared business or bot data', async () => {
    const s = await setup(), tables = ['events', 'attendees', 'activity_playlists', 'activity_songs', 'activity_song_replies', 'anime_songs', 'anime_song_skills', 'music_selections', 'bot_settings', 'bot_outbox'];
    const before = tables.map(table => s.db.prepare('SELECT * FROM ' + table).all());
    expect((await s.read()).json()).toEqual({ revision: 0, limit: 500, songs: [] });
    const first = await s.add();
    expect((await s.read(s.bob)).json().songs).toEqual([]);
    expect((await s.write({ command: 'level', revision: 0, songId: first.songId, level: 'partial' }, s.bob)).statusCode).toBe(404);
    const edit = await s.write({ command: 'edit', revision: first.revision, songId: first.songId, song: { title: '夜に駆ける', artist: 'YOASOBI', version: 'TV size' }, level: 'partial' });
    expect(edit.statusCode).toBe(200);
    expect((await s.read()).json().songs[0]).toMatchObject({ id: first.songId, version: 'TV size', level: 'partial' });
    const mark = await s.write({ command: 'level', revision: edit.json().revision, songId: first.songId, level: 'yes' });
    expect(mark.statusCode).toBe(200);
    const noop = await s.write({ command: 'level', revision: mark.json().revision, songId: first.songId, level: 'yes' });
    expect(noop.json().revision).toBe(mark.json().revision);
    expect((await s.write({ command: 'remove', revision: mark.json().revision, songId: first.songId })).statusCode).toBe(200);
    expect((await s.read()).json().songs).toEqual([]);
    expect(tables.map(table => s.db.prepare('SELECT * FROM ' + table).all())).toEqual(before);
    expect(s.db.pragma('foreign_key_check')).toEqual([]);
  });
  it('normalizes duplicate metadata without silently replacing ability and permits distinct versions', async () => {
    const s = await setup(); const first = await s.add('ＡＢＣ');
    const duplicate = await s.write({ command: 'add', revision: first.revision, song: { title: ' abc ', artist: 'yoasobi' }, level: 'partial' });
    expect(duplicate.json()).toEqual({ ...first, duplicate: true });
    expect((await s.read()).json().songs[0].level).toBe('yes');
    const other = await s.write({ command: 'add', revision: first.revision, song: { title: 'ABC', artist: 'YOASOBI', version: 'live' }, level: 'partial' });
    expect(other.statusCode).toBe(200);
    expect((await s.write({ command: 'edit', revision: other.json().revision, songId: other.json().songId, song: { title: 'ABC', artist: 'YOASOBI' }, level: 'yes' })).json().code).toBe('PERSONAL_SONG_DUPLICATE');
    expect((await s.read()).json().songs).toHaveLength(2);
  });
  it('replays exact keys after removal, rejects changed payloads and concurrent revisions, and rolls back when receipt storage fails', async () => {
    const s = await setup(), key = randomUUID(), input = { command: 'add', revision: 0, song: { title: '原歌曲' }, level: 'yes' };
    const one = await s.write(input, s.alice, key);
    expect((await s.write(input, s.alice, key)).json()).toEqual(one.json());
    expect((await s.write({ ...input, level: 'partial' }, s.alice, key)).json().code).toBe('REQUEST_CONFLICT');
    const competing = await Promise.all(['partial', 'yes'].map(level => s.write({ command: 'edit', revision: 1, songId: one.json().songId, song: { title: '修改' + level }, level })));
    expect(competing.map(result => result.statusCode).sort()).toEqual([200, 409]);
    await s.write({ command: 'remove', revision: 2, songId: one.json().songId });
    expect((await s.write(input, s.alice, key)).json()).toEqual(one.json());
    expect((await s.read()).json().songs).toEqual([]);
    const before = (await s.read()).json();
    s.db.exec("CREATE TRIGGER reject_personal_receipt BEFORE INSERT ON request_results BEGIN SELECT RAISE(ABORT,'synthetic receipt failure'); END");
    expect((await s.write({ ...input, revision: before.revision })).statusCode).toBe(500);
    expect((await s.read()).json()).toEqual(before);
  });
  it('rejects anonymous access, stale accounts, CSRF, cross-site requests, invalid content and revoked receipt replay', async () => {
    const s = await setup(), input = { command: 'add', revision: 0, song: { title: '有效歌曲' }, level: 'yes' }, key = randomUUID();
    expect((await s.app.inject({ url: '/api/v2/me/songs' })).statusCode).toBe(401);
    for (const extra of [{ cookie: '' }, { origin: 'https://evil.example' }, { 'x-csrf-token': '' }, { 'x-account-scope': 'stale' }] as Record<string, string>[]) expect((await s.write(input, { ...s.alice, ...extra })).statusCode).toBeGreaterThanOrEqual(400);
    for (const patch of [{ userId: 'bob' }, { level: 'no' }, { revision: -1 }, { song: { title: '' } }, { song: { title: '控制\n字元' } }, { song: { title: '有效', sourceId: 'https://evil.example' } }]) expect((await s.write({ ...input, ...patch })).statusCode).toBe(400);
    expect((await s.write(input, s.alice, 'invalid')).statusCode).toBe(400);
    expect((await s.write(input, s.alice, key)).statusCode).toBe(200);
    s.db.prepare("UPDATE browser_sessions SET user_id='bob' WHERE token_hash=?").run(hash('fixture-alice'));
    expect((await s.write(input, s.alice, key)).statusCode).toBe(409);
    s.db.prepare("UPDATE browser_sessions SET user_id='alice' WHERE token_hash=?").run(hash('fixture-alice'));
    s.db.exec("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('closed','alice','completed','now','now')");
    expect(s.db.prepare('SELECT * FROM personal_songs').all()).toEqual([]);
    expect((await s.write(input, s.alice, key)).statusCode).toBe(401);
  });
  it('enforces the limit atomically while still allowing duplicate checks, updates and removals', async () => {
    const s = await setup(); await s.add();
    const insert = s.db.prepare('INSERT INTO personal_songs VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    for (let i = 1; i < 500; i++) insert.run(randomUUID(), 'alice', '歌曲' + i, '', '', null, null, JSON.stringify(['歌曲' + i, '', '']), 'yes', 'before', 'before');
    expect((await s.write({ command: 'add', revision: 1, song: { title: '超出上限' }, level: 'yes' })).json().code).toBe('PERSONAL_SONGS_LIMIT');
    expect((await s.read()).json().songs).toHaveLength(500);
    expect((await s.write({ command: 'add', revision: 1, song: { title: '夜に駆ける', artist: 'YOASOBI' }, level: 'partial' })).json().duplicate).toBe(true);
  });
  it('keeps repertoires when only music preferences are erased and removes them on actual account closure', async () => {
    const s = await setup(); await s.add('本人歌曲', s.bob); await s.add('另一人歌曲');
    const profile = await s.app.inject({ method: 'PUT', url: '/api/v2/me/music', headers: { ...s.bob, 'idempotency-key': randomUUID() }, payload: { profileId: null, musicEpoch: 0, revision: 0, selections: [{ entryId: 'main-0', level: 3 }] } });
    expect(profile.statusCode).toBe(200);
    const erase = (target: string) => s.app.inject({ method: 'POST', url: '/api/v2/me/privacy/erase', headers: s.bob, payload: { requestId: randomUUID(), secret: 'ab'.repeat(32), target, confirm: true, profileId: target === 'music' ? profile.json().id : null, profileRevision: target === 'music' ? profile.json().revision : 0 } });
    expect((await erase('music')).statusCode).toBe(200);
    expect((await s.read(s.bob)).json().songs).toHaveLength(1);
    expect((await erase('account')).statusCode).toBe(200);
    expect(s.db.prepare("SELECT * FROM personal_song_libraries WHERE user_id='bob'").all()).toEqual([]);
    expect(s.db.prepare("SELECT * FROM personal_songs WHERE user_id='bob'").all()).toEqual([]);
    expect((await s.read()).json().songs).toHaveLength(1);
  });
  it('searches without requiring an event and fetches artwork only for the current account stored IDs', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: URL) => { calls.push(url.href); return new Response(JSON.stringify({ results: [] })); });
    const s = await setup();
    const search = (h = s.alice) => s.app.inject({ url: '/api/v2/me/songs/search?term=YOASOBI', headers: h });
    expect((await search({ ...s.alice, 'x-account-scope': 'stale' })).statusCode).toBe(409); expect(calls).toEqual([]);
    expect((await search()).json()).toMatchObject({ available: true, songs: [] }); expect(calls[0]).toContain('https://itunes.apple.com/search?');
    await s.write({ command: 'add', revision: 0, song: { title: '本人', sourceId: '42' }, level: 'yes' });
    await s.write({ command: 'add', revision: 0, song: { title: '他人', sourceId: '43' }, level: 'yes' }, s.bob);
    const art = await s.app.inject({ url: '/api/v2/me/songs/artwork', headers: s.alice });
    expect(art.json()).toEqual({ songs: [{ sourceId: '42', artworkUrl: null }] });
    expect(calls[1]).toContain('id=42'); expect(calls[1]).not.toContain('43');
  });
});
