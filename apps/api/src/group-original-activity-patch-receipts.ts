import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {readOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';

/** A legacy patch's opaque result is not a native activity-command result.
 * Frozen receipts remain read-only. New work and its global/scoped pair commit
 * together, without inventing native operation metadata or a revised result. */
export function recordOriginalActivityPatchReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,result:{id:string;starts_at:string}|{id:string;status:string},stamp:string){
 const groupId=originalAdministrationGroup(db,binding,request),json=JSON.stringify(result);
 const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
 if(!db.inTransaction)throw Error('Original patch requires its business transaction');
 if(db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes!==1)throw unavailable();
 const saved=readOriginalActivityCommandReceipt(db,binding,request,userId,key,signature);
 if(!saved||saved.response_json!==json||saved.response_status!==200||saved.created_at!==stamp)throw unavailable();
}
