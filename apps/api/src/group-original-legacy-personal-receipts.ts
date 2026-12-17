import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalGroupSource} from './group-original-source';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';

type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
type Ownership={scope_kind:string;group_id:string|null};
export type OriginalPersonalReceiptKind='profile'|'notifications'|'code-create'|'code-archive';
const columns='user_id,request_key,signature,response_json,response_status,created_at';
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
const same=(a:Receipt,b:Receipt)=>JSON.stringify(a)===JSON.stringify(b);
const groupKind=(kind:OriginalPersonalReceiptKind)=>kind==='profile'||kind==='notifications';

/** Call after the retained handler's account authorization and original result
 * validation. Frozen provenance confirms completion without adoption or replay. */
export function readOriginalPersonalReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,kind:OriginalPersonalReceiptKind){
 const groupId=originalAdministrationGroup(db,binding,request),source=originalGroupSource(db)!;
 const old=db.prepare('SELECT '+columns+' FROM request_results WHERE user_id=? AND request_key=?').get(userId,key) as Receipt|undefined;
 const saved=db.prepare('SELECT '+columns+' FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key) as Receipt|undefined;
 const ownership=db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(userId,key) as Ownership|undefined;
 if(!old){if(saved||ownership)throw unavailable();return;}
 if(saved&&!same(old,saved))throw unavailable();
 const proof=db.prepare('SELECT receipt_digest FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(groupId,source.sourceId,userId,key) as {receipt_digest:string}|undefined;
 if(proof){
  if(proof.receipt_digest!==legacyReceiptDigest(old)||!ownership||
   (saved?ownership.scope_kind!=='group'||ownership.group_id!==groupId:ownership.scope_kind!=='unresolved'||ownership.group_id!==null))throw unavailable();
 }else if(groupKind(kind)){
  if(!saved||ownership?.scope_kind!=='group'||ownership.group_id!==groupId)throw unavailable();
 }else if(saved||ownership?.scope_kind!=='account'||ownership.group_id!==null)throw unavailable();
 return old;
}

/** Business work, the original global receipt and scope metadata commit together. */
export function recordOriginalPersonalReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,kind:OriginalPersonalReceiptKind,result:unknown,status:number,stamp:string){
 if(!db.inTransaction)throw Error('Original personal receipt requires its business transaction');
 const groupId=originalAdministrationGroup(db,binding,request),json=JSON.stringify(result),receipt:Receipt={user_id:userId,request_key:key,signature,response_json:json,response_status:status,created_at:stamp};
 if(db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,json,status,stamp).changes!==1)throw unavailable();
 if(groupKind(kind)){
  if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,json,status,stamp).changes!==1)throw unavailable();
  if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes!==1)throw unavailable();
 }else if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'account',NULL)").run(userId,key).changes!==1)throw unavailable();
 const current=readOriginalPersonalReceipt(db,binding,request,userId,key,kind);
 if(!current||!same(current,receipt))throw unavailable();
}
