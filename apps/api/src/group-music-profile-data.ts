import {withGroupTransaction,legacyMusicFields,type DB,type GroupContext} from '@qgroup/database';
import type {MusicFields,MusicContact} from '@qgroup/contracts';
import type {z} from 'zod';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {getGroupProfile} from './group-music-repository';
export const groupMusicNameSQL="COALESCE(NULLIF(f.name,''),NULLIF(l.name,''),u.nickname,'未命名成分')";
export const groupMusicNameJoins='LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN group_member_profiles u ON u.group_id=p.group_id AND u.user_id=p.user_id';
export function groupMusicProfileActiveSQL(alias='p'){if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias))throw Error('Invalid music profile SQL alias');return `${alias}.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM music_documents mr WHERE mr.group_id=${alias}.group_id AND mr.kind='profile_retirement' AND json_extract(mr.payload_json,'$.profileId')=${alias}.id)`;}
/** Public discovery retains blocked profiles in storage and hides their owners. */
export function groupMusicProfileVisibleSQL(alias='p'){return groupMusicProfileActiveSQL(alias)+` AND NOT EXISTS(SELECT 1 FROM panel_blacklist mb WHERE mb.user_id=${alias}.user_id AND mb.blocked=1)`;}
export function groupProfileFields(db:DB,context:GroupContext,profileId:string):z.infer<typeof MusicFields>{
 return withGroupTransaction(db,context,()=>{if(context.authority!=='member')throw withApiError(new DomainError('NO_PROFILE','請先保存成分，再編輯成分資料',404));
  const row=db.prepare(`SELECT p.id AS profileId,${groupMusicNameSQL} AS name,f.note,f.note_at AS noteAt,f.gender,f.gender_public AS genderPublic,COALESCE(f.revision,0) AS revision,l.fields_json AS sourceFields FROM music_profiles p ${groupMusicNameJoins} WHERE p.group_id=? AND p.id=? AND ${groupMusicProfileActiveSQL()}`).get(context.groupId,profileId) as Omit<z.infer<typeof MusicFields>,'genderPublic'>&{genderPublic:number|null;sourceFields:string|null}|undefined;
  if(!row)throw withApiError(new DomainError('NO_PROFILE','請先保存成分，再編輯成分資料',404));
  if(row.genderPublic===null)return {profileId,revision:0,...legacyMusicFields(row.name,row.sourceFields??'{}')};return {profileId,name:row.name,note:row.note,noteAt:row.noteAt,gender:row.gender,genderPublic:!!row.genderPublic,revision:row.revision};
 });
}
export function ownGroupMusicFields(db:DB,context:GroupContext){const profile=getGroupProfile(db,context);if(!profile)throw withApiError(new DomainError('NO_PROFILE','請先保存成分，再編輯成分資料',404));return groupProfileFields(db,context,profile.id);}
export function ownGroupMusicContact(db:DB,context:GroupContext):z.infer<typeof MusicContact>{
 return withGroupTransaction(db,context,()=>{const profile=getGroupProfile(db,context);if(!profile)throw withApiError(new DomainError('NO_PROFILE','請先保存成分，再設定聯絡 QQ',404));
  return db.prepare("SELECT p.id AS profileId,COALESCE(c.contact_qq,'') AS contactQQ,COALESCE(c.source,'self_reported') AS source,COALESCE(c.revision,0) AS revision FROM music_profiles p LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND p.id=?").get(context.groupId,profile.id) as z.infer<typeof MusicContact>;
 });
}
