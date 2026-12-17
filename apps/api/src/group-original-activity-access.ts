import type {FastifyRequest} from 'fastify';
import {requireActivityInvitationGroup,withGroupTransaction,type DB} from '@qgroup/database';
import {ActivityAccessResult} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalGroupSource} from './group-original-source';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';
import type {EventRow} from './activity-arrangements';
import type {Security} from './security';

type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
function group(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest){
 const id=originalAdministrationGroup(db,binding,request);
 if(!db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(id))throw withApiError(new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404));
 return id;
}
/** The retained music gate ran before path/body parsing, including token previews. */
export function originalActivityAccessMusicGate(db:DB,binding:OriginalAdministrationBinding,security:Security,request:FastifyRequest){
 const groupId=group(db,binding,request),setting=db.prepare("SELECT after_value FROM admin_audit WHERE group_id=? AND action='music_access_required' ORDER BY id DESC LIMIT 1").get(groupId) as {after_value:number}|undefined;
 if(setting?.after_value!==1)return;
 const user=security.scopedMember(request);
 const saved=db.prepare('SELECT 1 FROM music_profiles p WHERE p.group_id=? AND p.user_id=? AND p.erased_at IS NULL AND EXISTS(SELECT 1 FROM music_selections s WHERE s.group_id=p.group_id AND s.profile_id=p.id)').get(groupId,user.id);
 if(!saved)throw withApiError(new DomainError('MUSIC_ACCESS_REQUIRED','請先填寫並保存至少一個成分詞條，再查看活動或報名。',403));
}
/** A retained URL has one immutable namespace, including anonymous tokens. */
export function originalActivityAccessEvent(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string){
 return db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(group(db,binding,request),id) as (EventRow&{invite_token:string|null})|undefined;
}
export function originalActivityAccessScopes(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:Pick<EventRow,'id'|'owner_id'>,userId:string){
 const groupId=group(db,binding,request);
 const admin=db.prepare("SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=? AND role='admin' AND status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=?)").get(groupId,userId,userId);
 if(event.owner_id===userId||admin)return new Set(['owner','schedule','roster','attendance','settlement']);
 const row=db.prepare('SELECT permissions_json FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').get(groupId,event.id,userId) as {permissions_json:string}|undefined;
 const scopes:unknown=row?JSON.parse(row.permissions_json):[];
 if(!Array.isArray(scopes)||scopes.some(scope=>typeof scope!=='string'))throw Error('Invalid stored event scopes');
 return new Set(scopes as string[]);
}
export function requireOriginalActivityAccess(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,userId:string|null){
 const event=originalActivityAccessEvent(db,binding,request,id),missing=()=>withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));
 if(!event||event.status==='deleted')throw missing();
 let allowed=event.visibility==='public'||!!userId&&originalActivityAccessScopes(db,binding,request,event,userId).has('owner');
 if(event.lifecycle==='draft')allowed=!!userId&&originalActivityAccessScopes(db,binding,request,event,userId).size>0;
 else if(!allowed&&userId)allowed=!!db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').get(group(db,binding,request),id,userId);
 if(!allowed)throw missing();
 return event;
}
export function readOriginalActivityAccessReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,userId:string,key:string,signature:string){
 const groupId=group(db,binding,request),source=originalGroupSource(db)!;
 const old=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(userId,key) as Receipt|undefined;
 const saved=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key) as Receipt|undefined;
 if(old&&old.signature!==signature||saved&&saved.signature!==signature)throw conflict();
 if(!old){if(saved)throw unavailable();return undefined;}
 if(old.response_status!==200||saved&&JSON.stringify(saved)!==JSON.stringify(old))throw unavailable();
 const proof=db.prepare('SELECT receipt_digest FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(groupId,source.sourceId,userId,key) as {receipt_digest:string}|undefined;
 const scope=db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(userId,key) as {scope_kind:string;group_id:string|null}|undefined;
 if(proof){
  if(proof.receipt_digest!==legacyReceiptDigest(old)||!scope||saved&&(scope.scope_kind!=='group'||scope.group_id!==groupId)||!saved&&scope.scope_kind!=='unresolved')throw unavailable();
 }else if(!saved||scope?.scope_kind!=='group'||scope.group_id!==groupId)throw unavailable();
 const raw=ActivityAccessResult.strict().safeParse(JSON.parse(old.response_json));
 if(!raw.success||raw.data.id!==id||raw.data.granted!==true)throw unavailable();
 return old;
}
/** Called after the original receipt's current activity-access check. */
export function adoptOriginalActivityAccessReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,receipt:Receipt){
 const groupId=group(db,binding,request);
 if(db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,receipt.user_id,receipt.request_key))return;
 const inserted=db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
 if(inserted.changes!==1)throw unavailable();
 const changed=db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(groupId,receipt.user_id,receipt.request_key);
 if(changed.changes!==1)throw unavailable();
}
export function grantOriginalActivityAccess(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,token:string,userId:string,stamp:string,now:()=>Date){
 const groupId=group(db,binding,request),context=requireActivityInvitationGroup(db,groupId,id,token,'access_accept',userId,now);
 withGroupTransaction(db,context,()=>{
  db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,id,userId,stamp);
  if(!db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').get(groupId,id,userId))throw unavailable();
 },true);
}
export function recordOriginalActivityAccessReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,value:{id:string;granted:boolean},stamp:string){
 const groupId=group(db,binding,request),json=JSON.stringify(value);
 if(db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes!==1)throw unavailable();
}
