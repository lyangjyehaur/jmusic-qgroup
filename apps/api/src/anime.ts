import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { AnimeCatalog, AnimeCreate, AnimeDetail, AnimeEdit, AnimeEntry, AnimeMatches, AnimeMetadata, AnimeResult, AnimeSearch, AnimeSearchQuery, AnimeSongInput, AnimeThemePreview, AnimeThemeQuery, AnimeThemeSearch, MyAnime, SaveMyAnime } from '@qgroup/contracts';
import { AnimePath } from '@qgroup/contracts/http-paths';
import { hash, type Security } from './security';
import { withApiError } from './error-display';
import { createAnimeProvider, type AnimeProvider } from './anime-provider';
import { administratorRevision } from './admin-security';

type EntryRow = { id: string; source_id: number | null; identity_key: string; title: string; original_title: string; aliases_json: string; air_date: string; format: string; episodes: number | null; summary: string; poster_url: string | null; creator_id: string | null; revision: number; created_at: string };
const id = (prefix: string) => prefix + randomBytes(12).toString('hex');
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const identity = (...parts: unknown[]) => hash(JSON.stringify(parts.map(value => typeof value === 'string' ? normalized(value) : value)));
function row(db: DB, entryId: string) {
  const value = db.prepare('SELECT * FROM anime_entries WHERE id=?').get(entryId) as EntryRow | undefined;
  if (!value) throw withApiError(new DomainError('ANIME_NOT_FOUND', '這個番劇詞條不存在，請回到番劇庫重新選擇。', 404));
  return value;
}
function entry(value: EntryRow): z.infer<typeof AnimeEntry> {
  return { id: value.id, sourceId: value.source_id, title: value.title, originalTitle: value.original_title, aliases: JSON.parse(value.aliases_json) as string[], airDate: value.air_date, format: value.format, episodes: value.episodes, summary: value.summary, posterUrl: value.poster_url, revision: value.revision, createdAt: value.created_at };
}
function myAnime(db: DB, userId: string) {
  const sharing = db.prepare('SELECT shared,revision FROM anime_sharing WHERE user_id=?').get(userId) as { shared: number; revision: number } | undefined;
  const preferences = db.prepare('SELECT entry_id AS entryId,status,liking,progress,revision FROM anime_preferences WHERE user_id=?').all(userId);
  const skills = db.prepare('SELECT song_id AS songId,level,revision FROM anime_song_skills WHERE user_id=?').all(userId);
  return MyAnime.parse({ shared: !!sharing?.shared, revision: sharing?.revision ?? 0, preferences, skills });
}
function canEdit(db: DB, value: EntryRow, userId?: string) {
  return !!userId && (value.creator_id === userId || administratorRevision(db, userId) !== undefined);
}
function detail(db: DB, entryId: string, userId?: string) {
  const value = row(db, entryId);
  const songs = db.prepare(`SELECT s.id,s.title,s.artist,s.version,s.music_entry_id AS musicEntryId,t.role,t.sequence,t.note,t.source_url AS sourceUrl FROM anime_themes t JOIN anime_songs s ON s.id=t.song_id WHERE t.entry_id=? ORDER BY CASE t.role WHEN 'OP' THEN 0 WHEN 'ED' THEN 1 WHEN 'insert' THEN 2 WHEN 'character' THEN 3 WHEN 'image' THEN 4 WHEN 'soundtrack' THEN 5 ELSE 6 END,t.sequence,s.title`).all(entryId);
  const related = db.prepare('SELECT source_id AS sourceId,title,relation FROM anime_related WHERE entry_id=? ORDER BY source_id').all(entryId);
  return AnimeDetail.parse({ entry: entry(value), canEdit: canEdit(db, value, userId), songs, related });
}
function assertRevision(actual: number, expected: number) {
  if (actual !== expected) throw withApiError(new DomainError('ANIME_CHANGED', '資料已在其他頁面更新，請重新讀取後再修改。', 409));
}
function assertEditor(db: DB, entryId: string, userId: string) {
  const value = row(db, entryId);
  if (!canEdit(db, value, userId)) throw withApiError(new DomainError('ANIME_EDIT_FORBIDDEN', '只有管理員或建立者可以修正這個番劇詞條與關聯歌曲。', 403));
  return value;
}
function receipt(db: DB, request: FastifyRequest, userId: string, signature: string) {
  const key = z.string().uuid().parse(request.headers['idempotency-key']);
  const old = db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(userId, key) as { signature: string; response_json: string } | undefined;
  if (old && old.signature !== signature) throw withApiError(new DomainError('ANIME_REQUEST_CHANGED', '這次操作與原請求不同，請重新讀取後再操作。', 409));
  return { old: old ? AnimeResult.parse(JSON.parse(old.response_json)) : undefined,
    save(result: z.input<typeof AnimeResult>) { db.prepare('INSERT INTO request_results(user_id,request_key,signature,response_json,response_status,created_at) VALUES(?,?,?,?,?,?)').run(userId, key, signature, JSON.stringify(result), 200, new Date().toISOString()); return AnimeResult.parse(result); } };
}
function addSong(db: DB, entryId: string, song: z.infer<typeof import('@qgroup/contracts').AnimeSongInput>, sourceUrl = '') {
  const key = identity(song.title, song.artist, song.version);
  let existing = db.prepare('SELECT id FROM anime_songs WHERE identity_key=?').get(key) as { id: string } | undefined;
  if (!existing) { existing = { id: id('s_') }; db.prepare('INSERT INTO anime_songs(id,identity_key,title,artist,version) VALUES(?,?,?,?,?)').run(existing.id, key, song.title, song.artist, song.version); }
  if (sourceUrl && db.prepare('SELECT 1 FROM anime_themes WHERE entry_id=? AND song_id=? AND role=?').get(entryId, existing.id, song.role)) return existing.id;
  db.prepare('INSERT OR IGNORE INTO anime_themes(entry_id,song_id,role,sequence,note,source_url) VALUES(?,?,?,?,?,?)').run(entryId, existing.id, song.role, song.sequence, song.note, sourceUrl);
  return existing.id;
}
type ThemeData = Awaited<ReturnType<AnimeProvider['themes']>>;
function checkThemeSource(value: EntryRow, sourceId: number | string) {
  if (value.source_id !== null && sourceId !== 'bgm_' + value.source_id) throw withApiError(new DomainError('ANIME_SOURCE_BOUND', '歌曲必須來自這個番劇的公開資料，請重新讀取後再取得歌曲。', 409));
}
function themeSourceUrl(themes: ThemeData, index: number) {
  const sourceId = themes.candidate.sourceId;
  const fallback = typeof sourceId === 'string' && sourceId.startsWith('bgm_') ? 'https://bgm.tv/subject/' + sourceId.slice(4) : (typeof sourceId === 'string' ? 'https://animethemes.moe/anime/' : 'https://myanimelist.net/anime/') + sourceId;
  return themes.sourceUrls?.[index] ?? fallback;
}
function themeSelectionKey(themes: ThemeData, index: number) {
  return hash(JSON.stringify([themes.candidate.sourceId, AnimeSongInput.parse(themes.songs[index]), themeSourceUrl(themes, index)]));
}
function addThemes(db: DB, entryId: string, themes: ThemeData, selectedKeys: string[]) {
  const selected = new Set(selectedKeys), available = new Set(themes.songs.map((_, index) => themeSelectionKey(themes, index)));
  if ([...selected].some(key => !available.has(key))) throw withApiError(new DomainError('ANIME_SELECTION_CHANGED', '檢索結果已變更，尚未加入歌曲；請重新檢索並確認勾選。', 409));
  themes.songs.forEach((song, index) => { if (selected.has(themeSelectionKey(themes, index))) addSong(db, entryId, song, themeSourceUrl(themes, index)); });
}
export function animeMatches(db: DB, userId: string) {
  const me = myAnime(db, userId);
  if (!me.shared) return AnimeMatches.parse({ shared: false, matches: [] });
  const candidates = db.prepare(`SELECT u.id,u.nickname,p.id AS profileId FROM anime_sharing a JOIN users u ON u.id=a.user_id LEFT JOIN music_profiles p ON p.user_id=u.id AND p.erased_at IS NULL WHERE a.shared=1 AND a.user_id!=? AND NOT EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=u.id) ORDER BY u.nickname,u.id`).all(userId) as { id: string; nickname: string; profileId: string | null }[];
  const entries = new Map((db.prepare('SELECT id,title FROM anime_entries').all() as { id: string; title: string }[]).map(value => [value.id, value.title]));
  const songs = new Map((db.prepare('SELECT id,title,artist FROM anime_songs').all() as { id: string; title: string; artist: string }[]).map(value => [value.id, value]));
  const viewed = (status: string) => ['watching', 'completed', 'paused'].includes(status);
  const sing = (level: string) => level === 'yes' || level === 'partial';
  const matches = candidates.flatMap(person => {
    const other = myAnime(db, person.id);
    const anime = me.preferences.flatMap(mine => {
      const theirs = other.preferences.find(value => value.entryId === mine.entryId);
      if (!theirs || !viewed(mine.status) || !viewed(theirs.status)) return [];
      return [{ id: mine.entryId, title: entries.get(mine.entryId)!, myStatus: mine.status, theirStatus: theirs.status, bothLiked: mine.liking > 0 && theirs.liking > 0 }];
    });
    const sharedSongs = me.skills.flatMap(mine => {
      const theirs = other.skills.find(value => value.songId === mine.songId), song = songs.get(mine.songId);
      return theirs && song && sing(mine.level) && sing(theirs.level) ? [{ id: song.id, title: song.title, artist: song.artist, myLevel: mine.level, theirLevel: theirs.level }] : [];
    });
    return anime.length || sharedSongs.length ? [{ name: person.nickname, musicProfileId: person.profileId, anime, songs: sharedSongs }] : [];
  }).sort((a, b) => b.songs.length - a.songs.length || b.anime.filter(value => value.bothLiked).length - a.anime.filter(value => value.bothLiked).length || b.anime.length - a.anime.length);
  return AnimeMatches.parse({ shared: true, matches });
}
export function registerAnime(app: FastifyInstance, db: DB, security: Security, now: () => Date, provider: AnimeProvider = createAnimeProvider()) {
  app.get('/api/v2/anime', async request => {
    const device = security.read(request), member = device?.kind === 'member' ? security.scopedMember(request) : undefined;
    return db.transaction(() => {
      const counts = member ? new Map((db.prepare(`SELECT p.entry_id AS entryId,count(*) AS count FROM anime_preferences p JOIN anime_sharing s ON s.user_id=p.user_id AND s.shared=1 JOIN users u ON u.id=p.user_id WHERE p.status IN('watching','completed','paused') AND NOT EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=p.user_id) GROUP BY p.entry_id`).all() as { entryId: string; count: number }[]).map(value => [value.entryId, value.count])) : null;
      return AnimeCatalog.parse({ entries: (db.prepare('SELECT * FROM anime_entries ORDER BY created_at DESC,id').all() as EntryRow[]).map(value => ({ ...entry(value), viewerCount: counts ? counts.get(value.id) ?? 0 : null })) });
    })();
  });
  app.get('/api/v2/anime/search', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async request => {
    security.scopedMember(request); const input = AnimeSearchQuery.parse(request.query);
    try { const entries = await provider.search(input.term); security.scopedMember(request); return AnimeSearch.parse({ available: true, entries, message: '' }); }
    catch { security.scopedMember(request); return AnimeSearch.parse({ available: false, entries: [], message: '番劇搜尋暫時無法使用，可以手動新增，稍後再搜尋。' }); }
  });
  app.get('/api/v2/anime/:id', async request => {
    const { id } = AnimePath.parse(request.params); const device = security.read(request);
    const user = device?.kind === 'member' ? security.scopedMember(request).id : undefined;
    return db.transaction(() => detail(db, id, user))();
  });
  app.get('/api/v2/me/anime', async request => db.transaction(() => myAnime(db, security.scopedMember(request).id))());
  app.get('/api/v2/anime/matches', async request => db.transaction(() => animeMatches(db, security.scopedMember(request).id))());
  app.get('/api/v2/anime/:id/theme-search', { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } }, async request => {
    const { id } = AnimePath.parse(request.params); const input = AnimeSearchQuery.parse(request.query); assertEditor(db, id, security.scopedMember(request).id);
    try { const candidates = await provider.themeSearch(input.term); assertEditor(db, id, security.scopedMember(request).id); return AnimeThemeSearch.parse({ available: true, candidates, message: '' }); }
    catch { assertEditor(db, id, security.scopedMember(request).id); return AnimeThemeSearch.parse({ available: false, candidates: [], message: '主題曲搜尋暫時無法使用，可以手動補充歌曲。' }); }
  });
  app.get('/api/v2/anime/:id/theme-preview', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async request => {
    const { id } = AnimePath.parse(request.params); const input = AnimeThemeQuery.parse(request.query); checkThemeSource(assertEditor(db, id, security.scopedMember(request).id), input.sourceId);
    try { const result = await provider.themes(input.sourceId); checkThemeSource(assertEditor(db, id, security.scopedMember(request).id), input.sourceId); if (result.candidate.sourceId !== input.sourceId) throw Error('Mismatched theme source'); return AnimeThemePreview.parse({ available: true, ...result, songs: [...new Map(result.songs.map((song, index) => { const selectionKey = themeSelectionKey(result, index); return [selectionKey, { ...song, selectionKey }] as const; })).values()], message: '' }); }
    catch { checkThemeSource(assertEditor(db, id, security.scopedMember(request).id), input.sourceId); return AnimeThemePreview.parse({ available: false, candidate: null, songs: [], message: '無法取得這部作品的歌曲資料，可以重試或手動補充。' }); }
  });
  app.post('/api/v2/anime', async request => {
    const input = AnimeCreate.parse(request.body), user = security.memberWrite(request), signature = 'anime-create:' + hash(JSON.stringify(input));
    const previous = receipt(db, request, user.id, signature); if (previous.old) return previous.old;
    let imported: Awaited<ReturnType<AnimeProvider['subject']>> | undefined;
    if (input.command === 'import') {
      try { imported = await provider.subject(input.sourceId); if (imported.entry.sourceId !== input.sourceId) throw Error('Mismatched subject'); }
      catch { throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE', '無法取得番劇資料，尚未新增；請重試或改用手動新增。', 503)); }
    }
    return db.transaction(() => {
      const current = security.memberWrite(request); if (current.id !== user.id) throw withApiError(new DomainError('ACCOUNT_CHANGED', '目前帳號已變更，請重新讀取。', 409));
      const replay = receipt(db, request, current.id, signature); if (replay.old) return replay.old;
      const data = AnimeMetadata.parse(imported?.entry ?? { ...input, sourceId: null, summary: '', posterUrl: null });
      const identityKey = data.sourceId ? 'bangumi:' + data.sourceId : 'manual:' + identity(data.originalTitle || data.title, data.airDate, data.format);
      const duplicate = db.prepare('SELECT id,revision FROM anime_entries WHERE identity_key=?').get(identityKey) as { id: string; revision: number } | undefined;
      if (duplicate) return replay.save({ ...duplicate, duplicate: true });
      const entryId = id('a_');
      db.prepare('INSERT INTO anime_entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(entryId, data.sourceId, identityKey, data.title, data.originalTitle, JSON.stringify(data.aliases), data.airDate, data.format, data.episodes, data.summary, data.posterUrl, current.id, 0, now().toISOString());
      for (const related of imported?.related ?? []) db.prepare('INSERT OR IGNORE INTO anime_related VALUES(?,?,?,?)').run(entryId, related.sourceId, related.title, related.relation);
      return replay.save({ id: entryId, revision: 0, duplicate: false });
    }).immediate();
  });
  app.post('/api/v2/anime/:id', async request => {
    const { id } = AnimePath.parse(request.params), input = AnimeEdit.parse(request.body), user = security.memberWrite(request);
    assertEditor(db, id, user.id); const signature = 'anime-edit:' + hash(JSON.stringify({ id, input }));
    const previous = receipt(db, request, user.id, signature); if (previous.old) return previous.old;
    let themes: ThemeData | undefined;
    let source: Awaited<ReturnType<AnimeProvider['subject']>> | undefined;
    if (input.command === 'source') {
      const value = row(db, id); assertRevision(value.revision, input.revision);
      if (value.source_id !== null && value.source_id !== input.sourceId) checkThemeSource(value, 'bgm_' + input.sourceId);
      try { source = await provider.subject(input.sourceId); if (source.entry.sourceId !== input.sourceId) throw Error('Mismatched subject'); }
      catch { throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE', '無法取得番劇資料，尚未新增；請重試或改用手動新增。', 503)); }
    }
    if (input.command === 'themes') {
      const value = row(db, id); assertRevision(value.revision, input.revision); checkThemeSource(value, input.sourceId);
      if (!input.selectedKeys.length) throw withApiError(new DomainError('ANIME_SELECTION_REQUIRED', '請先檢索並勾選要加入的歌曲。', 400));
      try { themes = await provider.themes(input.sourceId); if (themes.candidate.sourceId !== input.sourceId) throw Error('Mismatched theme source'); }
      catch { throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE', '無法取得歌曲資料，尚未匯入；請重試或手動補充。', 503)); }
    }
    return db.transaction(() => {
      const current = security.memberWrite(request); if (current.id !== user.id) throw withApiError(new DomainError('ACCOUNT_CHANGED', '目前帳號已變更，請重新讀取。', 409));
      const value = assertEditor(db, id, current.id), replay = receipt(db, request, current.id, signature); if (replay.old) return replay.old;
      assertRevision(value.revision, input.revision);
      if (input.command === 'source') {
        if (value.source_id !== null && value.source_id !== input.sourceId) throw withApiError(new DomainError('ANIME_SOURCE_BOUND', '這個詞條已關聯另一部作品，請先確認季數與資料來源。', 409));
        if (db.prepare('SELECT 1 FROM anime_entries WHERE source_id=? AND id!=?').get(input.sourceId, id)) throw withApiError(new DomainError('ANIME_SOURCE_DUPLICATE', '這部作品已在番劇庫中，請使用現有詞條；目前紀錄仍保留。', 409));
        const data = AnimeMetadata.parse(source!.entry);
        const aliases = [...new Set([...(JSON.parse(value.aliases_json) as string[]), ...data.aliases, data.title].filter(alias => alias !== value.title))].slice(0, 32);
        db.prepare('UPDATE anime_entries SET source_id=?,identity_key=?,poster_url=?,summary=?,original_title=?,aliases_json=?,air_date=?,episodes=? WHERE id=?').run(input.sourceId, 'bangumi:' + input.sourceId, data.posterUrl, data.summary, value.original_title || data.originalTitle, JSON.stringify(aliases), value.air_date || data.airDate, value.episodes ?? data.episodes, id);
        for (const related of source!.related) db.prepare('INSERT OR IGNORE INTO anime_related VALUES(?,?,?,?)').run(id, related.sourceId, related.title, related.relation);
      } else if (input.command === 'metadata') {
        const identityKey = value.source_id ? 'bangumi:' + value.source_id : 'manual:' + identity(input.originalTitle || input.title, input.airDate, input.format);
        if (db.prepare('SELECT 1 FROM anime_entries WHERE identity_key=? AND id!=?').get(identityKey, id)) throw withApiError(new DomainError('ANIME_DUPLICATE', '已有相同作品，請確認作品名稱、年份與類型。', 409));
        db.prepare('UPDATE anime_entries SET identity_key=?,title=?,original_title=?,aliases_json=?,air_date=?,format=?,episodes=? WHERE id=?').run(identityKey, input.title, input.originalTitle, JSON.stringify(input.aliases), input.airDate, input.format, input.episodes, id);
      } else if (input.command === 'song') addSong(db, id, input);
      else if (input.command === 'themes') { checkThemeSource(value, input.sourceId); addThemes(db, id, themes!, input.selectedKeys); }
      else if (input.command === 'remove-song') db.prepare('DELETE FROM anime_themes WHERE entry_id=? AND song_id=? AND role=? AND sequence=?').run(id, input.songId, input.role, input.sequence);
      else if (input.command === 'link-music') {
        if (!db.prepare('SELECT 1 FROM anime_themes WHERE entry_id=? AND song_id=?').get(id, input.songId)) throw withApiError(new DomainError('ANIME_SONG_NOT_FOUND', '這首歌曲已不在番劇清單中，請重新讀取。', 404));
        if (input.musicEntryId && !db.prepare("SELECT 1 FROM music_entries WHERE id=? AND kind='sub'").get(input.musicEntryId)) throw withApiError(new DomainError('ANIME_MUSIC_NOT_FOUND', '對應的音樂詞條不存在，請重新選擇。', 404));
        db.prepare('UPDATE anime_songs SET music_entry_id=? WHERE id=?').run(input.musicEntryId, input.songId);
      }
      db.prepare('UPDATE anime_entries SET revision=revision+1 WHERE id=?').run(id);
      return replay.save({ id, revision: value.revision + 1, duplicate: false, sourceComplete: input.command !== 'themes' || !!themes && themes.complete !== false });
    }).immediate();
  });
  app.post('/api/v2/me/anime', async request => {
    const input = SaveMyAnime.parse(request.body);
    return db.transaction(() => {
      const user = security.memberWrite(request), signature = 'anime-personal:' + hash(JSON.stringify(input)), replay = receipt(db, request, user.id, signature); if (replay.old) return replay.old;
      let target = user.id;
      if (input.command === 'sharing') {
        assertRevision(myAnime(db, user.id).revision, input.revision);
        db.prepare('INSERT INTO anime_sharing VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET shared=excluded.shared,revision=excluded.revision').run(user.id, Number(input.shared), input.revision + 1);
      } else if (input.command === 'watch') {
        const value = row(db, input.entryId); target = input.entryId;
        if (input.progress !== null && value.episodes !== null && input.progress > value.episodes) throw withApiError(new DomainError('ANIME_PROGRESS_INVALID', '觀看進度超過作品集數，請確認進度或詞條資料。', 400));
        const old = db.prepare('SELECT revision FROM anime_preferences WHERE user_id=? AND entry_id=?').get(user.id, input.entryId) as { revision: number } | undefined; assertRevision(old?.revision ?? 0, input.revision);
        db.prepare('INSERT INTO anime_preferences(user_id,entry_id,status,liking,progress,revision) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,entry_id) DO UPDATE SET status=excluded.status,liking=excluded.liking,progress=excluded.progress,revision=excluded.revision').run(user.id, input.entryId, input.status, input.liking, input.progress, input.revision + 1);
      } else {
        target = input.songId;
        if (!db.prepare('SELECT 1 FROM anime_songs WHERE id=?').get(input.songId)) throw withApiError(new DomainError('ANIME_SONG_NOT_FOUND', '這首歌曲不存在，請重新讀取。', 404));
        const old = db.prepare('SELECT revision FROM anime_song_skills WHERE user_id=? AND song_id=?').get(user.id, input.songId) as { revision: number } | undefined; assertRevision(old?.revision ?? 0, input.revision);
        db.prepare('INSERT INTO anime_song_skills VALUES(?,?,?,?) ON CONFLICT(user_id,song_id) DO UPDATE SET level=excluded.level,revision=excluded.revision').run(user.id, input.songId, input.level, input.revision + 1);
      }
      return replay.save({ id: target, revision: input.revision + 1, duplicate: false });
    }).immediate();
  });
}
