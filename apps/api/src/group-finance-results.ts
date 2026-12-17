import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {FinanceResult,type FinanceCommand} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {requireGroupActivityAccess} from './group-activities-repository';
import {groupRequireFinanceAuthority} from './group-finance-command';
const invalid=()=>withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別的結果無法辨識，請保留原稿',409));
type Command=z.infer<typeof FinanceCommand>;
export function financeCommandIdentity(input:Command){
 return {command:input.command,targetId:'id' in input?input.id:'report_id' in input?input.report_id:'entry_id' in input?input.entry_id:null};
}
export function recordGroupFinanceOperation(db:DB,context:GroupContext,key:string,result:z.infer<typeof FinanceResult>,input:Command){
 return withGroupTransaction(db,context,()=>{
  if(!['member','resource'].includes(context.authority))throw invalid();requireGroupActivityAccess(db,context,result.id);
  const {command,targetId}=financeCommandIdentity(input);
  const previous=db.prepare('SELECT event_id,command,target_id FROM group_finance_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {event_id:string;command:string;target_id:string|null}|undefined;
  if(previous){if(previous.event_id!==result.id||previous.command!==command||previous.target_id!==targetId)throw invalid();return;}
  db.prepare('INSERT INTO group_finance_operations VALUES(?,?,?,?,?,?)').run(context.groupId,context.actorId,key,result.id,command,targetId);
 },true);
}
export function readGroupFinanceResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{
  if(!['member','resource'].includes(context.authority))throw invalid();
  const row=db.prepare(`SELECT o.event_id,o.command,o.target_id,r.response_json FROM group_finance_operations o JOIN group_request_results r
   ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId,context.actorId,key) as {event_id:string;command:Command['command'];target_id:string|null;response_json:string}|undefined;
  if(!row)return undefined;const result=FinanceResult.parse(JSON.parse(row.response_json));if(result.id!==row.event_id)throw invalid();requireGroupActivityAccess(db,context,result.id);
  if(row.command==='withdraw')groupRequireFinanceAuthority(db,context,result.id,{command:'withdraw',report_id:row.target_id!,reason:''});
  else if(row.command!=='report')groupRequireFinanceAuthority(db,context,result.id,{command:'close'});
  return result;
 });
}
