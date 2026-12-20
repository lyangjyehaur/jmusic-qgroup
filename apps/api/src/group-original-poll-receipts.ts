import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {readOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';

type Operation='create'|'vote'|'manage';
type Receipt=NonNullable<ReturnType<typeof readOriginalActivityCommandReceipt>>;
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
function link(db:DB,groupId:string,userId:string,key:string,id:string,operation:Operation,action:string|null,insert:boolean){
 if(!db.prepare('SELECT 1 FROM time_polls WHERE group_id=? AND id=?').get(groupId,id))throw unavailable();
 const expected={poll_id:id,operation,action};
 const read=()=>db.prepare('SELECT poll_id,operation,action FROM group_poll_operations WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key);
 if(!read()){
  if(!insert||db.prepare('INSERT INTO group_poll_operations VALUES(?,?,?,?,?,?)').run(groupId,userId,key,id,operation,action).changes!==1)throw unavailable();
 }
 if(JSON.stringify(read())!==JSON.stringify(expected))throw unavailable();
}
/** Original authorization and result decoding happen first; this adds no group membership requirement. */
export function adoptOriginalPollCommandReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,receipt:Receipt,id:string,operation:Operation,action:string|null=null){
 if(!db.inTransaction)throw Error('Original poll receipt adoption requires a transaction');
 const groupId=originalAdministrationGroup(db,binding,request);
 readOriginalActivityCommandReceipt(db,binding,request,receipt.user_id,receipt.request_key,receipt.signature);
 const saved=db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,receipt.user_id,receipt.request_key);
 if(!saved){
  if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at).changes!==1||
   db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved' AND group_id IS NULL").run(groupId,receipt.user_id,receipt.request_key).changes!==1)throw unavailable();
 }
 const proof=db.prepare('SELECT 1 FROM group_legacy_request_sources WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,receipt.user_id,receipt.request_key);
 link(db,groupId,receipt.user_id,receipt.request_key,id,operation,action,!saved||!!proof);
 readOriginalActivityCommandReceipt(db,binding,request,receipt.user_id,receipt.request_key,receipt.signature);
}
export function recordOriginalPollCommandReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,result:unknown,stamp:string,id:string,operation:Operation,action:string|null=null,status=200){
 if(!db.inTransaction)throw Error('Original poll receipt write requires a transaction');
 const groupId=originalAdministrationGroup(db,binding,request),json=JSON.stringify(result);
 for(const changes of [db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,json,status,stamp).changes,
  db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,json,status,stamp).changes,
  db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes])if(changes!==1)throw unavailable();
 link(db,groupId,userId,key,id,operation,action,true);
 const receipt=readOriginalActivityCommandReceipt(db,binding,request,userId,key,signature);
 if(!receipt||receipt.response_json!==json||receipt.response_status!==status||receipt.created_at!==stamp)throw unavailable();
}
