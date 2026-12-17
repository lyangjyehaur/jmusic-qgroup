import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import type {FinanceCommand} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {readOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';
import {financeCommandIdentity} from './group-finance-results';
import {originalGroupSource} from './group-original-source';

const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
function writeReceipt(db:DB,groupId:string,userId:string,key:string,signature:string,result:{id:string;starts_at:string},stamp:string){
 if(!db.inTransaction)throw Error('Original financial receipt requires its business transaction');
 const json=JSON.stringify(result);
 if(db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes!==1)throw unavailable();
}
/** Called after the retained handler validates account authority and result.
 * Frozen source proof is read-only; neither receipt adoption nor work replay occurs. */
export function readOriginalFinanceReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,eventId:string,input:z.infer<typeof FinanceCommand>){
 const old=readOriginalActivityCommandReceipt(db,binding,request,userId,key,signature);
 if(!old)return;
 const groupId=originalAdministrationGroup(db,binding,request),source=originalGroupSource(db)!;
 if(db.prepare('SELECT 1 FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(groupId,source.sourceId,userId,key))return old;
 const expected={event_id:eventId,...financeCommandIdentity(input)};
 const saved=db.prepare('SELECT event_id,command,target_id AS targetId FROM group_finance_operations WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key);
 if(JSON.stringify(saved)!==JSON.stringify(expected))throw unavailable();return old;
}
export function recordOriginalFinanceReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,result:{id:string;starts_at:string},input:z.infer<typeof FinanceCommand>,stamp:string){
 if(!db.inTransaction)throw Error('Original finance receipt requires its business transaction');
 const groupId=originalAdministrationGroup(db,binding,request),{command,targetId}=financeCommandIdentity(input);
 writeReceipt(db,groupId,userId,key,signature,result,stamp);
 if(db.prepare('INSERT INTO group_finance_operations VALUES(?,?,?,?,?,?)').run(groupId,userId,key,result.id,command,targetId).changes!==1)throw unavailable();
 if(!readOriginalFinanceReceipt(db,binding,request,userId,key,signature,result.id,input))throw unavailable();
}

export function readOriginalSettlementReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,eventId:string,baseVersion:number){
 const old=readOriginalActivityCommandReceipt(db,binding,request,userId,key,signature);if(!old)return;
 const groupId=originalAdministrationGroup(db,binding,request),source=originalGroupSource(db)!;
 if(db.prepare('SELECT 1 FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(groupId,source.sourceId,userId,key))return old;
 const operation=db.prepare('SELECT event_id,version FROM group_settlement_operations WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key) as {event_id:string;version:number}|undefined;
 if(!operation||operation.event_id!==eventId||![baseVersion,baseVersion+1].includes(operation.version)||
  !db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(groupId,eventId,operation.version))throw unavailable();
 return old;
}
export function recordOriginalSettlementReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,result:{id:string;starts_at:string},version:number,baseVersion:number,stamp:string){
 const groupId=originalAdministrationGroup(db,binding,request);
 writeReceipt(db,groupId,userId,key,signature,result,stamp);
 if(db.prepare('INSERT INTO group_settlement_operations VALUES(?,?,?,?,?)').run(groupId,userId,key,result.id,version).changes!==1)throw unavailable();
 if(!readOriginalSettlementReceipt(db,binding,request,userId,key,signature,result.id,baseVersion))throw unavailable();
}
