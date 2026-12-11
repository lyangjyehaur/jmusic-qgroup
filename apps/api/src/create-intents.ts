import { withApiError } from './error-display';
import type { FastifyInstance,FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import { ActivityDraftResult,TimePollResult,CreateIntent,ViewCreateIntent,type CreateIntentResult } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { hash,type Security } from './security';
import { requireActivityAccess } from './activity-access';
import { eventRow,eventScopes } from './activity-arrangements';
import { pollRow } from './time-poll-context';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessScopes,requireOriginalActivityAccess} from './group-original-activity-access';
import {readOriginalActivityCommandReceipt,adoptOriginalActivityCommandReceipt,recordOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';
import {groupActivityIntentKey} from './group-activity-results';
import type {EventRow} from './activity-arrangements';
import type {PollRow} from './time-poll-context';
import {recordOriginalPollCommandReceipt,adoptOriginalPollCommandReceipt} from './group-original-poll-receipts';
type Original={binding:OriginalAdministrationBinding;request:FastifyRequest};
type Kind='activity'|'poll';
const prefix=(kind:Kind)=>kind==='activity'?'activity-create-intent:':'poll-create-intent:';
export const createIntentKey=(kind:Kind,intent:string)=>hash((kind==='activity'?'create ':'create time-poll ')+CreateIntent.parse(intent));
function receipt(db:DB,userId:string,kind:Kind,intent:string){return db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(userId,createIntentKey(kind,intent)) as {signature:string;response_json:string}|undefined;}
function target(db:DB,userId:string,kind:Kind,row:{signature:string;response_json:string},original?:Original){
  let result:unknown;
  try{result=JSON.parse(row.response_json);}catch{throw withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別的結果無法辨識，請保留原稿',409));}
  const source=z.object({id:z.string().min(1).max(80)}).passthrough().safeParse(result);
  if(!source.success)throw withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別的結果無法辨識，請保留原稿',409));
  if(row.signature.startsWith(prefix(kind))&&!(kind==='activity'?ActivityDraftResult:TimePollResult).safeParse(result).success)throw withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別的結果無法辨識，請保留原稿',409));
  const id=source.data.id;
  if(kind==='activity'){
    if(!row.signature.startsWith(prefix(kind))&&!('starts_at' in source.data))throw withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別屬於其他操作，請保留原稿',409));
    const event:EventRow=original?requireOriginalActivityAccess(db,original.binding,original.request,id,userId):(requireActivityAccess(db,id,userId),eventRow(db,id)!);
    const scopes=original?originalActivityAccessScopes(db,original.binding,original.request,event,userId):eventScopes(db,event,userId);
    if(!scopes.size)throw withApiError(new DomainError('CREATE_INTENT_PERMISSION','原活動已建立，但目前無權編輯；不能重建',403));
    return {state:'existing' as const,kind,id,revision:event.revision,route:event.lifecycle==='draft'?'draft' as const:'arrangements' as const,canEdit:scopes.has('schedule')};
  }
  if(!row.signature.startsWith(prefix(kind))&&!source.data.time_poll)throw withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別屬於其他操作，請保留原稿',409));
  const poll=original?db.prepare('SELECT * FROM time_polls WHERE group_id=? AND id=?').get(originalAdministrationGroup(db,original.binding,original.request),id) as PollRow|undefined:pollRow(db,id);
  if(!poll||poll.status==='deleted')throw withApiError(new DomainError('POLL_NOT_FOUND','找不到時間投票或已刪除',404));
  if(poll.owner_id!==userId)throw withApiError(new DomainError('CREATE_INTENT_PERMISSION','原投票已建立，但目前無權管理；不能重建',403));
  return {state:'existing' as const,kind,id,revision:poll.revision,route:'poll' as const,canEdit:false};
}
export function viewActivityCreationKey(db:DB,userId:string,key:string,original?:Original){
 const row=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(userId,key) as {signature:string;response_json:string}|undefined;
 if(!row)return undefined;const result=target(db,userId,'activity',row,original);
 if(original)readOriginalActivityCommandReceipt(db,original.binding,original.request,userId,key,row.signature);
 return result;
}
export function viewPollCreationKey(db:DB,userId:string,key:string,original?:Original){
 const row=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(userId,key) as {signature:string;response_json:string}|undefined;
 if(!row)return undefined;const result=target(db,userId,'poll',row,original);
 if(original)readOriginalActivityCommandReceipt(db,original.binding,original.request,userId,key,row.signature);
 return result;
}
export function viewCreateIntent(db:DB,userId:string,kind:Kind,intent:string,original?:Original):z.infer<typeof CreateIntentResult>{
 const row=receipt(db,userId,kind,intent);if(!row)return {state:'missing'};
 if(original)readOriginalActivityCommandReceipt(db,original.binding,original.request,userId,createIntentKey(kind,intent),row.signature);
 return target(db,userId,kind,row,original);
}
/** Existing original protocol keys act as durable aliases. Never alter an imported receipt. */
export function priorCreateIntent<T>(db:DB,userId:string,kind:Kind,intent:string|undefined,input:unknown,original?:Original):T|undefined{
  if(!intent)return undefined;const row=receipt(db,userId,kind,intent);if(!row)return undefined;
  target(db,userId,kind,row,original); // Deleted or withdrawn authority also blocks another creation.
  const saved=original?readOriginalActivityCommandReceipt(db,original.binding,original.request,userId,createIntentKey(kind,intent),row.signature):undefined;
  const signature=prefix(kind)+hash(JSON.stringify(input));
  if(row.signature!==signature)throw withApiError(new DomainError('CREATE_INTENT_RESOLVED','這份原稿已建立。請核對原結果並保留後續編輯，不能另建一筆',409));
  const result=JSON.parse(row.response_json) as T;
  if(original){
   if(kind==='activity')adoptOriginalActivityCommandReceipt(db,original.binding,original.request,saved!,(result as {id:string}).id,'create');
   else adoptOriginalPollCommandReceipt(db,original.binding,original.request,saved!,(result as {id:string}).id,'create');
  }
  return result;
}
export function recordCreateIntent(db:DB,userId:string,kind:Kind,intent:string|undefined,input:unknown,result:unknown,stamp:string,original?:Original){
  if(!intent)return;
  if(original){
   const key=createIntentKey(kind,intent),signature=prefix(kind)+hash(JSON.stringify(input)),id=(result as {id:string}).id,groupId=originalAdministrationGroup(db,original.binding,original.request);
   if(kind==='poll'){recordOriginalPollCommandReceipt(db,original.binding,original.request,userId,key,signature,result,stamp,id,'create');return;}
   recordOriginalActivityCommandReceipt(db,original.binding,original.request,userId,key,signature,result,stamp,id,'create');
   const alias=groupActivityIntentKey(groupId,intent),json=JSON.stringify(result);
   if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,200,?)').run(groupId,userId,alias,signature,json,stamp).changes!==1||
    db.prepare("INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation) VALUES(?,?,?,?,'create')").run(groupId,userId,alias,id).changes!==1)throw Error('Original create intent alias was not saved');
   const saved=db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,alias);
   const link=db.prepare('SELECT event_id,operation,person_id,action FROM group_activity_operations WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,alias);
   if(JSON.stringify(saved)!==JSON.stringify({signature,response_json:json,response_status:200,created_at:stamp})||JSON.stringify(link)!==JSON.stringify({event_id:id,operation:'create',person_id:null,action:null}))throw Error('Original create intent alias is inconsistent');
   return;
  }
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,createIntentKey(kind,intent),prefix(kind)+hash(JSON.stringify(input)),JSON.stringify(result),200,stamp);
}
export function registerCreateIntents(app:FastifyInstance,db:DB,security:Security,original?:OriginalAdministrationBinding){
  app.post('/api/v2/me/create-intents/view',{...(original?{onRequest:original.onRequest}:{}),config:{rateLimit:{max:40,timeWindow:'1 minute'}}},async request=>db.transaction(()=>{const user=security.memberWrite(request),input=ViewCreateIntent.parse(request.body);return viewCreateIntent(db,user.id,input.kind,input.intent,original?{binding:original,request}:undefined);})());
}
