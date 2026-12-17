import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {MusicEntryNames} from '@qgroup/contracts';
import {DomainError,type MusicNames} from '@qgroup/domain';
import {withApiError} from './error-display';

function member(context:GroupContext){if(context.authority!=='member')throw withApiError(new DomainError('NOT_FOUND','找不到詞條或沒有存取權限',404));}
function lockAuthority(context:GroupContext){if(context.authority!=='erasure')member(context);}
export function groupMusicEntryNames(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{if(!['member','catalog_public'].includes(context.authority))member(context);const result=new Map<string,MusicNames>();
  for(const row of db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind='entry_names' ORDER BY position").all(context.groupId) as {payload_json:string}[]){const raw=JSON.parse(row.payload_json) as {entryId:string;names:unknown};if(typeof raw.entryId!=='string'||result.has(raw.entryId))throw Error('Invalid group entry name document');result.set(raw.entryId,MusicEntryNames.parse(raw.names));}return result;
 });
}
export function removeGroupMusicEntryDocuments(db:DB,context:GroupContext,id:string){
 return withGroupTransaction(db,context,()=>{member(context);db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('entry_names','entry_lock') AND json_extract(payload_json,'$.entryId')=?").run(context.groupId,id);},true);
}
export function saveGroupMusicEntryNames(db:DB,context:GroupContext,id:string,names:MusicNames){
 return withGroupTransaction(db,context,()=>{member(context);if(!db.prepare('SELECT 1 FROM music_entries WHERE group_id=? AND id=?').get(context.groupId,id))throw withApiError(new DomainError('ENTRY_NOT_FOUND','詞條不存在或已刪除',404));
  if(names.aliases.length>32)throw withApiError(new DomainError('ENTRY_ALIAS_LIMIT','其他別名最多 32 項；請先整理別名再保存或合併'));MusicEntryNames.parse(names);const payload=JSON.stringify({entryId:id,names}),existing=db.prepare("SELECT position FROM music_documents WHERE group_id=? AND kind='entry_names' AND json_extract(payload_json,'$.entryId')=?").get(context.groupId,id) as {position:number}|undefined;
  if(existing)db.prepare("UPDATE music_documents SET payload_json=? WHERE group_id=? AND kind='entry_names' AND position=?").run(payload,context.groupId,existing.position);
  else{const maximum=(db.prepare("SELECT max(position) AS n FROM music_documents WHERE group_id=? AND kind='entry_names'").get(context.groupId) as {n:number|null}).n??-1;if(!Number.isSafeInteger(maximum)||maximum>=Number.MAX_SAFE_INTEGER)throw Error('Group entry name positions exhausted');db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'entry_names',?,?)").run(context.groupId,maximum+1,payload);}
 },true);
}
export function lockGroupMusicEntry(db:DB,context:GroupContext,id:string){
 return withGroupTransaction(db,context,()=>{member(context);if(!db.prepare('SELECT 1 FROM music_entries WHERE group_id=? AND id=?').get(context.groupId,id))throw withApiError(new DomainError('ENTRY_NOT_FOUND','詞條不存在或已刪除',404));
  if(db.prepare("SELECT 1 FROM music_documents WHERE group_id=? AND kind='entry_lock' AND json_extract(payload_json,'$.entryId')=?").get(context.groupId,id))return;
  const maximum=(db.prepare("SELECT max(position) AS n FROM music_documents WHERE group_id=? AND kind='entry_lock'").get(context.groupId) as {n:number|null}).n??-1;if(!Number.isSafeInteger(maximum)||maximum>=Number.MAX_SAFE_INTEGER)throw Error('Group lock positions exhausted');db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'entry_lock',?,?)").run(context.groupId,maximum+1,JSON.stringify({entryId:id}));
 },true);
}
const evidence=`WITH s AS (
 SELECT group_id,profile_id,entry_id FROM music_selections WHERE group_id=?
 UNION SELECT a.group_id,a.profile_id,json_extract(j.value,'$.entryId') FROM music_profile_audit a,json_each(a.before_json,'$.selections') j WHERE a.group_id=?
 UNION SELECT a.group_id,a.profile_id,json_extract(j.value,'$.entryId') FROM music_profile_audit a,json_each(a.after_json,'$.selections') j WHERE a.group_id=?
) SELECT DISTINCT s.entry_id AS id FROM s JOIN music_entry_details d ON d.group_id=s.group_id AND d.entry_id=s.entry_id
 LEFT JOIN music_legacy_profiles l ON l.group_id=s.group_id AND l.profile_id=s.profile_id
 WHERE d.created_by NOT IN ('','admin') AND d.created_by<>s.profile_id AND d.created_by<>COALESCE(l.legacy_key,'')`;
export function lockedGroupMusicEntries(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{lockAuthority(context);const rows=db.prepare(evidence).all(context.groupId,context.groupId,context.groupId) as {id:string}[];
  const retained=db.prepare("SELECT json_extract(payload_json,'$.entryId') AS id FROM music_documents WHERE group_id=? AND kind='entry_lock'").all(context.groupId) as {id:string}[];return new Set([...retained,...rows].map(row=>row.id));
 });
}
/** Materialize anonymous evidence before selections or profile history can be removed. */
export function retainGroupMusicEntryLocks(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{lockAuthority(context);for(const id of lockedGroupMusicEntries(db,context)){
  if(db.prepare("SELECT 1 FROM music_documents WHERE group_id=? AND kind='entry_lock' AND json_extract(payload_json,'$.entryId')=?").get(context.groupId,id))continue;
  const maximum=(db.prepare("SELECT max(position) AS n FROM music_documents WHERE group_id=? AND kind='entry_lock'").get(context.groupId) as {n:number|null}).n??-1;if(!Number.isSafeInteger(maximum)||maximum>=Number.MAX_SAFE_INTEGER)throw Error('Group lock positions exhausted');
  db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'entry_lock',?,?)").run(context.groupId,maximum+1,JSON.stringify({entryId:id}));
 }},true);
}
