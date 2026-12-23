import {discoveryProfileSQL,discoverySnapshot,type DiscoveryAccess} from './group-discovery-access';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {MusicCatalog,MyMusicEntries,MusicEntryMembers} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {groupMusicNameSQL,groupMusicNameJoins} from './group-music-profile-data';
import {groupMusicSourceOrderSQL,requireGroupMusicProfile,groupMusicAvatars} from './group-music-match-data';
import {groupMusicEntryNames,lockedGroupMusicEntries} from './group-music-entry-documents';
import {entryCategories,musicCatalogRevision,serializeMusicCatalogEntry,musicTextOrder,type MusicCatalogRow} from './music-catalog-model';
import {musicTimestamp} from './music-stats';
import {withMusicAvatar} from './music-identity';
function member(context:GroupContext){if(context.authority!=='member')throw withApiError(new DomainError('NOT_FOUND','找不到詞條或沒有存取權限',404));}
export function groupMusicCatalogRows(db:DB,context:GroupContext,access?:DiscoveryAccess){
 return withGroupTransaction(db,context,()=>{if(!['member','catalog_public'].includes(context.authority))member(context);const names=groupMusicEntryNames(db,context);
  return (db.prepare(`SELECT e.*,COALESCE(d.category,CASE WHEN e.kind='main' THEN '领域' ELSE '其他' END) AS category,COALESCE(d.aliases_json,'[]') AS aliases_json,
  COALESCE(d.created_by,'') AS created_by,COALESCE(d.created_at_json,'0') AS created_at_json,COALESCE(d.updated_at_json,'null') AS updated_at_json,
  (SELECT count(*) FROM music_selections s JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id WHERE s.group_id=e.group_id AND s.entry_id=e.id AND ${discoveryProfileSQL(db,context,access)}) AS count
  FROM music_entries e LEFT JOIN music_entry_details d ON d.group_id=e.group_id AND d.entry_id=e.id WHERE e.group_id=? ORDER BY ${groupMusicSourceOrderSQL('entry','e')}`).all(context.groupId) as MusicCatalogRow[]).map(row=>({...row,...names.has(row.id)?{names:names.get(row.id)}:{}}));
 });
}
export function groupMusicCreatorLabels(db:DB,context:GroupContext,access?:DiscoveryAccess){
 return withGroupTransaction(db,context,()=>{if(context.authority!=='catalog_public')member(context);const names=new Map<string,string>([['admin','管理員']]);for(const row of db.prepare(`SELECT p.id,l.legacy_key,${groupMusicNameSQL} AS name FROM music_profiles p ${groupMusicNameJoins} WHERE p.group_id=? AND ${discoveryProfileSQL(db,context,access)}`).all(context.groupId) as {id:string;legacy_key:string|null;name:string}[]){names.set(row.id,row.name);if(row.legacy_key)names.set(row.legacy_key,row.name);}return names;});
}
export function groupMusicCatalog(db:DB,context:GroupContext,time:Date,options?:DiscoveryAccess){
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='catalog_public')member(context);
  const access=discoverySnapshot(db,context,options);
  const rows=groupMusicCatalogRows(db,context,access),labels=groupMusicCreatorLabels(db,context,access),entries=rows.map(row=>serializeMusicCatalogEntry(row,labels)).sort((a,b)=>b.count-a.count||musicTextOrder(a.name,b.name));
  const profiles=db.prepare(`SELECT l.fields_json IS NOT NULL AS has_legacy_fields,json_extract(l.fields_json,'$.createdAt') AS legacy_created_at,c.created_at FROM music_profiles p LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN music_profile_creation c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND ${discoveryProfileSQL(db,context,access)}`).all(context.groupId) as {has_legacy_fields:number;legacy_created_at:unknown;created_at:string|null}[],asOf=time.getTime()/1000,cutoff=asOf-86400;
  return MusicCatalog.parse({entries,categories:[...new Set(entries.map(e=>e.category))].sort(musicTextOrder),stats:{members:profiles.length,entries:rows.length,recentMembers24h:profiles.filter(p=>(p.has_legacy_fields?musicTimestamp(p.legacy_created_at):p.created_at?Date.parse(p.created_at)/1000:0)>cutoff).length,recentEntries24h:rows.filter(row=>musicTimestamp(JSON.parse(row.created_at_json))>cutoff).length,asOf}});
 });
}
export function groupMusicEntryOwnership(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{member(context);const profile=getGroupProfile(db,context),legacy=profile?db.prepare('SELECT legacy_key,created_entries_json FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(context.groupId,profile.id) as {legacy_key:string;created_entries_json:string}|undefined:undefined;return {profile,legacy,epoch:groupMusicEpoch(db,context)};});
}
export function groupMusicCreatedIds(db:DB,context:GroupContext,profileId:string){
 return withGroupTransaction(db,context,()=>{member(context);const legacy=db.prepare('SELECT created_entries_json FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(context.groupId,profileId) as {created_entries_json:string}|undefined,original:unknown=legacy?JSON.parse(legacy.created_entries_json):[];if(!Array.isArray(original)||original.some(id=>typeof id!=='string'))throw Error('Invalid group creation list');
  const recorded=db.prepare('SELECT entry_id FROM music_entry_creations WHERE group_id=? AND profile_id=? ORDER BY position').all(context.groupId,profileId) as {entry_id:string}[],native=db.prepare('SELECT e.id FROM music_entries e JOIN music_entry_details d ON d.group_id=e.group_id AND d.entry_id=e.id WHERE e.group_id=? AND d.created_by=? ORDER BY e.rowid').all(context.groupId,profileId) as {id:string}[];return [...new Set([...original as string[],...recorded.map(r=>r.entry_id),...native.map(r=>r.id)])];
 });
}
export function myGroupMusicEntries(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{const {profile,legacy,epoch}=groupMusicEntryOwnership(db,context),rows=groupMusicCatalogRows(db,context),labels=groupMusicCreatorLabels(db,context),locks=lockedGroupMusicEntries(db,context),owned=profile?rows.filter(e=>e.created_by===profile.id||(!!legacy&&e.created_by===legacy.legacy_key)):[],created=new Set(profile?groupMusicCreatedIds(db,context,profile.id):[]),counted=rows.filter(e=>created.has(e.id));
  return MyMusicEntries.parse({profileId:profile?.id??null,musicEpoch:epoch,entries:owned.map(e=>({...serializeMusicCatalogEntry(e,labels),revision:musicCatalogRevision(e),creatorLocked:locks.has(e.id)})),createdCounts:{main:counted.filter(e=>e.kind==='main').length,sub:counted.filter(e=>e.kind==='sub').length},limits:{main:2,sub:8},categories:entryCategories});
 });
}
export function groupMusicEntryMembers(db:DB,context:GroupContext,id:string,clientId?:string,access?:DiscoveryAccess){
 return withGroupTransaction(db,context,()=>{member(context);requireGroupMusicProfile(db,context);if(!db.prepare('SELECT 1 FROM music_entries WHERE group_id=? AND id=?').get(context.groupId,id))throw withApiError(new DomainError('ENTRY_NOT_FOUND','詞條不存在或已刪除',404));
  const members=db.prepare(`SELECT p.id,${groupMusicNameSQL} AS name,COALESCE(c.contact_qq,'') AS contactQQ,CASE WHEN c.contact_qq!='' THEN c.source ELSE '' END AS contactSource FROM music_profiles p ${groupMusicNameJoins} JOIN music_selections s ON s.group_id=p.group_id AND s.profile_id=p.id LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND s.entry_id=? AND ${discoveryProfileSQL(db,context,access)} ORDER BY ${groupMusicSourceOrderSQL('profile','p')}`).all(context.groupId,id) as {id:string;name:string;contactQQ:string;contactSource:'legacy'|'self_reported'|''}[];members.sort((a,b)=>musicTextOrder(a.name,b.name));const avatars=groupMusicAvatars(db,context,clientId);return MusicEntryMembers.parse({entryId:id,members:members.map(m=>withMusicAvatar(m,avatars))});
 });
}
