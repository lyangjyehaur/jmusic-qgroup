import { withApiError } from './error-display';
import { randomUUID } from 'node:crypto';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { Profile, SaveProfile, Catalog } from '@qgroup/contracts';
import { DomainError, validateSelections } from '@qgroup/domain';
import type { z } from 'zod';

const unavailable = () => withApiError(new DomainError('NOT_FOUND', '找不到成分或沒有存取權限', 404));
function requireMember(context: GroupContext) { if (context.authority !== 'member') throw unavailable(); }
const active = `p.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM music_documents mr WHERE mr.group_id=p.group_id
  AND mr.kind='profile_retirement' AND json_extract(mr.payload_json,'$.profileId')=p.id)`;

export function groupCatalog(db: DB, context: GroupContext) {
  return withGroupTransaction(db, context, () => {
    requireMember(context);
    return Catalog.parse({ entries: db.prepare('SELECT id,name,kind FROM music_entries WHERE group_id=? ORDER BY kind,name,id').all(context.groupId) });
  });
}
export function getGroupProfile(db: DB, context: GroupContext) {
  return withGroupTransaction(db, context, () => {
    requireMember(context);
    const row = db.prepare(`SELECT p.id,p.revision,p.updated_at FROM music_profiles p WHERE p.group_id=? AND p.user_id=? AND ${active}`)
      .get(context.groupId, context.actorId) as { id: string; revision: number; updated_at: string } | undefined;
    if (!row) return null;
    return Profile.parse({ id: row.id, revision: row.revision, updatedAt: row.updated_at,
      selections: db.prepare('SELECT entry_id AS entryId,level FROM music_selections WHERE group_id=? AND profile_id=? ORDER BY position').all(context.groupId, row.id) });
  });
}

export function groupMusicEpoch(db: DB, context: GroupContext) {
  return withGroupTransaction(db, context, () => {
    requireMember(context);
    return (db.prepare('SELECT epoch FROM music_account_epochs WHERE group_id=? AND user_id=?').get(context.groupId, context.actorId) as { epoch: number } | undefined)?.epoch ?? 0;
  });
}

function retainSelectionLocks(db: DB, context: GroupContext, profileId: string) {
  const rows = db.prepare(`SELECT s.entry_id FROM music_selections s
    JOIN music_entry_details d ON d.group_id=s.group_id AND d.entry_id=s.entry_id
    LEFT JOIN music_legacy_profiles l ON l.group_id=s.group_id AND l.profile_id=s.profile_id
    WHERE s.group_id=? AND s.profile_id=? AND d.created_by NOT IN ('','admin')
      AND d.created_by<>s.profile_id AND d.created_by<>COALESCE(l.legacy_key,'')`).all(context.groupId, profileId) as { entry_id: string }[];
  for (const row of rows) {
    if (db.prepare("SELECT 1 FROM music_documents WHERE group_id=? AND kind='entry_lock' AND json_extract(payload_json,'$.entryId')=?").get(context.groupId, row.entry_id)) continue;
    const maximum = (db.prepare("SELECT max(position) AS n FROM music_documents WHERE group_id=? AND kind='entry_lock'").get(context.groupId) as { n: number | null }).n ?? -1;
    if (!Number.isSafeInteger(maximum) || maximum >= Number.MAX_SAFE_INTEGER) throw Error('Music lock positions exhausted');
    db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'entry_lock',?,?)")
      .run(context.groupId, maximum + 1, JSON.stringify({ entryId: row.entry_id }));
  }
}

/** Called in the same IMMEDIATE transaction as its group request result. */
export function saveGroupProfile(db: DB, context: GroupContext, raw: z.input<typeof SaveProfile>, now: Date) {
  const input = SaveProfile.parse(raw);
  return withGroupTransaction(db, context, () => {
    requireMember(context);
    const before = getGroupProfile(db, context);
    if ((before?.id ?? null) !== input.profileId || (before?.revision ?? 0) !== input.revision)
      throw withApiError(new DomainError('REVISION_CONFLICT', '成分已有更新；你的選擇仍保留，請核對最新版本', 409));
    if (input.musicEpoch !== groupMusicEpoch(db, context))
      throw withApiError(new DomainError('PROFILE_ERASED', '成分已刪除或重建，請核對目前狀態後再明確保存', 409));
    if (!before && db.prepare(`SELECT 1 FROM music_claim_intents i JOIN music_profiles p ON p.group_id=i.group_id AND p.id=i.profile_id
      WHERE i.group_id=? AND i.target_user_id=? AND i.stage!='completed' AND i.expires_at>? AND ${active}`)
      .get(context.groupId, context.actorId, now.toISOString()))
      throw withApiError(new DomainError('MUSIC_CLAIM_PENDING', '正在找回成分；請先完成或取消找回，再建立新成分', 409));
    validateSelections(input.selections, groupCatalog(db, context).entries);
    const id = before?.id ?? 'm_' + randomUUID().replaceAll('-', ''), stamp = now.toISOString(), revision = input.revision + 1;
    if (before) db.prepare('UPDATE music_profiles SET revision=?,updated_at=? WHERE group_id=? AND id=? AND user_id=?')
      .run(revision, stamp, context.groupId, id, context.actorId);
    else {
      db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,?,?)').run(context.groupId, id, context.actorId, revision, stamp);
      const account = db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(context.groupId, context.actorId) as { nickname: string };
      db.prepare(`INSERT INTO music_profile_fields(group_id,profile_id,name,note,note_at,gender,gender_public,revision,updated_at)
        VALUES(?,?,?,'',0,'',0,0,?)`).run(context.groupId, id, account.nickname, stamp);
    }
    retainSelectionLocks(db, context, id);
    db.prepare('DELETE FROM music_selections WHERE group_id=? AND profile_id=?').run(context.groupId, id);
    const insert = db.prepare('INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,?,?,?)');
    input.selections.forEach((selection, position) => insert.run(context.groupId, id, selection.entryId, selection.level, position));
    retainSelectionLocks(db, context, id);
    const after = { id, revision, updatedAt: stamp, selections: input.selections };
    db.prepare('INSERT INTO music_profile_audit(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(context.groupId, id, revision, context.actorId, JSON.stringify(before), JSON.stringify(after), stamp);
    return after;
  }, true);
}
