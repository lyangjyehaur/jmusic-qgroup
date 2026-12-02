import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { PersonalSongCommand, PersonalSongs, PlaylistSearchQuery, PlaylistParseInput } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withApiError } from './error-display';
import { hash, type Security } from './security';
import { createSongArtwork, createSongSearch } from './activity-playlist';
import { createPlaylistParser } from './playlist-parser';

const limit = 500;
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const matchKey = (song: { title: string; artist: string; version: string }) => JSON.stringify([song.title, song.artist, song.version].map(normalized));
type SongRow = { id: string; title: string; artist: string; version: string; source_id: string | null; duration_ms: number | null; level: 'yes' | 'partial' };
export function personalSongs(db: DB, userId: string): z.infer<typeof PersonalSongs> {
  const revision = (db.prepare('SELECT revision FROM personal_song_libraries WHERE user_id=?').get(userId) as { revision: number } | undefined)?.revision ?? 0;
  const rows = db.prepare('SELECT * FROM personal_songs WHERE user_id=? ORDER BY created_at,id').all(userId) as SongRow[];
  return { revision, limit, songs: rows.map(row => ({ id: row.id, title: row.title, artist: row.artist, version: row.version, sourceId: row.source_id, durationMs: row.duration_ms, level: row.level })) };
}

export function registerPersonalSongs(app: FastifyInstance, db: DB, security: Security, now: () => Date, search = createSongSearch(), artwork = createSongArtwork(), parse = createPlaylistParser()) {
  app.get('/api/v2/me/songs', async request => personalSongs(db, security.scopedMember(request).id));
  app.get('/api/v2/me/songs/search', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async request => {
    security.scopedMember(request);
    const input = PlaylistSearchQuery.parse(request.query);
    return search(input.term);
  });
  app.get('/api/v2/me/songs/artwork', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async request => {
    const user = security.scopedMember(request);
    const ids = [...new Set(personalSongs(db, user.id).songs.flatMap(song => song.sourceId ? [song.sourceId] : []))];
    const songs: Awaited<ReturnType<typeof artwork>>['songs'] = [];
    for (let start = 0; start < ids.length; start += 200) songs.push(...(await artwork(ids.slice(start, start + 200))).songs);
    return { songs };
  });
  app.post('/api/v2/me/songs/parse', { bodyLimit: 4096, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async request => {
    const user = security.memberWrite(request), input = PlaylistParseInput.parse(request.body);
    const preview = await parse(input.url);
    if (security.memberWrite(request).id !== user.id) throw withApiError(new DomainError('ACCOUNT_CHANGED', '帳號已變更', 409));
    return preview;
  });
  app.post('/api/v2/me/songs', { bodyLimit: 1048576, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async request => db.transaction(() => {
    // Verify the current account before replaying any previously committed receipt.
    const user = security.memberWrite(request);
    const input = PersonalSongCommand.parse(request.body);
    const key = z.string().uuid().parse(request.headers['idempotency-key']);
    const signature = hash('v2:POST:/api/v2/me/songs:' + JSON.stringify(input));
    const previous = db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id, key) as { signature: string; response_json: string } | undefined;
    if (previous) {
      if (previous.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
      return JSON.parse(previous.response_json);
    }
    const current = personalSongs(db, user.id);
    if (input.revision !== current.revision) throw withApiError(new DomainError('PERSONAL_SONGS_CHANGED', '個人歌單已有更新，請核對目前歌單後再保存', 409));
    const stamp = now().toISOString();
    let songId: string, duplicate = false, changed = true, added = 0, duplicates = 0;
    if (input.command === 'add' || input.command === 'import') {
      const list = input.command === 'add' ? [input.song] : input.songs;
      const existing = new Map(current.songs.map(song => [matchKey(song), song.id]));
      songId = '';
      for (const song of list) {
        const match = matchKey(song), found = existing.get(match);
        if (found) { songId = found; duplicates++; continue; }
        if (existing.size >= limit) throw withApiError(new DomainError('PERSONAL_SONGS_LIMIT', '個人歌單最多 500 首，請先移除不需要的歌曲', 409));
        songId = randomUUID(); added++;
        db.prepare('INSERT OR IGNORE INTO personal_song_libraries(user_id) VALUES(?)').run(user.id);
        db.prepare('INSERT INTO personal_songs VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(songId, user.id, song.title, song.artist, song.version, song.sourceId, song.durationMs, match, input.level, stamp, stamp);
        existing.set(match, songId);
      }
      duplicate = duplicates > 0; changed = added > 0;
    } else {
      songId = input.songId;
      const target = current.songs.find(song => song.id === songId);
      if (!target) throw withApiError(new DomainError('PERSONAL_SONG_NOT_FOUND', '這首歌已不在你的歌單中，請重新核對', 404));
      if (input.command === 'remove') db.prepare('DELETE FROM personal_songs WHERE user_id=? AND id=?').run(user.id, songId);
      else if (input.command === 'level') {
        changed = target.level !== input.level;
        if (changed) db.prepare('UPDATE personal_songs SET level=?,updated_at=? WHERE user_id=? AND id=?').run(input.level, stamp, user.id, songId);
      } else {
        const existing = db.prepare('SELECT id FROM personal_songs WHERE user_id=? AND match_key=? AND id!=?').get(user.id, matchKey(input.song), songId);
        if (existing) throw withApiError(new DomainError('PERSONAL_SONG_DUPLICATE', '歌單中已有相同歌名、歌手及版本，請核對後修改', 409));
        db.prepare('UPDATE personal_songs SET title=?,artist=?,version=?,source_id=?,duration_ms=?,match_key=?,level=?,updated_at=? WHERE user_id=? AND id=?')
          .run(input.song.title, input.song.artist, input.song.version, input.song.sourceId, input.song.durationMs, matchKey(input.song), input.level, stamp, user.id, songId);
      }
    }
    if (changed) db.prepare('UPDATE personal_song_libraries SET revision=revision+1 WHERE user_id=?').run(user.id);
    const result = { revision: current.revision + Number(changed), songId, duplicate, ...(input.command === 'import' ? { added, duplicates } : {}) };
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id, key, signature, JSON.stringify(result), 200, stamp);
    return result;
  }).immediate());
}
