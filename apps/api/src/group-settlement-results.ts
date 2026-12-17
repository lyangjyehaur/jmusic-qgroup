import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {SettlementResult} from '@qgroup/contracts';
import type {z} from 'zod';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {requireGroupSettlement} from './group-settlement-context';
const invalid=()=>withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別的結果無法辨識，請保留原稿',409));
export function recordGroupSettlementOperation(db:DB,context:GroupContext,key:string,result:z.infer<typeof SettlementResult>){
 return withGroupTransaction(db,context,()=>{requireGroupSettlement(db,context,result.id);
 const row=db.prepare('SELECT event_id,version FROM group_settlement_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {event_id:string;version:number}|undefined;
 if(row){if(row.event_id!==result.id||row.version!==result.version)throw invalid();return;}
 db.prepare('INSERT INTO group_settlement_operations VALUES(?,?,?,?,?)').run(context.groupId,context.actorId,key,result.id,result.version);
 },true);
}
export function readGroupSettlementResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{
 if(!['member','resource'].includes(context.authority))throw invalid();
 const row=db.prepare('SELECT o.event_id,o.version,r.response_json FROM group_settlement_operations o JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?').get(context.groupId,context.actorId,key) as {event_id:string;version:number;response_json:string}|undefined;
 if(!row)return undefined;const result=SettlementResult.parse(JSON.parse(row.response_json));if(result.id!==row.event_id||result.version!==row.version)throw invalid();requireGroupSettlement(db,context,result.id);return result;
 });
}
