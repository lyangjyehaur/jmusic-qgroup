import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { createApp, hash } from './app';
import { fixture } from '../testsupport/fixture';
import { createPlaylistParser, type PlaylistParser } from './playlist-parser';
import { PlaylistParsePreview, PublicPlaylistURL } from '@qgroup/contracts';

const origin = 'https://rebuild.example', url = 'https://music.163.com/playlist?id=3778678';
const preview = PlaylistParsePreview.parse({ platform: 'netease', name: '公開歌單', total: 2, returned: 2, complete: true, skipped: 0, warnings: [], songs: [{ title: '一', artist: '歌手' }, { title: '二', artist: '歌手' }] });
const close: (() => Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of close.splice(0).reverse()) await cleanup(); });
async function setup(parser: PlaylistParser = async () => preview) {
  const db = openDatabase(':memory:'); fixture(db);
  db.exec("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('bob-self','karaoke','bob','bob','本人','self','confirmed','before','before');INSERT INTO activity_playlists VALUES('karaoke',1,0,1)");
  const app = createApp({ db, origin, playlistParser: parser, now: () => new Date('2026-12-02T08:00:00Z'), pairedBackupScheduling: false });
  close.push(async () => { await app.close(); db.close(); });
  async function headers(user: string) { const cookie = 'kanban_session=fixture-' + user; const session = (await app.inject({ url: '/api/v2/session', headers: { cookie } })).json(); return { cookie, origin, 'x-account-scope': session.scope, 'x-csrf-token': session.csrf }; }
  const alice = await headers('alice'), bob = await headers('bob');
  const personal = '/api/v2/me/songs', activity = '/api/v2/activities/karaoke/playlist';
  const read = (path = personal, headers = alice) => app.inject({ url: path, headers });
  const post = (payload: object, path = personal, headers = alice, key = randomUUID()) => app.inject({ method: 'POST', url: path, headers: { ...headers, 'idempotency-key': key }, payload });
  return { db, app, alice, bob, personal, activity, read, post };
}
describe('playlist parsing and atomic import', () => {
  it('only previews metadata and rejects wrong scope, origin, CSRF and private URL before contacting the service', async () => {
    const parse = vi.fn(async () => preview), s = await setup(parse);
    for (const path of [s.personal, s.activity]) {
      for (const headers of [{ ...s.alice, cookie: '' }, { ...s.alice, 'x-account-scope': 'stale' }, { ...s.alice, origin: 'https://other.example' }, { ...s.alice, 'x-csrf-token': '' }]) expect((await s.post({ url }, path + '/parse', headers)).statusCode).toBeGreaterThanOrEqual(400);
      expect((await s.post({ url: 'http://127.0.0.1/private' }, path + '/parse')).statusCode).toBe(400);
    }
    expect(parse).not.toHaveBeenCalled();
    const permitted = await setup(parse);
    const before = ['personal_songs', 'activity_songs', 'activity_song_replies', 'bot_outbox', 'request_results'].map(t => s.db.prepare('SELECT * FROM ' + t).all());
    expect((await permitted.post({ url }, permitted.personal + '/parse')).json()).toEqual(preview);
    expect((await permitted.post({ url }, permitted.activity + '/parse', permitted.bob)).json()).toEqual(preview);
    expect(before).toEqual(['personal_songs', 'activity_songs', 'activity_song_replies', 'bot_outbox', 'request_results'].map(t => s.db.prepare('SELECT * FROM ' + t).all()));
  });
  it('rechecks identity and activity locks after the asynchronous parser finishes', async () => {
    let s: Awaited<ReturnType<typeof setup>>;
    s = await setup(async () => { s.db.prepare("UPDATE browser_sessions SET user_id='bob' WHERE token_hash=?").run(hash('fixture-alice')); return preview; });
    expect((await s.post({ url }, s.personal + '/parse')).statusCode).toBe(409);
    const locked = await setup(async () => { locked.db.exec("UPDATE activity_playlists SET locked=1 WHERE event_id='karaoke'"); return preview; });
    expect((await locked.post({ url }, locked.activity + '/parse')).statusCode).toBe(409);
  });
  it('rejects unregistered members, private activities, disabled, locked and ended activity imports', async () => {
    const parse = vi.fn(async () => preview), s = await setup(parse), input = { command: 'import', revision: 1, songs: preview.songs };
    s.db.exec("UPDATE attendees SET status='withdrawn' WHERE id='bob-self'");
    expect((await s.post({ url }, s.activity + '/parse', s.bob)).statusCode).toBe(403);
    expect((await s.post(input, s.activity, s.bob)).statusCode).toBe(403);
    expect((await s.post({ url }, '/api/v2/activities/invite/playlist/parse', s.bob)).statusCode).toBe(404);
    for (const sql of ["UPDATE activity_playlists SET enabled=0", "UPDATE activity_playlists SET enabled=1,locked=1", "UPDATE activity_playlists SET locked=0;UPDATE events SET lifecycle='ended' WHERE id='karaoke'"]) {
      s.db.exec(sql); expect((await s.post({ url }, s.activity + '/parse')).statusCode).toBe(409); expect((await s.post(input, s.activity)).statusCode).toBe(409);
    }
    expect(parse).not.toHaveBeenCalled();
  });
  it('imports personal songs once, keeps original ability and rejects changed UUID payloads and stale revisions', async () => {
    const s = await setup(), key = randomUUID(), input = { command: 'import', revision: 0, songs: [...preview.songs, { title: ' 一 ', artist: '歌手' }], level: 'partial' };
    const first = await s.post(input, s.personal, s.alice, key);
    expect(first.statusCode, first.body).toBe(200); expect(first.json()).toMatchObject({ added: 2, duplicates: 1, revision: 1 });
    expect((await s.post(input, s.personal, s.alice, key)).json()).toEqual(first.json());
    expect((await s.post({ ...input, level: 'yes' }, s.personal, s.alice, key)).statusCode).toBe(409);
    expect((await s.post({ ...input, revision: 0 })).statusCode).toBe(409);
    const duplicates = await s.post({ ...input, revision: 1, level: 'yes' });
    expect(duplicates.json()).toMatchObject({ added: 0, duplicates: 3, revision: 1 });
    expect((await s.read()).json().songs.map((song: { level: string }) => song.level)).toEqual(['partial', 'partial']);
    expect((await s.read(s.personal, s.bob)).json().songs).toEqual([]);
  });
  it('imports activity candidates without changing replies, schedules, registrations or bot work', async () => {
    const s = await setup(), tables = ['events', 'attendees', 'bot_outbox', 'music_selections', 'bot_settings'];
    const before = tables.map(t => s.db.prepare('SELECT * FROM ' + t).all());
    const proposal = await s.post({ command: 'import', revision: 1, songs: preview.songs }, s.activity, s.bob);
    expect(proposal.json()).toMatchObject({ added: 2, duplicates: 0, revision: 2 });
    const proposed = (await s.read(s.activity)).json(); expect(proposed.songs.map((song: { status: string }) => song.status)).toEqual(['proposed', 'proposed']);
    const selected = await s.post({ command: 'import', revision: 2, songs: [...preview.songs, { title: '第三首' }] }, s.activity);
    expect(selected.json()).toMatchObject({ added: 1, duplicates: 2, revision: 3 });
    const current = (await s.read(s.activity)).json(); expect(current.songs[0]).toMatchObject({ title: '第三首', status: 'selected' });
    expect(current.songs.filter((song: { status: string }) => song.status === 'proposed')).toHaveLength(2);
    expect(s.db.prepare('SELECT * FROM activity_song_replies').all()).toEqual([]);
    expect(tables.map(t => s.db.prepare('SELECT * FROM ' + t).all())).toEqual(before);
  });
  it('rolls back complete batches on limits and receipt failures for both destinations', async () => {
    for (const destination of ['personal', 'activity'] as const) {
      const s = await setup(), path = s[destination], revision = destination === 'personal' ? 0 : 1, extra = destination === 'personal' ? { level: 'yes' } : {};
      const songs = Array.from({ length: destination === 'personal' ? 499 : 199 }, (_, n) => ({ title: '填滿' + n }));
      const filled = await s.post({ command: 'import', revision, songs, ...extra }, path); expect(filled.statusCode, filled.body).toBe(200);
      const before = (await s.read(path)).json(), receipts = s.db.prepare('SELECT count(*) n FROM request_results').get();
      const over = await s.post({ command: 'import', revision: before.revision, songs: preview.songs, ...extra }, path);
      expect(over.statusCode).toBe(destination === 'personal' ? 409 : 400); expect((await s.read(path)).json()).toEqual(before); expect(s.db.prepare('SELECT count(*) n FROM request_results').get()).toEqual(receipts);
      s.db.exec("CREATE TRIGGER reject_import_receipt BEFORE INSERT ON request_results BEGIN SELECT RAISE(ABORT,'receipt failed'); END");
      expect((await s.post({ command: 'import', revision: before.revision, songs: [preview.songs[0]], ...extra }, path)).statusCode).toBe(500);
      expect((await s.read(path)).json()).toEqual(before);
    }
  });
});
const environment = { REBUILD_PLAYLIST_PARSER_ORIGIN: 'http://192.168.1.10:8796', REBUILD_PLAYLIST_PARSER_TOKEN: 'x'.repeat(64) };
const raw = { platform: 'netease', name: '公開', total: 2, returned: 2, complete: true, warnings: [], tracks: [{ id: '42', name: '歌曲一', artists: ['歌手一', '歌手二'], durationMs: 123000 }, { id: '43', name: '歌曲二', artists: [], durationMs: null }] };
describe('bounded private parser client', () => {
  it.each([
    ['upstream_rate_limited', 'PLAYLIST_PARSE_LIMITED'], ['upstream_blocked', 'PLAYLIST_PARSE_BLOCKED'],
    ['upstream_changed', 'PLAYLIST_PARSE_CHANGED'], ['relay_protocol', 'PLAYLIST_PARSE_CHANGED'],
    ['relay_auth', 'PLAYLIST_PARSE_CONFIGURATION'], ['relay_upstream', 'PLAYLIST_PARSE_RELAY'],
    ['relay_unavailable', 'PLAYLIST_PARSE_RELAY'], ['relay_timeout', 'PLAYLIST_PARSE_RELAY'],
    ['upstream_timeout', 'PLAYLIST_PARSE_TIMEOUT'], ['upstream_too_large', 'PLAYLIST_PARSE_TOO_LARGE'],
  ])('correlates %s with safe actionable errors on both import endpoints', async (serviceCode, code) => {
    const records: Record<string, string | number>[] = [], sent: string[] = [];
    const parser = createPlaylistParser(environment, async (_url, init) => {
      sent.push(new Headers(init?.headers).get('X-Playlist-Diagnostic-Id')!);
      return new Response(JSON.stringify({ error: { code: serviceCode, message: 'PRIVATE-TOKEN https://private.test' } }), { status: 502 });
    }, record => records.push(record));
    const s = await setup(parser), tables = ['personal_songs', 'activity_songs', 'activity_song_replies', 'bot_outbox', 'request_results'];
    const before = tables.map(t => s.db.prepare('SELECT * FROM ' + t).all());
    for (const path of [s.personal, s.activity]) {
      const response = await s.post({ url }, path + '/parse');
      expect(response.statusCode).toBeGreaterThanOrEqual(500); expect(response.json()).toMatchObject({ code });
      expect(response.headers['x-playlist-diagnostic-id']).toBe(sent.at(-1));
      expect(response.body).not.toMatch(/PRIVATE-TOKEN|private\.test/);
    }
    expect(tables.map(t => s.db.prepare('SELECT * FROM ' + t).all())).toEqual(before);
    expect(records.map(r => r.requestId)).toEqual(sent); expect(records.every(r => r.outcome === code && r.serviceCode === serviceCode)).toBe(true);
    expect(JSON.stringify(records)).not.toContain(environment.REBUILD_PLAYLIST_PARSER_TOKEN); expect(JSON.stringify(records)).not.toContain(url);
  });
  it('masks unknown and oversized error bodies and recovers from network failure without automatic replay', async () => {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockRejectedValueOnce(new TypeError('fetch failed PRIVATE-TOKEN'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'PRIVATE-TOKEN', message: 'secret' } }), { status: 502 }))
      .mockResolvedValueOnce(new Response('x'.repeat(9000), { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(raw)));
    const parser = createPlaylistParser(environment, fetcher, () => {});
    await expect(parser(url)).rejects.toMatchObject({ code: 'PLAYLIST_PARSE_CONNECTION' }); expect(fetcher).toHaveBeenCalledTimes(1);
    for (let n = 0; n < 2; n++) await expect(parser(url)).rejects.toMatchObject({ code: 'PLAYLIST_PARSE_FAILED' });
    expect((await parser(url)).complete).toBe(true); expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('uses only a configured origin, never iTunes IDs, and marks incomplete or invalid track metadata accurately', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(raw)));
    const result = await createPlaylistParser(environment, fetcher)(url);
    expect(fetcher.mock.calls[0]).toEqual([environment.REBUILD_PLAYLIST_PARSER_ORIGIN + '/v1/parse', expect.objectContaining({ redirect: 'error', body: JSON.stringify({ url, limit: 500 }), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + environment.REBUILD_PLAYLIST_PARSER_TOKEN, 'X-Playlist-Diagnostic-Id': expect.stringMatching(/^[a-f0-9-]{36}$/) } })]);
    expect(result.songs[0]).toMatchObject({ title: '歌曲一', artist: '歌手一 / 歌手二', sourceId: null, version: '', durationMs: 123000 }); expect(result.complete).toBe(true);
    const partial = await createPlaylistParser(environment, async () => new Response(JSON.stringify({ ...raw, total: 5, tracks: [raw.tracks[0], { ...raw.tracks[1], name: '' }] })))(url);
    expect(partial).toMatchObject({ complete: false, skipped: 1, returned: 2 }); expect(partial.songs).toHaveLength(1);
  });
  it('rejects unsafe URLs, incomplete configuration, oversized and inconsistent responses; service errors hide internal data', async () => {
    for (const value of ['https://open.spotify.com.evil.test/playlist/id', 'https://music.163.com:444/playlist?id=1', 'https://user:pass@music.163.com/playlist?id=1', 'http://music.163.com/playlist?id=1', 'https://127.0.0.1/']) expect(PublicPlaylistURL.safeParse(value).success).toBe(false);
    expect(() => createPlaylistParser({ ...environment, REBUILD_PLAYLIST_PARSER_ORIGIN: 'http://public.example' })).toThrow();
    expect(() => createPlaylistParser({ REBUILD_PLAYLIST_PARSER_TOKEN: 'x'.repeat(64) })).toThrow();
    for (const data of ['x'.repeat(4 * 1024 * 1024 + 1), JSON.stringify({ ...raw, returned: 3 }), '{}']) await expect(createPlaylistParser(environment, async () => new Response(data))(url)).rejects.toMatchObject({ code: 'PLAYLIST_PARSE_FAILED' });
    for (const [status, code] of [[422, 'PLAYLIST_PARSE_LINK'], [404, 'PLAYLIST_PARSE_NOT_FOUND'], [429, 'PLAYLIST_PARSE_BUSY'], [504, 'PLAYLIST_PARSE_TIMEOUT'], [401, 'PLAYLIST_PARSE_CONFIGURATION'], [502, 'PLAYLIST_PARSE_FAILED']] as const) await expect(createPlaylistParser(environment, async () => new Response('private details', { status }))(url)).rejects.toMatchObject({ code });
  });
  it('bounds concurrent requests and releases capacity after failure', async () => {
    let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
    const parse = createPlaylistParser(environment, async () => { await gate; return new Response('{}'); });
    const requests = [parse(url), parse(url), parse(url)]; await expect(parse(url)).rejects.toMatchObject({ code: 'PLAYLIST_PARSE_BUSY' }); release(); await Promise.allSettled(requests);
    await expect(parse(url)).rejects.toMatchObject({ code: 'PLAYLIST_PARSE_FAILED' });
  });
});
