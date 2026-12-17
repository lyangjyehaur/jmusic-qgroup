import {withGroupTransaction,legacyMusicFields,type DB,type GroupContext} from '@qgroup/database';
import {jsonObjectFromEntries} from '../../../packages/runtime/src/strict-json';
import {requireContextAdmin} from './group-security';
import {groupMusicProfileActiveSQL,groupMusicNameSQL,groupMusicNameJoins} from './group-music-profile-data';
import {groupMusicSourceOrderSQL} from './group-music-match-data';
import type {FastifyRequest} from 'fastify';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
type Profile={id:string;user_id:string|null;legacy_key:string|null;consent:number|null;pin_hash:string|null;fields_json:string|null;created_at:string|null};
function profiles(db:DB,groupId:string){return db.prepare(`SELECT p.id,p.user_id,l.legacy_key,l.consent,l.pin_hash,l.fields_json,c.created_at FROM music_profiles p LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN music_profile_creation c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND ${groupMusicProfileActiveSQL()} ORDER BY ${groupMusicSourceOrderSQL('profile','p')}`).all(groupId) as Profile[];}
/** The current connection authorizes the export; history is a verified disposable image. */
export function exportGroupMusic(db:DB,context:GroupContext,history:DB=db){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);return exportScopedMusic(db,context.groupId,history);});
}
/** The original registrar checks account/rescue authority before this read. Its
 * immutable binding selects the namespace without creating a member authority. */
export function exportOriginalGroupMusic(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,history:DB=db){
 return db.transaction(()=>exportScopedMusic(db,originalAdministrationGroup(db,binding,request),history))();
}
function exportScopedMusic(db:DB,groupId:string,history:DB){
 const current=new Map(profiles(db,groupId).map(row=>[row.id,row]));
  const erasedKeys=new Set((db.prepare('SELECT legacy_key FROM music_legacy_erasures WHERE group_id=?').all(groupId) as {legacy_key:string}[]).map(row=>row.legacy_key)),erasedIds=new Set((db.prepare('SELECT id FROM music_profiles WHERE group_id=? AND erased_at IS NOT NULL').all(groupId) as {id:string}[]).map(row=>row.id));
  const rows=profiles(history,groupId).filter(row=>!erasedIds.has(row.id)&&!erasedKeys.has(row.legacy_key??row.id)),keyFor=new Map(rows.map(row=>[row.id,row.legacy_key??row.id])),creator=(key:string)=>erasedIds.has(key)||erasedKeys.has(key)?'':keyFor.get(key)??key;
  const entries=jsonObjectFromEntries((history.prepare(`SELECT e.id,e.name,e.kind,d.category,d.aliases_json,d.created_by,d.created_at_json,d.updated_at_json FROM music_entries e LEFT JOIN music_entry_details d ON d.group_id=e.group_id AND d.entry_id=e.id WHERE e.group_id=? ORDER BY ${groupMusicSourceOrderSQL('entry','e')}`).all(groupId) as {id:string;name:string;kind:string;category:string|null;aliases_json:string|null;created_by:string|null;created_at_json:string|null;updated_at_json:string|null}[]).map(row=>[row.id,{id:row.id,text:row.name,kind:row.kind,category:row.category??(row.kind==='main'?'领域':'其他'),aliases:JSON.parse(row.aliases_json??'[]'),createdBy:creator(row.created_by??''),createdAt:JSON.parse(row.created_at_json??'0'),updatedAt:JSON.parse(row.updated_at_json??'null')}]));
  const members=jsonObjectFromEntries(rows.map(row=>{
   const fields:Record<string,unknown>=row.fields_json===null?{}:JSON.parse(row.fields_json),live=current.get(row.id);
   const info=history.prepare(`SELECT ${groupMusicNameSQL} AS name,f.note,f.note_at AS noteAt,f.gender,f.gender_public AS genderPublic FROM music_profiles p ${groupMusicNameJoins} WHERE p.group_id=? AND p.id=?`).get(groupId,row.id) as {name:string;note:string|null;noteAt:number|null;gender:string|null;genderPublic:number|null};
   const effective=info.genderPublic===null?legacyMusicFields(info.name,row.fields_json??'{}'):{...info,genderPublic:!!info.genderPublic};
   const contact=live?db.prepare('SELECT contact_qq FROM music_profile_contacts WHERE group_id=? AND profile_id=?').get(groupId,row.id) as {contact_qq:string}|undefined:undefined,last=history.prepare('SELECT last_post_at FROM music_shout_authors WHERE group_id=? AND profile_id=?').get(groupId,row.id) as {last_post_at:number}|undefined;
   const selection=history.prepare('SELECT entry_id AS id,level FROM music_selections WHERE group_id=? AND profile_id=? ORDER BY position').all(groupId,row.id),legacy=history.prepare('SELECT created_entries_json FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(groupId,row.id) as {created_entries_json:string}|undefined,original:unknown=legacy?JSON.parse(legacy.created_entries_json):[];
   if(!Array.isArray(original)||original.some(id=>typeof id!=='string'))throw Error('Invalid group creation list');
   const recorded=history.prepare('SELECT entry_id AS id FROM music_entry_creations WHERE group_id=? AND profile_id=? ORDER BY position').all(groupId,row.id) as {id:string}[],native=history.prepare('SELECT e.id FROM music_entries e JOIN music_entry_details d ON d.group_id=e.group_id AND d.entry_id=e.id WHERE e.group_id=? AND d.created_by=? ORDER BY e.rowid').all(groupId,row.id) as {id:string}[];
   return [keyFor.get(row.id)!,{...fields,qq:keyFor.get(row.id),name:effective.name,consent:row.consent===null?true:!!row.consent,selection,created:[...new Set([...original as string[],...recorded.map(r=>r.id),...native.map(r=>r.id)])].filter(id=>Object.hasOwn(entries,id)),pinHash:live?.pin_hash??'',boardUserId:live?.user_id??'',contactQQ:contact?.contact_qq??'',note:effective.note,noteAt:effective.noteAt,gender:effective.gender,genderPublic:effective.genderPublic,...(row.created_at&&Number.isFinite(Date.parse(row.created_at))?{createdAt:Date.parse(row.created_at)/1000}:{}),...(last?{lastShoutAt:last.last_post_at}:{})}];
  }));
  const shouts:Record<string,unknown>[]=[],shoutHistory:Record<string,unknown>[]=[];
  for(const row of history.prepare('SELECT * FROM music_shouts WHERE group_id=? ORDER BY ordinal').all(groupId) as {id:string;profile_id:string|null;legacy_key:string;name:string;body:string;created_at:number;archived_at:number|null}[]){if(row.profile_id&&!keyFor.has(row.profile_id)||erasedKeys.has(row.legacy_key)||erasedIds.has(row.legacy_key))continue;const value={id:row.id,qq:row.profile_id?keyFor.get(row.profile_id)!:row.legacy_key,name:row.name,text:row.body,createdAt:row.created_at,...(row.archived_at===null?{}:{archivedAt:row.archived_at})};(row.archived_at===null?shouts:shoutHistory).push(value);}
  const trend=(history.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind IN ('trend','trend_sample') ORDER BY CASE kind WHEN 'trend' THEN 0 ELSE 1 END,position").all(groupId) as {payload_json:string}[]).map(row=>JSON.parse(row.payload_json));
  return {entries,members,settings:{},shouts,shoutHistory,trend};
}
