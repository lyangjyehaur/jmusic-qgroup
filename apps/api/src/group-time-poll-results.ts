import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {TimePollResult,CreateIntent} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {hash} from './security';
import {createIntentKey} from './create-intents';
import {isOriginalSiteGroup} from './group-legacy-identity';
import {requireGroupPoll} from './group-time-poll-context';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';
export type GroupPollOperation='create'|'vote'|'manage';
const invalid=()=>withApiError(new DomainError('CREATE_INTENT_CONFLICT','原投票結果無法辨識，請保留原稿',409));
export const groupPollIntentKey=(groupId:string,intent:string)=>'intent:poll:'+hash(groupId+':'+createIntentKey('poll',CreateIntent.parse(intent)));
function pollIntentKey(db:DB,context:GroupContext,intent:string){
 return isOriginalSiteGroup(db,context)?createIntentKey('poll',CreateIntent.parse(intent)):groupPollIntentKey(context.groupId,intent);
}
export function authorizeGroupPollResult(db:DB,context:GroupContext,result:z.infer<typeof TimePollResult>,operation:GroupPollOperation){
 if(context.authority!=='member')throw invalid();const poll=requireGroupPoll(db,context,result.id,operation!=='vote',true);
 if(result.revision>poll.revision||result.vote_revision>poll.vote_revision||result.removed&&poll.status!=='deleted')throw invalid();
 if(result.event_id&&(poll.event_id!==result.event_id||!db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(context.groupId,result.event_id)))throw invalid();
 return poll;
}
export function recordGroupPollOperation(db:DB,context:GroupContext,key:string,result:z.infer<typeof TimePollResult>,operation:GroupPollOperation,action:string|null=null){
 return withGroupTransaction(db,context,()=>{TimePollResult.parse(result);authorizeGroupPollResult(db,context,result,operation);
  const old=db.prepare('SELECT poll_id,operation,action FROM group_poll_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {poll_id:string;operation:string;action:string|null}|undefined;
  if(old){if(old.poll_id!==result.id||old.operation!==operation||old.action!==action)throw invalid();return;}
  db.prepare('INSERT INTO group_poll_operations VALUES(?,?,?,?,?,?)').run(context.groupId,context.actorId,key,result.id,operation,action);
 },true);
}
export function readGroupPollResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{if(context.authority!=='member')throw invalid();
  const row=db.prepare('SELECT o.poll_id,o.operation,r.signature,r.response_json FROM group_poll_operations o JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?').get(context.groupId,context.actorId,key) as {poll_id:string;operation:GroupPollOperation;signature:string;response_json:string}|undefined;
  if(!row)return undefined;
  // Original legacy receipts have no revision snapshot. Their operation link
  // contributes to the ballot fence, but only the retained recovery protocol
  // can interpret them; never invent a native result from current poll state.
  if(isOriginalSiteGroup(db,context)&&/^[0-9a-f]{64}$/.test(row.signature))return undefined;
  const result=TimePollResult.parse(JSON.parse(row.response_json));if(result.id!==row.poll_id)throw invalid();authorizeGroupPollResult(db,context,result,row.operation);return result;
 });
}
export function priorGroupPollIntent(db:DB,context:GroupContext,intent:string|undefined,input:unknown){
 if(!intent)return undefined;return withGroupTransaction(db,context,()=>{const key=pollIntentKey(db,context,intent),row=db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {signature:string}|undefined;
  if(originalLegacyPollIntent(db,context,key))throw withApiError(new DomainError('CREATE_INTENT_RESOLVED','這份原稿已建立投票，請核對原結果；不能另建一筆',409));
  if(!row)return undefined;const result=readGroupPollResult(db,context,key);if(!result)throw invalid();
  if(row.signature!=='group-poll-create-intent:'+hash(JSON.stringify(input))&&row.signature!=='poll-create-intent:'+hash(JSON.stringify(input)))throw withApiError(new DomainError('CREATE_INTENT_RESOLVED','這份原稿已建立投票，請核對原結果；不能另建一筆',409));return result;
 });
}
export function recordGroupPollIntent(db:DB,context:GroupContext,intent:string|undefined,input:unknown,result:z.infer<typeof TimePollResult>,stamp:string){
 if(!intent)return;return withGroupTransaction(db,context,()=>{const key=pollIntentKey(db,context,intent);db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,200,?)').run(context.groupId,context.actorId,key,(isOriginalSiteGroup(db,context)?'poll-create-intent:':'group-poll-create-intent:')+hash(JSON.stringify(input)),JSON.stringify(result),stamp);recordGroupPollOperation(db,context,key,result,'create');},true);
}
export function viewGroupPollIntent(db:DB,context:GroupContext,intent:string){
 const legacy=withGroupTransaction(db,context,()=>originalLegacyPollIntent(db,context,pollIntentKey(db,context,intent)));
 if(legacy)return {state:'existing' as const,kind:'poll' as const,id:legacy.id,revision:legacy.revision,route:'poll' as const,canEdit:false};
 const result=readGroupPollResult(db,context,pollIntentKey(db,context,intent));if(!result)return {state:'missing' as const};const poll=requireGroupPoll(db,context,result.id,true,true);return {state:'existing' as const,kind:'poll' as const,id:poll.id,revision:poll.revision,route:'poll' as const,canEdit:poll.status!=='deleted'};
}
/** Only the original durable creation key can resolve an opaque legacy alias.
 * Frozen provenance or a verified create link establishes read-only identity;
 * no revision result is invented and no global-only receipt is adopted here. */
function originalLegacyPollIntent(db:DB,context:GroupContext,key:string){
 if(!isOriginalSiteGroup(db,context))return;
 type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
 const global=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(context.actorId,key) as Receipt|undefined;
 const saved=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as Receipt|undefined;
 if(!global||! /^[0-9a-f]{64}$/.test(global.signature)||global.response_status!==201)return;
 let value:unknown;try{value=JSON.parse(global.response_json);}catch{throw invalid();}
 if(!value||typeof value!=='object'||!('id' in value)||typeof value.id!=='string'||!('time_poll' in value)||value.time_poll!==true)throw invalid();
 const proof=db.prepare(`SELECT p.receipt_digest FROM group_legacy_request_sources p JOIN group_legacy_browser_sources b
  ON b.group_id=p.group_id AND b.source_id=p.source_id AND b.namespace='rebuild_v2'
  WHERE p.group_id=? AND p.user_id=? AND p.request_key=?`).get(context.groupId,context.actorId,key) as {receipt_digest:string}|undefined;
 const scope=db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(context.actorId,key) as {scope_kind:string;group_id:string|null}|undefined;
 const operation=db.prepare('SELECT poll_id,operation,action FROM group_poll_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {poll_id:string;operation:string;action:string|null}|undefined;
 if(saved){
  if(JSON.stringify(saved)!==JSON.stringify(global)||scope?.scope_kind!=='group'||scope.group_id!==context.groupId||operation?.operation!=='create'||operation.poll_id!==value.id||operation.action!==null)throw invalid();
 }else if(!proof||proof.receipt_digest!==legacyReceiptDigest(global)||scope?.scope_kind!=='unresolved'||scope.group_id!==null)throw invalid();
 if(proof&&proof.receipt_digest!==legacyReceiptDigest(global))throw invalid();
 const poll=requireGroupPoll(db,context,value.id,true,true);
 if(poll.status==='deleted')throw withApiError(new DomainError('POLL_NOT_FOUND','找不到時間投票或已刪除',404));
 if(!saved&&!db.prepare("SELECT 1 FROM time_poll_history WHERE group_id=? AND poll_id=? AND actor_id=? AND action='created' AND created_at=?").get(context.groupId,poll.id,context.actorId,poll.created_at))throw invalid();
 return poll;
}
