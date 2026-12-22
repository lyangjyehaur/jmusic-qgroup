import {discoveryUserSQL,type DiscoveryAccess} from './group-discovery-access';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { AnimeCatalog, AnimeDetail, AnimeMatches, MyAnime } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { entry, type EntryRow } from './anime-model';
import { groupMusicProfileActiveSQL } from './group-music-profile-data';

export function requireAnimeMember(context: GroupContext) {
  if (context.authority !== 'member') throw withApiError(new DomainError('GROUP_NOT_FOUND', '找不到群空間或沒有存取權限', 404));
}
function requireCatalog(context: GroupContext) {
  if (context.authority !== 'member' && context.authority !== 'anime_public') requireAnimeMember(context);
}
export function groupAnimeRow(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    requireCatalog(context);
    const value = db.prepare('SELECT * FROM anime_entries WHERE group_id=? AND id=?').get(context.groupId, id) as EntryRow | undefined;
    if (!value) throw withApiError(new DomainError('ANIME_NOT_FOUND', '這個番劇詞條不存在，請回到番劇庫重新選擇。', 404));
    return value;
  });
}
export const canEditGroupAnime = (context: GroupContext, value: EntryRow) =>
  context.authority === 'member' && (value.creator_id === context.actorId || context.role === 'admin');
export function requireGroupAnimeEditor(db: DB, context: GroupContext, id: string) {
  const value = groupAnimeRow(db, context, id);
  if (!canEditGroupAnime(context, value)) throw withApiError(new DomainError('ANIME_EDIT_FORBIDDEN', '只有本群管理員或建立者可以修正這個番劇詞條與關聯歌曲。', 403));
  return value;
}
function animeRecords(db: DB, context: GroupContext, userId: string) {
  return withGroupTransaction(db, context, () => {
    requireAnimeMember(context);
    const sharing = db.prepare('SELECT shared,revision FROM anime_sharing WHERE group_id=? AND user_id=?').get(context.groupId, userId) as { shared: number; revision: number } | undefined;
    const preferences = db.prepare('SELECT entry_id AS entryId,status,liking,progress,revision FROM anime_preferences WHERE group_id=? AND user_id=?').all(context.groupId, userId);
    const skills = db.prepare('SELECT song_id AS songId,level,revision FROM anime_song_skills WHERE group_id=? AND user_id=?').all(context.groupId, userId);
    return MyAnime.parse({ shared: !!sharing?.shared, revision: sharing?.revision ?? 0, preferences, skills });
  });
}
export const myGroupAnime = (db: DB, context: GroupContext) => animeRecords(db, context, context.actorId);
const activeMember = `EXISTS(SELECT 1 FROM group_memberships m WHERE m.group_id=p.group_id AND m.user_id=p.user_id AND m.status='active')
 AND NOT EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=p.user_id)`;
export function groupAnimeCatalog(db: DB, context: GroupContext, access?:DiscoveryAccess) {
  return withGroupTransaction(db, context, () => {
    requireCatalog(context);
    const counts = context.authority === 'member' ? new Map((db.prepare(`SELECT p.entry_id AS entryId,count(*) AS count FROM anime_preferences p
      JOIN anime_sharing s ON s.group_id=p.group_id AND s.user_id=p.user_id AND s.shared=1
      WHERE p.group_id=? AND p.status IN('watching','completed','paused') AND ${activeMember} ${access?'AND '+discoveryUserSQL(db,context,access):''} GROUP BY p.entry_id`).all(context.groupId) as { entryId: string; count: number }[]).map(value => [value.entryId, value.count])) : null;
    return AnimeCatalog.parse({ entries: (db.prepare('SELECT * FROM anime_entries WHERE group_id=? ORDER BY created_at DESC,id').all(context.groupId) as EntryRow[])
      .map(value => ({ ...entry(value), viewerCount: counts ? counts.get(value.id) ?? 0 : null })) });
  });
}
export function groupAnimeDetail(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    const value = groupAnimeRow(db, context, id);
    const songs = db.prepare(`SELECT s.id,s.title,s.artist,s.version,s.music_entry_id AS musicEntryId,t.role,t.sequence,t.note,t.source_url AS sourceUrl
      FROM anime_themes t JOIN anime_songs s ON s.group_id=t.group_id AND s.id=t.song_id WHERE t.group_id=? AND t.entry_id=?
      ORDER BY CASE t.role WHEN 'OP' THEN 0 WHEN 'ED' THEN 1 WHEN 'insert' THEN 2 WHEN 'character' THEN 3 WHEN 'image' THEN 4 WHEN 'soundtrack' THEN 5 ELSE 6 END,t.sequence,s.title`).all(context.groupId, id);
    const related = db.prepare('SELECT source_id AS sourceId,title,relation FROM anime_related WHERE group_id=? AND entry_id=? ORDER BY source_id').all(context.groupId, id);
    return AnimeDetail.parse({ entry: entry(value), canEdit: canEditGroupAnime(context, value), songs, related });
  });
}
export function groupAnimeMatches(db: DB, context: GroupContext, access?:DiscoveryAccess) {
  return withGroupTransaction(db, context, () => {
    const me = myGroupAnime(db, context);
    if (!me.shared) return AnimeMatches.parse({ shared: false, matches: [] });
    const candidates = db.prepare(`SELECT a.user_id AS id,COALESCE(n.nickname,'群成員') AS name,p.id AS profileId FROM anime_sharing a
      JOIN group_memberships m ON m.group_id=a.group_id AND m.user_id=a.user_id AND m.status='active'
      LEFT JOIN group_member_profiles n ON n.group_id=a.group_id AND n.user_id=a.user_id
      LEFT JOIN music_profiles p ON p.group_id=a.group_id AND p.user_id=a.user_id AND ${groupMusicProfileActiveSQL()}
      WHERE a.group_id=? AND a.shared=1 AND a.user_id!=? AND NOT EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=a.user_id)
      ${access?'AND '+discoveryUserSQL(db,context,access,'a'):''} ORDER BY name,a.user_id`).all(context.groupId, context.actorId) as { id: string; name: string; profileId: string | null }[];
    const entries = new Map((db.prepare('SELECT id,title FROM anime_entries WHERE group_id=?').all(context.groupId) as { id: string; title: string }[]).map(value => [value.id, value.title]));
    const songs = new Map((db.prepare('SELECT id,title,artist FROM anime_songs WHERE group_id=?').all(context.groupId) as { id: string; title: string; artist: string }[]).map(value => [value.id, value]));
    const viewed = (status: string) => ['watching', 'completed', 'paused'].includes(status);
    const sing = (level: string) => level === 'yes' || level === 'partial';
    const matches = candidates.flatMap(person => {
      const other = animeRecords(db, context, person.id);
      const anime = me.preferences.flatMap(mine => {
        const theirs = other.preferences.find(value => value.entryId === mine.entryId), title = entries.get(mine.entryId);
        if (!title || !theirs || !viewed(mine.status) || !viewed(theirs.status)) return [];
        return [{ id: mine.entryId, title, myStatus: mine.status, theirStatus: theirs.status, bothLiked: mine.liking > 0 && theirs.liking > 0 }];
      });
      const sharedSongs = me.skills.flatMap(mine => {
        const theirs = other.skills.find(value => value.songId === mine.songId), song = songs.get(mine.songId);
        return theirs && song && sing(mine.level) && sing(theirs.level) ? [{ id: song.id, title: song.title, artist: song.artist, myLevel: mine.level, theirLevel: theirs.level }] : [];
      });
      return anime.length || sharedSongs.length ? [{ name: person.name, musicProfileId: person.profileId, anime, songs: sharedSongs }] : [];
    }).sort((a, b) => b.songs.length - a.songs.length || b.anime.filter(value => value.bothLiked).length - a.anime.filter(value => value.bothLiked).length || b.anime.length - a.anime.length);
    return AnimeMatches.parse({ shared: true, matches });
  });
}
