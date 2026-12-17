import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {ActivityDraftResult,ActivityLifecycleAction} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import type {Security} from './security';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalGroupSource} from './group-original-source';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';
import {originalActivityAccessMusicGate,originalActivityAccessEvent,originalActivityAccessScopes,requireOriginalActivityAccess} from './group-original-activity-access';
import {lifecycleOwnerActions} from './activity-lifecycle';

type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
type Domain='draft'|'management'|'lifecycle'|'registration';
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
/** Recovery never adopts, rewrites or replays a receipt. Its provenance is not authority. */
function frozenReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string){
 const groupId=originalAdministrationGroup(db,binding,request),source=originalGroupSource(db)!;
 const row=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(userId,key) as Receipt|undefined;
 if(!row)return;
 const proof=db.prepare('SELECT receipt_digest FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(groupId,source.sourceId,userId,key) as {receipt_digest:string}|undefined;
 const scope=db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(userId,key) as {scope_kind:string;group_id:string|null}|undefined;
 const saved=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key) as Receipt|undefined;
 if(proof){
  if(proof.receipt_digest!==legacyReceiptDigest(row)||!scope||scope.scope_kind==='group'&&scope.group_id!==groupId||scope.scope_kind!=='group'&&scope.scope_kind!=='unresolved'||saved&&JSON.stringify(saved)!==JSON.stringify(row))throw unavailable();
 }else if(scope?.scope_kind!=='group'||scope.group_id!==groupId||!saved||JSON.stringify(saved)!==JSON.stringify(row))return;
 return row;
}
/** Native operation metadata lets the retained recovery URL locate a new group receipt.
 * The stored signature and response bytes remain untouched. This is not write parity. */
function nativeReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,domain:Domain){
 const groupId=originalAdministrationGroup(db,binding,request);
 const row=db.prepare(`SELECT r.response_json,o.event_id,o.operation,o.person_id,o.action FROM group_request_results r
  JOIN group_activity_operations o ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key
  WHERE r.group_id=? AND r.user_id=? AND r.request_key=?`).get(groupId,userId,key) as {response_json:string;event_id:string;operation:string;person_id:string|null;action:string|null}|undefined;
 if(!row)return;
 const belongs=domain==='draft'?['create','draft','publish','remove'].includes(row.operation):domain==='management'?['arrangement','consent'].includes(row.operation):row.operation===domain;
 if(!belongs)return;
 return row;
}
export const originalActivityResultOptions=(db:DB,security:Security,binding:OriginalAdministrationBinding)=>({onRequest:binding.onRequest,preHandler:async(request:FastifyRequest)=>{originalActivityAccessMusicGate(db,binding,security,request);}});
export function readOriginalActivityResult(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,domain:Domain,userId:string,key:string){
 function scopes(request:FastifyRequest,id:string,userId:string){const event=originalActivityAccessEvent(db,binding,request,id);return event?originalActivityAccessScopes(db,binding,request,event,userId):new Set<string>();}
 function registration(request:FastifyRequest,id:string,userId:string,personId?:string,action?:string){
  requireOriginalActivityAccess(db,binding,request,id,userId);
  if(personId){
   const person=db.prepare('SELECT a.manager_id FROM attendees a JOIN users m ON m.id=a.manager_id WHERE a.group_id=? AND a.event_id=? AND a.id=?').get(originalAdministrationGroup(db,binding,request),id,personId) as {manager_id:string}|undefined;
   if(!person)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這條報名不存在或已退出',404));
   if(person.manager_id!==userId&&!scopes(request,id,userId).has('roster'))throw withApiError(new DomainError('ROSTER_PERMISSION','只能管理本人或由你代報的人員',403));
  }
  if((action==='approve'||action==='reject')&&!scopes(request,id,userId).has('roster'))throw withApiError(new DomainError('ROSTER_PERMISSION','沒有退出審核權限',403));
 }
 function management(request:FastifyRequest,id:string,userId:string,kind:string,personId?:string){
  requireOriginalActivityAccess(db,binding,request,id,userId);
  if(kind==='arrangement'){
   if(!scopes(request,id,userId).has('schedule'))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
  }else{
   const person=db.prepare("SELECT manager_id FROM attendees WHERE group_id=? AND event_id=? AND id=? AND status IN ('confirmed','waiting','tentative')").get(originalAdministrationGroup(db,binding,request),id,personId) as {manager_id:string}|undefined;
   if(!person)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這位參加者不在有效名單中',404));
   if(person.manager_id!==userId)throw withApiError(new DomainError('CONSENT_PERMISSION','只能確認本人或自己代報人員的安排',403));
  }
 }
 function lifecycle(request:FastifyRequest,id:string,userId:string,action:unknown){
  const value=ActivityLifecycleAction.parse(action),event=originalActivityAccessEvent(db,binding,request,id),authority=scopes(request,id,userId);
  if(event?.status==='deleted'&&authority.has('owner')&&value==='remove')return;
  requireOriginalActivityAccess(db,binding,request,id,userId);
  if(!authority.has(lifecycleOwnerActions.has(value)?'owner':'schedule'))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
 }

  const row=frozenReceipt(db,binding,request,userId,key),native=row?undefined:nativeReceipt(db,binding,request,userId,key,domain);
  if(row&&!row.signature.startsWith('activity-'+domain+':')||!row&&!native)return {state:'not_found' as const};
  if(domain==='draft'){
   const parsed=z.object({id:z.string(),revision:z.number().int(),removed:z.boolean()}).strict().safeParse(JSON.parse((row??native)!.response_json));
   if(!parsed.success)return {state:'not_found' as const};
   if(native&&native.event_id!==parsed.data.id)throw Error('Invalid activity receipt');
   if(!originalActivityAccessEvent(db,binding,request,parsed.data.id)||!scopes(request,parsed.data.id,userId).size)throw withApiError(new DomainError('NOT_FOUND','找不到這個操作結果',404));
   return {state:'completed' as const,result:parsed.data};
  }
  // Original management rejects unknown kinds before decoding the stored result.
  const parts=row?.signature.split(':'),kind=domain==='management'?(parts?.[1]??native!.operation):undefined;
  if(domain==='management'&&kind!=='arrangement'&&kind!=='consent')return {state:'not_found' as const};
  const result=ActivityDraftResult.parse(JSON.parse((row??native)!.response_json)),encodedId=parts?.[domain==='management'?2:1],id=native?.event_id??decodeURIComponent(encodedId!);
  if(id!==result.id)throw Error(domain==='lifecycle'?'Invalid lifecycle receipt':domain==='registration'?'Invalid registration receipt':'Invalid activity receipt');
  if(domain==='management')management(request,result.id,userId,kind!,kind==='consent'?(native?.person_id??decodeURIComponent(parts![3]!)):undefined);
  else if(domain==='lifecycle')lifecycle(request,result.id,userId,parts?.[2]??native?.action);
  else registration(request,result.id,userId,native?.person_id??(parts?.[2]?decodeURIComponent(parts[2]):undefined),parts?.[3]??native?.action??undefined);
  return {state:'completed' as const,result};

}
