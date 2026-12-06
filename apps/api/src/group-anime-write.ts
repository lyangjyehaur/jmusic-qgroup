import { z } from 'zod';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { AnimeCreate, AnimeEdit, AnimeMetadata, AnimeResult, AnimeSongInput, SaveMyAnime } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { id, identity, assertRevision, checkThemeSource, themeSourceUrl, themeSelectionKey, type ThemeData } from './anime-model';
import type { AnimeProvider } from './anime-provider';
import { groupAnimeRow, requireAnimeMember, requireGroupAnimeEditor, myGroupAnime } from './group-anime-data';

export type AnimeOperation = 'create' | 'edit' | 'personal';
type Subject = Awaited<ReturnType<AnimeProvider['subject']>>;
export function authorizeGroupAnimeOperation(db: DB, context: GroupContext, operation: AnimeOperation, entryId?: string) {
  requireAnimeMember(context);
  if (operation === 'edit') requireGroupAnimeEditor(db, context, entryId!);
}
export function createGroupAnime(db: DB, context: GroupContext, input: z.infer<typeof AnimeCreate>, time: Date, imported?: Subject) {
  return withGroupTransaction(db, context, () => {
    requireAnimeMember(context);
    const data = AnimeMetadata.parse(imported?.entry ?? { ...input, sourceId: null, summary: '', posterUrl: null });
    if (input.command === 'import' && data.sourceId !== input.sourceId) throw Error('Mismatched subject');
    const identityKey = data.sourceId ? 'bangumi:' + data.sourceId : 'manual:' + identity(data.originalTitle || data.title, data.airDate, data.format);
    const duplicate = db.prepare('SELECT id,revision FROM anime_entries WHERE group_id=? AND identity_key=?').get(context.groupId, identityKey) as { id: string; revision: number } | undefined;
    if (duplicate) return AnimeResult.parse({ ...duplicate, duplicate: true });
    const entryId = id('a_');
    db.prepare(`INSERT INTO anime_entries(group_id,id,source_id,identity_key,title,original_title,aliases_json,air_date,format,episodes,summary,poster_url,creator_id,revision,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`).run(context.groupId, entryId, data.sourceId, identityKey, data.title, data.originalTitle, JSON.stringify(data.aliases), data.airDate, data.format, data.episodes, data.summary, data.posterUrl, context.actorId, time.toISOString());
    for (const related of imported?.related ?? []) db.prepare('INSERT OR IGNORE INTO anime_related(group_id,entry_id,source_id,title,relation) VALUES(?,?,?,?,?)').run(context.groupId, entryId, related.sourceId, related.title, related.relation);
    return AnimeResult.parse({ id: entryId, revision: 0, duplicate: false });
  }, true);
}
function addSong(db: DB, context: GroupContext, entryId: string, input: z.infer<typeof AnimeSongInput>, sourceUrl = '') {
  const { title, artist, version, role, sequence, note } = input;
  const song = AnimeSongInput.parse({ title, artist, version, role, sequence, note }), key = identity(song.title, song.artist, song.version);
  let existing = db.prepare('SELECT id FROM anime_songs WHERE group_id=? AND identity_key=?').get(context.groupId, key) as { id: string } | undefined;
  if (!existing) {
    existing = { id: id('s_') };
    db.prepare('INSERT INTO anime_songs(group_id,id,identity_key,title,artist,version) VALUES(?,?,?,?,?,?)').run(context.groupId, existing.id, key, song.title, song.artist, song.version);
  }
  if (sourceUrl && db.prepare('SELECT 1 FROM anime_themes WHERE group_id=? AND entry_id=? AND song_id=? AND role=?').get(context.groupId, entryId, existing.id, song.role)) return existing.id;
  db.prepare('INSERT OR IGNORE INTO anime_themes(group_id,entry_id,song_id,role,sequence,note,source_url) VALUES(?,?,?,?,?,?,?)').run(context.groupId, entryId, existing.id, song.role, song.sequence, song.note, sourceUrl);
  return existing.id;
}
export function editGroupAnime(db: DB, context: GroupContext, entryId: string, input: z.infer<typeof AnimeEdit>, source?: Subject, themes?: ThemeData) {
  return withGroupTransaction(db, context, () => {
    const value = requireGroupAnimeEditor(db, context, entryId);
    assertRevision(value.revision, input.revision);
    if (input.command === 'source') {
      if (value.source_id !== null && value.source_id !== input.sourceId) throw withApiError(new DomainError('ANIME_SOURCE_BOUND', '這個詞條已關聯另一部作品，請先確認季數與資料來源。', 409));
      if (db.prepare('SELECT 1 FROM anime_entries WHERE group_id=? AND source_id=? AND id!=?').get(context.groupId, input.sourceId, entryId)) throw withApiError(new DomainError('ANIME_SOURCE_DUPLICATE', '這部作品已在番劇庫中，請使用現有詞條；目前紀錄仍保留。', 409));
      const data = AnimeMetadata.parse(source!.entry);
      if (data.sourceId !== input.sourceId) throw Error('Mismatched subject');
      const aliases = [...new Set([...(JSON.parse(value.aliases_json) as string[]), ...data.aliases, data.title].filter(alias => alias !== value.title))].slice(0, 32);
      db.prepare('UPDATE anime_entries SET source_id=?,identity_key=?,poster_url=?,summary=?,original_title=?,aliases_json=?,air_date=?,episodes=? WHERE group_id=? AND id=?')
        .run(input.sourceId, 'bangumi:' + input.sourceId, data.posterUrl, data.summary, value.original_title || data.originalTitle, JSON.stringify(aliases), value.air_date || data.airDate, value.episodes ?? data.episodes, context.groupId, entryId);
      for (const related of source!.related) db.prepare('INSERT OR IGNORE INTO anime_related(group_id,entry_id,source_id,title,relation) VALUES(?,?,?,?,?)').run(context.groupId, entryId, related.sourceId, related.title, related.relation);
    } else if (input.command === 'metadata') {
      const identityKey = value.source_id ? 'bangumi:' + value.source_id : 'manual:' + identity(input.originalTitle || input.title, input.airDate, input.format);
      if (db.prepare('SELECT 1 FROM anime_entries WHERE group_id=? AND identity_key=? AND id!=?').get(context.groupId, identityKey, entryId)) throw withApiError(new DomainError('ANIME_DUPLICATE', '已有相同作品，請確認作品名稱、年份與類型。', 409));
      db.prepare('UPDATE anime_entries SET identity_key=?,title=?,original_title=?,aliases_json=?,air_date=?,format=?,episodes=? WHERE group_id=? AND id=?')
        .run(identityKey, input.title, input.originalTitle, JSON.stringify(input.aliases), input.airDate, input.format, input.episodes, context.groupId, entryId);
    } else if (input.command === 'song') addSong(db, context, entryId, input);
    else if (input.command === 'themes') {
      checkThemeSource(value, input.sourceId);
      if (!themes || themes.candidate.sourceId !== input.sourceId) throw Error('Mismatched theme source');
      if (!input.selectedKeys.length) throw withApiError(new DomainError('ANIME_SELECTION_REQUIRED', '請先檢索並勾選要加入的歌曲。', 400));
      const selected = new Set(input.selectedKeys), available = new Set(themes.songs.map((_, index) => themeSelectionKey(themes, index)));
      if ([...selected].some(key => !available.has(key))) throw withApiError(new DomainError('ANIME_SELECTION_CHANGED', '檢索結果已變更，尚未加入歌曲；請重新檢索並確認勾選。', 409));
      themes.songs.forEach((song, index) => { if (selected.has(themeSelectionKey(themes, index))) addSong(db, context, entryId, song, themeSourceUrl(themes, index)); });
    } else if (input.command === 'remove-song') db.prepare('DELETE FROM anime_themes WHERE group_id=? AND entry_id=? AND song_id=? AND role=? AND sequence=?').run(context.groupId, entryId, input.songId, input.role, input.sequence);
    else if (input.command === 'link-music') {
      if (!db.prepare('SELECT 1 FROM anime_themes WHERE group_id=? AND entry_id=? AND song_id=?').get(context.groupId, entryId, input.songId)) throw withApiError(new DomainError('ANIME_SONG_NOT_FOUND', '這首歌曲已不在番劇清單中，請重新讀取。', 404));
      if (input.musicEntryId && !db.prepare("SELECT 1 FROM music_entries WHERE group_id=? AND id=? AND kind='sub'").get(context.groupId, input.musicEntryId)) throw withApiError(new DomainError('ANIME_MUSIC_NOT_FOUND', '對應的音樂詞條不存在，請重新選擇。', 404));
      db.prepare('UPDATE anime_songs SET music_entry_id=? WHERE group_id=? AND id=?').run(input.musicEntryId, context.groupId, input.songId);
    }
    db.prepare('UPDATE anime_entries SET revision=revision+1 WHERE group_id=? AND id=?').run(context.groupId, entryId);
    return AnimeResult.parse({ id: entryId, revision: value.revision + 1, duplicate: false, sourceComplete: input.command !== 'themes' || !!themes && themes.complete !== false });
  }, true);
}
export function saveMyGroupAnime(db: DB, context: GroupContext, input: z.infer<typeof SaveMyAnime>) {
  return withGroupTransaction(db, context, () => {
    requireAnimeMember(context);
    let target = context.actorId;
    if (input.command === 'sharing') {
      assertRevision(myGroupAnime(db, context).revision, input.revision);
      db.prepare('INSERT INTO anime_sharing(group_id,user_id,shared,revision) VALUES(?,?,?,?) ON CONFLICT(group_id,user_id) DO UPDATE SET shared=excluded.shared,revision=excluded.revision').run(context.groupId, context.actorId, Number(input.shared), input.revision + 1);
    } else if (input.command === 'watch') {
      const value = groupAnimeRow(db, context, input.entryId); target = input.entryId;
      if (input.progress !== null && value.episodes !== null && input.progress > value.episodes) throw withApiError(new DomainError('ANIME_PROGRESS_INVALID', '觀看進度超過作品集數，請確認進度或詞條資料。', 400));
      const old = db.prepare('SELECT revision FROM anime_preferences WHERE group_id=? AND user_id=? AND entry_id=?').get(context.groupId, context.actorId, target) as { revision: number } | undefined;
      assertRevision(old?.revision ?? 0, input.revision);
      db.prepare(`INSERT INTO anime_preferences(group_id,user_id,entry_id,status,liking,progress,revision) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(group_id,user_id,entry_id) DO UPDATE SET status=excluded.status,liking=excluded.liking,progress=excluded.progress,revision=excluded.revision`).run(context.groupId, context.actorId, target, input.status, input.liking, input.progress, input.revision + 1);
    } else {
      target = input.songId;
      if (!db.prepare('SELECT 1 FROM anime_songs WHERE group_id=? AND id=?').get(context.groupId, target)) throw withApiError(new DomainError('ANIME_SONG_NOT_FOUND', '這首歌曲不存在，請重新讀取。', 404));
      const old = db.prepare('SELECT revision FROM anime_song_skills WHERE group_id=? AND user_id=? AND song_id=?').get(context.groupId, context.actorId, target) as { revision: number } | undefined;
      assertRevision(old?.revision ?? 0, input.revision);
      db.prepare('INSERT INTO anime_song_skills(group_id,user_id,song_id,level,revision) VALUES(?,?,?,?,?) ON CONFLICT(group_id,user_id,song_id) DO UPDATE SET level=excluded.level,revision=excluded.revision').run(context.groupId, context.actorId, target, input.level, input.revision + 1);
    }
    return AnimeResult.parse({ id: target, revision: input.revision + 1, duplicate: false });
  }, true);
}
export function recordGroupAnimeResult(db: DB, context: GroupContext, key: string, operation: AnimeOperation, command: string, result: z.infer<typeof AnimeResult>) {
  return withGroupTransaction(db, context, () => {
    requireAnimeMember(context);
    const root = operation === 'personal' && command === 'sharing' ? null : command === 'skill' ? 'anime_songs' : 'anime_entries';
    db.prepare('INSERT INTO group_anime_operations VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(context.groupId, context.actorId, key, operation, command, root, root ? result.id : null, result.id, result.revision, Number(result.duplicate), Number(result.sourceComplete));
  }, true);
}
export function readGroupAnimeResult(db: DB, context: GroupContext, key: string) {
  return withGroupTransaction(db, context, () => {
    requireAnimeMember(context);
    const row = db.prepare(`SELECT o.*,r.response_json FROM group_anime_operations o JOIN group_request_results r
      ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId, context.actorId, key) as
      { operation: AnimeOperation; root_id: string | null; response_id: string; response_revision: number; duplicate: number; source_complete: number; response_json: string } | undefined;
    if (!row) return undefined;
    authorizeGroupAnimeOperation(db, context, row.operation, row.root_id ?? undefined);
    const result = AnimeResult.parse(JSON.parse(row.response_json));
    if (result.id !== row.response_id || result.revision !== row.response_revision || Number(result.duplicate) !== row.duplicate || Number(result.sourceComplete) !== row.source_complete)
      throw withApiError(new DomainError('REQUEST_CONFLICT', '原操作結果無法辨識，請保留操作編號', 409));
    return result;
  });
}
