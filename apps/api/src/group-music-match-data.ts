import {discoveryProfileSQL,discoverySnapshot,type DiscoveryAccess} from './group-discovery-access';
import {withGroupTransaction,legacyMusicFields,type DB,type GroupContext} from '@qgroup/database';
import {DomainError,musicMatches,type MatchEntry} from '@qgroup/domain';
import {withApiError} from './error-display';
import {safeAvatar} from './qq-provider';
import {groupMusicNameSQL,groupMusicNameJoins,groupMusicProfileVisibleSQL} from './group-music-profile-data';
import {getGroupProfile} from './group-music-repository';
import type {MusicMatchData} from './music-match-data';

export function groupMusicSourceOrderSQL(kind:'profile'|'entry',alias:'p'|'e'){
 return `CASE WHEN EXISTS(SELECT 1 FROM music_documents d WHERE d.group_id=${alias}.group_id AND d.kind='source_rebase')
  THEN COALESCE((SELECT d.position FROM music_documents d WHERE d.group_id=${alias}.group_id AND d.kind='${kind}_source' AND json_extract(d.payload_json,'$.${kind}Id')=${alias}.id),9223372036854775807)
  ELSE ${alias}.rowid END,${alias}.rowid`;
}
export function requireGroupMusicProfile(db:DB,context:GroupContext){
 const profile=getGroupProfile(db,context);if(!profile)throw withApiError(new DomainError('MUSIC_PROFILE_REQUIRED','請先保存成分，再查看同好成分',403));return profile;
}
/** All records, prevalence counts and source-order documents are selected inside this group. */
export function groupMusicMatchData(db:DB,context:GroupContext,options?:DiscoveryAccess):MusicMatchData{
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='member')throw withApiError(new DomainError('NOT_FOUND','找不到成分或沒有存取權限',404));
  const access=discoverySnapshot(db,context,options);
  const entries=db.prepare(`SELECT e.id,e.name,e.kind,count(p.id) AS count FROM music_entries e
   LEFT JOIN music_selections s ON s.group_id=e.group_id AND s.entry_id=e.id LEFT JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id AND ${discoveryProfileSQL(db,context,access)}
   WHERE e.group_id=? GROUP BY e.id ORDER BY ${groupMusicSourceOrderSQL('entry','e')}`).all(context.groupId) as MatchEntry[];
  const raw=db.prepare(`SELECT p.id,${groupMusicNameSQL} AS name,COALESCE(c.contact_qq,'') AS contactQQ,CASE WHEN c.contact_qq!='' THEN c.source ELSE '' END AS contactSource,
   f.note,f.gender,f.gender_public AS genderPublic,l.fields_json AS sourceFields FROM music_profiles p ${groupMusicNameJoins}
   LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND ${discoveryProfileSQL(db,context,access)} ORDER BY ${groupMusicSourceOrderSQL('profile','p')}`).all(context.groupId) as
   {id:string;name:string;contactQQ:string;contactSource:'legacy'|'self_reported'|'';note:string|null;gender:string|null;genderPublic:number|null;sourceFields:string|null}[];
  const selections=new Map<string,{entryId:string;level:number}[]>();
  for(const row of db.prepare(`SELECT s.profile_id,s.entry_id,s.level FROM music_selections s JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id
   WHERE s.group_id=? AND ${discoveryProfileSQL(db,context,access)} ORDER BY ${groupMusicSourceOrderSQL('profile','p')},s.position`).all(context.groupId) as {profile_id:string;entry_id:string;level:number}[]){const list=selections.get(row.profile_id)??[];list.push({entryId:row.entry_id,level:row.level});selections.set(row.profile_id,list);}
  return {entries,members:raw.map(row=>{const fields=row.genderPublic===null?legacyMusicFields(row.name,row.sourceFields??'{}'):{note:row.note!,gender:row.gender!,genderPublic:!!row.genderPublic};return {id:row.id,name:row.name,contactQQ:row.contactQQ,contactSource:row.contactSource,note:fields.note,ownerGender:fields.gender,gender:fields.genderPublic?fields.gender:'',selections:selections.get(row.id)??[]};})};
 });
}
export function resolveGroupMusicProfileId(db:DB,context:GroupContext,query:string,access?:DiscoveryAccess){
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='member')throw withApiError(new DomainError('NOT_FOUND','找不到成分或沒有存取權限',404));
  const row=db.prepare(`SELECT p.id FROM music_profiles p LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id
   LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND ${discoveryProfileSQL(db,context,access)} AND (p.id=? OR l.legacy_key=? OR (c.contact_qq!='' AND c.contact_qq=?))
   ORDER BY CASE WHEN p.id=? THEN 0 ELSE 1 END LIMIT 1`).get(context.groupId,query,query,query,query) as {id:string}|undefined;
  if(!row)throw withApiError(new DomainError('NOT_FOUND','找不到這份成分，請核對 QQ',404));return row.id;
 });
}
export function groupMusicNoteAllowed(db:DB,context:GroupContext,otherId:string){
 return withGroupTransaction(db,context,()=>{const owned=getGroupProfile(db,context);if(!owned)return false;if(owned.id===otherId)return true;const data=groupMusicMatchData(db,context),me=data.members.find(member=>member.id===owned.id)!;return musicMatches(me,data.members,data.entries).matches[0]?.member.id===otherId;});
}
export function groupMusicAvatars(db:DB,context:GroupContext,clientId?:string){
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='member')throw withApiError(new DomainError('NOT_FOUND','找不到成分或沒有存取權限',404));if(!clientId)return new Map<string,string>();
  const rows=db.prepare(`SELECT p.id,ep.avatar_url FROM music_profiles p JOIN external_identities ei ON ei.user_id=p.user_id AND ei.provider='qq' AND ei.client_id=?
   JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id WHERE p.group_id=? AND ${groupMusicProfileVisibleSQL()}`).all(clientId,context.groupId) as {id:string;avatar_url:string}[];
  return new Map(rows.flatMap(row=>{const url=safeAvatar(row.avatar_url??'');return url?[[row.id,url] as const]:[];}));
 });
}
