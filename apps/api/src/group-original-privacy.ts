import type {FastifyRequest} from 'fastify';
import {requireGroupMember,withGroupTransaction,type DB} from '@qgroup/database';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {originalPrivacyIdentityDigest} from '../../../packages/database/src/group-original-privacy-source';
import {AdminMusicErasurePreview,type AdminMusicProfile} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {sharedChecks,sharedRecords} from './privacy';
import type {PrivacyRequestRow} from './admin-privacy';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalGroupSource} from './group-original-source';
import {getGroupProfile} from './group-music-repository';
import {groupMusicNameSQL,groupMusicNameJoins,groupMusicProfileActiveSQL} from './group-music-profile-data';
import {hash} from './security';
import {withApiError} from './error-display';

const missing=()=>withApiError(new DomainError('PRIVACY_REQUEST_NOT_FOUND','刪除申請不存在',404));
function sources(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest){
 const groupId=originalAdministrationGroup(db,binding,request),source=originalGroupSource(db)!;
 const rows=db.prepare('SELECT x.request_id,x.user_id,x.created_at,x.identity_digest,p.id AS current_id,p.user_id AS current_user,p.created_at AS current_created FROM group_original_privacy_sources x LEFT JOIN privacy_requests p ON p.id=x.request_id WHERE x.group_id=? AND x.source_id=? ORDER BY x.rowid').all(groupId,source.sourceId) as {request_id:string;user_id:string;created_at:string;identity_digest:string;current_id:string|null;current_user:string|null;current_created:string|null}[];
 for(const row of rows)if(row.current_id!==row.request_id||row.current_user!==row.user_id||row.current_created!==row.created_at||row.identity_digest!==originalPrivacyIdentityDigest(source,{id:row.request_id,user_id:row.user_id,created_at:row.created_at}))throw Error('Original privacy source identity differs');
 return {groupId,source};
}
export function originalSharedRecords(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string){
 const groupId=originalAdministrationGroup(db,binding,request);
 const retained:Record<string,number>=Object.fromEntries(Object.entries(sharedChecks).flatMap(([table,columns])=>{
  const scoped=groupOwnedTables.includes(table as typeof groupOwnedTables[number]),count=(db.prepare('SELECT count(*) n FROM '+table+' WHERE '+(scoped?'group_id=? AND ':'')+'('+columns.map(column=>column+'=?').join(' OR ')+')').get(...(scoped?[groupId]:[]),...columns.map(()=>userId)) as {n:number}).n;return count?[[table,count]]:[];
 }));
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='activity_plans'").get()){
  const count=(db.prepare('SELECT count(*) n FROM activity_plans WHERE group_id=? AND owner_id=?').get(groupId,userId) as {n:number}).n;
  if(count)retained.activity_plans=count;
 }
 const legacy=(db.prepare("SELECT count(*) n FROM music_legacy_identity WHERE group_id=? AND table_name='link_audit' AND (json_extract(payload_json,'$.before_user_id')=? OR json_extract(payload_json,'$.after_user_id')=? OR json_extract(payload_json,'$.actor')=?)").get(groupId,userId,userId,'account:'+userId) as {n:number}).n;
 if(legacy)retained.music_ownership_history=legacy;
 const ownership=(db.prepare('SELECT count(*) n FROM music_ownership_history WHERE group_id=? AND (before_user_id=? OR after_user_id=? OR actor_ref=?)').get(groupId,userId,userId,'account:'+userId) as {n:number}).n;
 if(ownership)retained.music_ownership_history=(retained.music_ownership_history??0)+ownership;
 const pin=(db.prepare('SELECT count(*) n FROM music_pin_history WHERE group_id=? AND (user_id=? OR actor_ref=?)').get(groupId,userId,'account:'+userId) as {n:number}).n;if(pin)retained.music_pin_history=pin;
 return retained;
}
function project(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,row:PrivacyRequestRow){
 const review=db.prepare('SELECT note,status,updated_at FROM group_original_privacy_reviews WHERE request_id=? ORDER BY rowid DESC LIMIT 1').get(row.id) as Pick<PrivacyRequestRow,'note'|'status'|'updated_at'>|undefined;
 if(review)row={...row,...review};
 const shared=originalSharedRecords(db,binding,request,row.user_id);
 return {id:row.id,userId:row.user_id,status:Object.keys(shared).length?'shared_review':row.status,createdAt:row.created_at,updatedAt:row.updated_at,note:row.note,sharedRecords:shared,revision:hash('v2:privacy-review:'+JSON.stringify([row,shared]))};
}
export function originalPrivacyRequests(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,offset:number){
 const {groupId,source}=sources(db,binding,request),where='EXISTS(SELECT 1 FROM group_original_privacy_sources x WHERE x.request_id=p.id AND x.group_id=? AND x.source_id=?)';
 const total=(db.prepare('SELECT count(*) n FROM privacy_requests p WHERE '+where).get(groupId,source.sourceId) as {n:number}).n;
 const rows=db.prepare('SELECT p.* FROM privacy_requests p WHERE '+where+' ORDER BY p.created_at DESC,p.id LIMIT 20 OFFSET ?').all(groupId,source.sourceId,offset) as PrivacyRequestRow[];
 return {requests:rows.map(row=>project(db,binding,request,row)),total,offset,limit:20};
}
export function originalPrivacyEntry(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string){
 const {groupId,source}=sources(db,binding,request),row=db.prepare('SELECT p.* FROM privacy_requests p JOIN group_original_privacy_sources x ON x.request_id=p.id WHERE x.group_id=? AND x.source_id=? AND p.id=?').get(groupId,source.sourceId,id) as PrivacyRequestRow|undefined;
 if(!row)throw missing();return project(db,binding,request,row);
}
/** A group review cannot mark a global closure completed while other shared
 * records remain. It exposes only original-group record counts. */
export function originalPrivacyReviewStatus(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string){
 const current=originalPrivacyEntry(db,binding,request,id);return Object.keys(sharedRecords(db,current.userId)).length?'shared_review':'completed';
}
/** Signed account closure rows and their result remain immutable. Review
 * metadata has its own append-only history, committed with the original receipt. */
export function storeOriginalPrivacyReview(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,note:string,status:string,updatedAt:string,receiptScope:string,key:string,signature:string){
 const current=originalPrivacyEntry(db,binding,request,id);
 const authority=db.prepare("SELECT 1 FROM account_erasure_authorities WHERE user_id=? AND ('account:'||request_id=? OR request_id=?)").get(current.userId,id,id);
 if(!authority)return false;
 db.prepare('INSERT INTO group_original_privacy_reviews VALUES(?,?,?,?,?,?,?)').run(id,receiptScope,key,signature,note,status,updatedAt);
 const saved=db.prepare('SELECT note,status,updated_at,receipt_signature FROM group_original_privacy_reviews WHERE request_id=? AND receipt_scope=? AND request_key=?').get(id,receiptScope,key) as {note:string;status:string;updated_at:string;receipt_signature:string}|undefined;
 if(!saved||saved.note!==note||saved.status!==status||saved.updated_at!==updatedAt||saved.receipt_signature!==signature)throw Error('Original privacy review was not preserved');
 return true;
}
export function originalPrivacySummary(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string){
 const groupId=originalAdministrationGroup(db,binding,request),context=requireGroupMember(db,groupId,userId);
 return withGroupTransaction(db,context,()=>{const profile=getGroupProfile(db,context);return {profile:profile?{id:profile.id,revision:profile.revision,updatedAt:profile.updatedAt,selections:profile.selections}:null,activeEvents:(db.prepare("SELECT count(*) n FROM events WHERE group_id=? AND owner_id=? AND lifecycle NOT IN ('ended','cancelled') AND status!='deleted' AND archived_at IS NULL").get(groupId,userId) as {n:number}).n,activePolls:(db.prepare("SELECT count(*) n FROM time_polls WHERE group_id=? AND owner_id=? AND status IN ('open','closed')").get(groupId,userId) as {n:number}).n};});
}
type Profile=z.infer<typeof AdminMusicProfile>;
export function originalAdminMusicProfile(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,includeRetired=false):Profile{
 const groupId=originalAdministrationGroup(db,binding,request),row=db.prepare(`SELECT p.id,${groupMusicNameSQL} AS name,COALESCE(l.legacy_key,'') AS legacyKey,COALESCE(c.contact_qq,'') AS contactQQ,CASE WHEN l.pin_hash!='' THEN 1 ELSE 0 END AS hasPin,p.user_id AS userId,u.nickname,p.revision,CASE WHEN p.user_id IS NULL THEN 'unlinked' WHEN l.ownership_source='oauth' THEN 'oauth' WHEN l.ownership_source IN('prelink','prelinked','admin_prelinked') THEN 'prelinked' ELSE 'account' END AS status FROM music_profiles p ${groupMusicNameJoins} LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND p.id=? AND ${includeRetired?'p.erased_at IS NULL':groupMusicProfileActiveSQL()}`).get(groupId,id) as {id:string;name:string;legacyKey:string;contactQQ:string;hasPin:number;userId:string|null;nickname:string|null;revision:number;status:Profile['status']}|undefined;
 if(!row)throw withApiError(new DomainError('PROFILE_NOT_FOUND','成分不存在或已刪除',404));
 return {id:row.id,name:row.name,legacyKey:row.legacyKey,contactQQ:row.contactQQ,hasPin:!!row.hasPin,owner:row.userId?{id:row.userId,nickname:row.nickname??'未設定稱呼'}:null,revision:row.revision,status:row.status,selections:db.prepare('SELECT s.entry_id AS entryId,e.name,e.kind,s.level FROM music_selections s JOIN music_entries e ON e.group_id=s.group_id AND e.id=s.entry_id WHERE s.group_id=? AND s.profile_id=? ORDER BY s.position').all(groupId,row.id) as Profile['selections']};
}
const originalMusicColumns={music_profiles:'id,user_id,revision,updated_at,erased_at',music_legacy_profiles:'profile_id,legacy_key,name,consent,pin_hash,contact_qq,fields_json,created_entries_json,ownership_source',music_profile_fields:'profile_id,name,note,note_at,gender,gender_public,revision,updated_at',music_profile_contacts:'profile_id,contact_qq,source,revision,updated_at',music_selections:'profile_id,entry_id,level,position',music_entry_details:'entry_id,category,aliases_json,created_by,created_at_json,updated_at_json',music_entry_creations:'profile_id,entry_id,position',music_claim_intents:'id,current_token_hash,target_user_id,profile_id,profile_revision,pin_proof,input_digest,music_epoch,stage,attempt_id,app_id,subject,expires_at,created_at',music_legacy_identity:'table_name,row_number,payload_json',music_shouts:'id,profile_id,legacy_key,name,body,created_at,archived_at,ordinal',music_shout_authors:'profile_id,last_post_at',music_entries:'id,name,kind',music_documents:'kind,position,payload_json'};
export function originalMusicErasureScope(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id?:string){
 const groupId=originalAdministrationGroup(db,binding,request),profile=id?originalAdminMusicProfile(db,binding,request,id,true):null;
 const profiles=db.prepare('SELECT id,user_id AS userId FROM music_profiles WHERE group_id=? AND erased_at IS NULL'+(id?' AND id=?':'')+' ORDER BY id').all(groupId,...(id?[id]:[])) as {id:string;userId:string|null}[];
 const entries=id?[]:(db.prepare('SELECT id FROM music_entries WHERE group_id=? ORDER BY id').all(groupId) as {id:string}[]).map(row=>row.id);
 const mappings=id?[]:db.prepare("SELECT m.* FROM migration_map m WHERE m.source='music' AND m.entity_type IN ('shouts','shoutHistory','trend') AND EXISTS(SELECT 1 FROM group_original_music_map_sources x WHERE x.group_id=? AND x.source_id=? AND x.entity_type=m.entity_type AND x.source_row_id=m.source_id AND x.map_target_id=m.target_id AND x.map_payload_digest=m.payload_digest) ORDER BY m.rowid").all(groupId,originalGroupSource(db)!.sourceId);
 const revision=hash(JSON.stringify([id??null,...Object.entries(originalMusicColumns).map(([table,columns])=>db.prepare('SELECT '+columns+' FROM '+table+' WHERE group_id=? ORDER BY rowid').all(groupId)),...(id?[]:[mappings])]));
 const count=(table:string)=>(db.prepare('SELECT count(*) n FROM '+table+' WHERE group_id=?'+(id?' AND profile_id=?':'')).get(groupId,...(id?[id]:[])) as {n:number}).n;
 const historyRecords=id?0:(db.prepare("SELECT (SELECT count(*) FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory','trend','trend_sample'))+(SELECT count(*) FROM music_shout_authors WHERE group_id=?) n").get(groupId,groupId) as {n:number}).n;
 return {preview:AdminMusicErasurePreview.parse({command:id?'delete_profile':'reset_music',revision,profile:profile?{id:profile.id,name:profile.name,contactQQ:profile.contactQQ,ownerName:profile.owner?.nickname,ownerId:profile.owner?.id??null}:null,profiles:profiles.length,entries:id?(db.prepare('SELECT count(*) n FROM music_entry_details WHERE group_id=? AND (created_by=? OR created_by=?)').get(groupId,id,profile!.legacyKey||id) as {n:number}).n:entries.length,selections:count('music_selections'),shouts:count('music_shouts'),historyRecords}),profiles,entries};
}
