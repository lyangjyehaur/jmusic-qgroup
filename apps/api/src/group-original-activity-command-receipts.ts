import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalGroupSource} from './group-original-source';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';
import type {GroupActivityOperation,GroupActivityOperationDetail} from './group-activity-results';

type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
type Link={event_id:string;operation:string;person_id:string|null;action:string|null};
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
const same=(a:Receipt,b:Receipt)=>JSON.stringify(a)===JSON.stringify(b);
const read=(db:DB,userId:string,key:string)=>db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(userId,key) as Receipt|undefined;
const readGroup=(db:DB,groupId:string,userId:string,key:string)=>db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key) as Receipt|undefined;
const scope=(db:DB,userId:string,key:string)=>db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(userId,key) as {scope_kind:string;group_id:string|null}|undefined;

/** Called at the original handler's receipt position, after its current authorization.
 * A source digest proves bytes; it never grants access or re-executes business work. */
export function readOriginalActivityCommandReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string){
 const groupId=originalAdministrationGroup(db,binding,request),source=originalGroupSource(db)!;
 const old=read(db,userId,key),saved=readGroup(db,groupId,userId,key);
 if(old&&old.signature!==signature||saved&&saved.signature!==signature)throw conflict();
 if(!old){if(saved||scope(db,userId,key))throw unavailable();return;}
 if(saved&&!same(old,saved))throw unavailable();
 const proof=db.prepare('SELECT receipt_digest FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(groupId,source.sourceId,userId,key) as {receipt_digest:string}|undefined;
 const ownership=scope(db,userId,key);
 if(proof){
  if(proof.receipt_digest!==legacyReceiptDigest(old)||!ownership||
   (saved?ownership.scope_kind!=='group'||ownership.group_id!==groupId:ownership.scope_kind!=='unresolved'||ownership.group_id!==null))throw unavailable();
 }else if(!saved||ownership?.scope_kind!=='group'||ownership.group_id!==groupId)throw unavailable();
 return old;
}

function link(db:DB,groupId:string,userId:string,key:string,eventId:string,operation:GroupActivityOperation,detail:GroupActivityOperationDetail,mayInsert:boolean,acceptMigratedDraft=false){
 if(!db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(groupId,eventId))throw unavailable();
 const expected:Link={event_id:eventId,operation,person_id:detail.personId??null,action:detail.action??null};
 const prior=db.prepare('SELECT event_id,operation,person_id,action FROM group_activity_operations WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key) as Link|undefined;
 if(prior){
  // Migration cannot recover an opaque draft signature's particular command.
  // Keep that immutable source linkage; only its frozen original receipt can qualify.
  if(acceptMigratedDraft&&prior.event_id===eventId&&prior.operation==='legacy_draft'&&prior.person_id===null&&prior.action===null&&
   ['create','draft','publish','remove'].includes(operation)&&expected.person_id===null&&expected.action===null)return;
  if(JSON.stringify(prior)!==JSON.stringify(expected))throw unavailable();return;
 }
 if(!mayInsert||db.prepare('INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation,person_id,action) VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,eventId,operation,expected.person_id,expected.action).changes!==1)throw unavailable();
 const saved=db.prepare('SELECT event_id,operation,person_id,action FROM group_activity_operations WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key);
 if(JSON.stringify(saved)!==JSON.stringify(expected))throw unavailable();
}

/** The caller must keep adoption, linkage and its business write in one IMMEDIATE transaction. */
export function adoptOriginalActivityCommandReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,receipt:Receipt,eventId:string,operation:GroupActivityOperation,detail:GroupActivityOperationDetail={},acceptMigratedDraft=false){
 const groupId=originalAdministrationGroup(db,binding,request),saved=readGroup(db,groupId,receipt.user_id,receipt.request_key);
 if(!saved){
  if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at).changes!==1)throw unavailable();
  if(db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved' AND group_id IS NULL").run(groupId,receipt.user_id,receipt.request_key).changes!==1)throw unavailable();
 }
 const proof=db.prepare('SELECT 1 FROM group_legacy_request_sources WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,receipt.user_id,receipt.request_key);
 link(db,groupId,receipt.user_id,receipt.request_key,eventId,operation,detail,!saved||!!proof,acceptMigratedDraft&&!!proof&&receipt.signature.startsWith('activity-draft:'));
 const current=readGroup(db,groupId,receipt.user_id,receipt.request_key),ownership=scope(db,receipt.user_id,receipt.request_key);
 if(!current||!same(current,receipt)||ownership?.scope_kind!=='group'||ownership.group_id!==groupId)throw unavailable();
}

export function recordOriginalActivityCommandReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,result:unknown,stamp:string,eventId:string,operation:GroupActivityOperation,detail:GroupActivityOperationDetail={},status=200){
 const groupId=originalAdministrationGroup(db,binding,request),receipt:Receipt={user_id:userId,request_key:key,signature,response_json:JSON.stringify(result),response_status:status,created_at:stamp};
 if(db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,receipt.response_json,status,stamp).changes!==1)throw unavailable();
 if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,receipt.response_json,status,stamp).changes!==1)throw unavailable();
 if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes!==1)throw unavailable();
 link(db,groupId,userId,key,eventId,operation,detail,true);
 const current=read(db,userId,key),saved=readGroup(db,groupId,userId,key),ownership=scope(db,userId,key);
 if(!current||!saved||!same(current,receipt)||!same(saved,receipt)||ownership?.scope_kind!=='group'||ownership.group_id!==groupId)throw unavailable();
}
