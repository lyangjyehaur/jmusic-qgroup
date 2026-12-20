import {originalGroupSource} from './group-original-source';
import {createOriginalAdministrationBinding} from './group-original-admin-binding';
import {isOriginalGroupRequest} from './group-original-request';
import {originalBotStorage} from './group-original-bot';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {BotDeliveriesQuery,EmptyHttpQuery,BotDeliveries,BotDeliveryReview,BotDeliveryResult,RetryBotDelivery} from '@qgroup/contracts';
import {GroupPath,GroupBotDeliveryPath,GroupBotDeliveryEntityPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {readGroupBotPolicy,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {botBroadcastTarget,DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {hash,type Security} from './security';
import type {ActivityBotDefaults} from './activity-bot';
import {groupActivityRead,groupActivityWrite,groupMemberRead,groupMutation,requireContextAdmin,groupAuthorityScope,groupWriteScopeMatches} from './group-security';
import {requireGroupOperationAccess,groupActivityReadOptions} from './group-operation-access';
import {requireGroupActivityAccess,groupEventScopes} from './group-activities-repository';
import {requireGroupPoll} from './group-time-poll-context';
import {appendGroupEventAudit} from './group-activity-arrangements';
import {legacyStamp} from './activity-arrangements';
import {groupDeliveryContract,groupDeliverySkipReason,prepareGroupDeliveryPayload,type GroupDeliveryIntent} from './group-bot-delivery-plan';
import {deliveryRetryBlocker} from './bot-delivery-rules';
import {botDeliverySummary,botDeliveryJSON,botDeliveryText} from './bot-deliveries';
type Entity={entity:'activity'|'poll';id:string};
type Row=GroupDeliveryIntent&{id:string;title:string;status:'pending'|'sending'|'sent'|'failed'|'skipped';attempts:number;last_error:string;created_at:string;retry_at:string|null;sent_at:string|null;simulated_at:string|null;delivered_payload_json:string|null;claimed_at:string|null;claim_token:string};
const columns="o.*,CAST(o.id AS TEXT) id,COALESCE(e.title,p.title,'') title";
const tables='bot_outbox o LEFT JOIN events e ON e.group_id=o.group_id AND e.id=o.event_id LEFT JOIN time_polls p ON p.group_id=o.group_id AND p.id=o.poll_id';
const entityOf=(row:Row):Entity=>({entity:row.poll_id?'poll':'activity',id:(row.poll_id??row.event_id)!});
const missing=()=>withApiError(new DomainError('BOT_DELIVERY_NOT_FOUND','找不到群通知紀錄',404));
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','操作回執與本群通知紀錄不符',409));
export function registerGroupBotDeliveries(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}){
 const originalBinding=originalGroupSource(db)?createOriginalAdministrationBinding(db,()=>{throw Error('Delivery reads cannot change original policy');}):undefined;
 function originalStorage(request:FastifyRequest,context:GroupContext){return originalBinding&&isOriginalGroupRequest(db,request,context.groupId)?originalBotStorage(db,originalBinding,request,defaults):undefined;}
 function load(groupId:string,id:string){const row=db.prepare(`SELECT ${columns} FROM ${tables} WHERE o.group_id=? AND o.id=? AND o.channel='group'`).get(groupId,BigInt(id)) as Row|undefined;if(!row)throw missing();return row;}
 function authorize(context:GroupContext,entity:Entity,row?:Row){
  return withGroupTransaction(db,context,()=>{
   if(row&&(entityOf(row).entity!==entity.entity||entityOf(row).id!==entity.id||row.group_id!==context.groupId))throw missing();
   if(entity.entity==='poll'){const poll=requireGroupPoll(db,context,entity.id,false,true);if(context.authority!=='member'||poll.owner_id!==context.actorId)throw withApiError(new DomainError('POLL_PERMISSION','只有發起者可以核對投票通知',403));return false;}
   requireGroupActivityAccess(db,context,entity.id,true);const scopes=groupEventScopes(db,context,entity.id),settlementOnly=!scopes.has('owner');
   if(settlementOnly&&(!scopes.has('settlement')||row&&row.kind!=='settlement_updated'))throw withApiError(new DomainError('BOT_DELIVERY_PERMISSION','只有發起者或本場結算人可以核對對應通知',403));return settlementOnly;
  });
 }
 function review(context:GroupContext,row:Row,readOnly=false){
  return withGroupTransaction(db,context,()=>{
   const entity=entityOf(row),settings=readGroupBotPolicy(db,context),target=botBroadcastTarget(settings.config),payload=botDeliveryJSON(row.payload_json),delivered=botDeliveryJSON(row.delivered_payload_json);
   let blocker=readOnly?'請從活動或投票的授權入口核對重送':deliveryRetryBlocker(row),prepared:Record<string,unknown>|null=null;
   if(!blocker&&!payload)blocker='原通知內容無法驗證，請保全紀錄並核對原始資料';
   if(!blocker&&entity.entity==='activity'&&requireGroupActivityAccess(db,context,entity.id,true).archived_at)blocker='請先取消歸檔，再核對通知';
   if(!blocker&&typeof delivered?._group_ref==='string'&&delivered._group_ref!==hash(target).slice(0,20))blocker='通知目標群已變更，不能把舊通知轉發給新群';
   if(!blocker)try{blocker=groupDeliverySkipReason(db,context,row,settings.config,now());}catch{blocker='原群投遞契約尚未驗證或已失效，請保全並核對原始紀錄';}
   if(!blocker&&db.prepare(`SELECT 1 FROM bot_outbox WHERE group_id=? AND channel='group' AND status IN ('pending','sending') AND ${row.poll_id?'poll_id=?':'event_id=? AND kind=? AND payload_json=?'} LIMIT 1`).get(context.groupId,...(row.poll_id?[row.poll_id]:[row.event_id,row.kind,row.payload_json])))blocker='這條通知已有待送工作，請等待投遞結果';
   if(!blocker)try{prepared=prepareGroupDeliveryPayload(db,context,row,settings.config,now(),defaults);if(!prepared)blocker='通知目前已不適用，請使用最新安排';}catch{blocker='原通知內容無法驗證，請保全紀錄並核對原始資料';}
   const current=readOnly?null:entity.entity==='activity'?requireGroupActivityAccess(db,context,entity.id,true):requireGroupPoll(db,context,entity.id,false,true);
   const token=blocker?null:hash(JSON.stringify({scope:groupAuthorityScope('bot-delivery-review',context),row,policy:settings,target,entity:current,prepared}));
   return {view:BotDeliveryReview.parse({delivery:botDeliverySummary(row),target,mode:settings.config.dry_run===null?'inherit':settings.config.dry_run?'simulate':'live',originalText:botDeliveryText(payload?.text),preparedText:botDeliveryText(prepared?.text),deliveredText:botDeliveryText(delivered?.content??(delivered?.markdown as Record<string,unknown>|undefined)?.content),imageName:botDeliveryText((payload?._settlement_image as Record<string,unknown>|undefined)?.name),blocker,reviewToken:token}),prepared};
  });
 }
 function resolve(request:FastifyRequest,groupId:string,entity?:Entity,write=false){
  const access=entity?.entity==='activity'?(write?groupActivityWrite:groupActivityRead)(db,security,request,groupId,entity.id,true):groupMemberRead(db,security,request,groupId);
  if(entity)requireGroupOperationAccess(db,access.context,request);return access;
 }
 function list(request:FastifyRequest,groupId:string,entity?:Entity){
  const {context}=resolve(request,groupId,entity);return withGroupTransaction(db,context,()=>{
   const onlySettlement=entity?authorize(context,entity):false;if(!entity)requireContextAdmin(context);
   const input=BotDeliveriesQuery.parse(request.query),where=['o.group_id=?',"o.channel='group'",input.before?'o.id<?':'o.id<=?'],args:(string|bigint)[]=[groupId,input.before?BigInt(input.before):9223372036854775807n];
   if(entity){where.push(entity.entity==='activity'?'o.event_id=?':'o.poll_id=?');args.push(entity.id);}if(onlySettlement)where.push("o.kind='settlement_updated'");
   if(input.status){where.push('o.status=?');args.push(input.status);}if(input.kind){where.push('o.kind=?');args.push(input.kind);}
   const rows=db.prepare(`SELECT ${columns} FROM ${tables} WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT 51`).all(...args) as Row[],storage=originalStorage(request,context),mode=(storage?storage.policy():readGroupBotPolicy(db,context)).config.dry_run;
   return BotDeliveries.parse({entries:rows.slice(0,50).map(botDeliverySummary),nextBefore:rows.length>50?rows[49]!.id:null,mode:mode===null?'inherit':mode?'simulate':'live'});
  });
 }
 function result(context:GroupContext,key:string){
  return withGroupTransaction(db,context,()=>{const op=db.prepare('SELECT o.original_id,o.queued_id,r.response_json,r.response_status FROM group_bot_retry_operations o JOIN group_request_results r USING(group_id,user_id,request_key) WHERE o.group_id=? AND o.user_id=? AND o.request_key=?').get(context.groupId,context.actorId,key) as {original_id:number;queued_id:number;response_json:string;response_status:number}|undefined;
   if(!op)return undefined;const value=BotDeliveryResult.parse(JSON.parse(op.response_json)),original=load(context.groupId,value.originalId),queued=load(context.groupId,value.queuedId);authorize(context,{entity:value.entity,id:value.entityId},original);
   if(op.response_status!==200||String(op.original_id)!==value.originalId||String(op.queued_id)!==value.queuedId||entityOf(queued).entity!==value.entity||entityOf(queued).id!==value.entityId||original.kind!==queued.kind||original.target!==queued.target)throw conflict();return value;
  });
 }
 app.get('/api/v2/groups/:groupId/admin/bot/deliveries',async(request,reply)=>{reply.header('Cache-Control','no-store');return list(request,GroupPath.parse(request.params).groupId);});
 app.get('/api/v2/groups/:groupId/admin/bot/deliveries/:deliveryId',async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId,deliveryId}=GroupBotDeliveryPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);EmptyHttpQuery.parse(request.query);return withGroupTransaction(db,context,()=>{requireContextAdmin(context);return review(context,load(groupId,deliveryId),true).view;});});
 for(const [segment,entity] of [['activities','activity'],['time-polls','poll']] as const){
  app.get(`/api/v2/groups/:groupId/${segment}/:id/bot-deliveries`,groupActivityReadOptions,async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId,id}=GroupBotDeliveryEntityPath.parse(request.params);return list(request,groupId,{entity,id});});
  app.get(`/api/v2/groups/:groupId/${segment}/:id/bot-deliveries/:deliveryId`,groupActivityReadOptions,async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId,id,deliveryId}=GroupBotDeliveryEntityPath.parse(request.params),scope={entity,id},row=load(groupId,deliveryId!),{context}=resolve(request,groupId,scope);EmptyHttpQuery.parse(request.query);return withGroupTransaction(db,context,()=>{authorize(context,scope,row);return review(context,row).view;});});
  app.post(`/api/v2/groups/:groupId/${segment}/:id/bot-deliveries/:deliveryId/retry`,{config:{groupMusicAccess:'required' as const,rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
   reply.header('Cache-Control','no-store');const {groupId,id,deliveryId}=GroupBotDeliveryEntityPath.parse(request.params),scope={entity,id},input=RetryBotDelivery.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();
   return db.transaction(()=>{let saved=false;const value=groupMutation(db,security,request,reply,groupId,'bot-delivery:'+entity+':'+id+':'+deliveryId,input,context=>{
    const row=load(groupId,deliveryId!),checked=review(context,row);if(checked.view.blocker)throw new DomainError('BOT_DELIVERY_BLOCKED',checked.view.blocker,409);
    if(checked.view.reviewToken!==input.reviewToken)throw withApiError(new DomainError('BOT_DELIVERY_CHANGED','通知、設定或權限已有變更，請重新核對',409));
    const contract=groupDeliveryContract(db,context,row),payload=entity==='poll'?checked.prepared!:JSON.parse(row.payload_json),due=entity==='poll'?null:row.due_at;
    const queued=(db.prepare("INSERT INTO bot_outbox(group_id,event_id,poll_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at) VALUES(?,?,?,?,?,'group',?,?,?,'pending',?) RETURNING CAST(id AS TEXT) id").get(groupId,row.event_id,row.poll_id,row.kind,'retry:'+key,row.target,JSON.stringify(payload),due,legacyStamp(time)) as {id:string}).id;
    db.prepare("INSERT INTO group_delivery_contracts VALUES(?,?,'qq',?,?,?,?,?)").run(groupId,BigInt(queued),contract.appId,contract.platformGroupId,contract.bindingRevision,contract.payloadVersion,time.toISOString());
    if(entity==='activity')appendGroupEventAudit(db,context,id,'bot_delivery_retry',{}, {original_id:row.id,outbox_id:queued},'',legacyStamp(time));
    else{db.prepare('UPDATE time_polls SET revision=revision+1 WHERE group_id=? AND id=?').run(groupId,id);db.prepare("INSERT INTO time_poll_history(group_id,poll_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'bot_retry',?,?)").run(groupId,id,context.actorId,JSON.stringify({original_id:row.id,outbox_id:queued}),legacyStamp(time));}
    saved=true;return BotDeliveryResult.parse({originalId:row.id,queuedId:queued,entity,entityId:id});
   },time,context=>{requireGroupOperationAccess(db,context,request);authorize(context,scope,load(groupId,deliveryId!));},(context,value)=>{if(JSON.stringify(result(context,key))!==JSON.stringify(value))throw conflict();},()=>{
    if(entity==='activity')return resolve(request,groupId,scope,true);
    security.memberWrite(request);const access=resolve(request,groupId,scope);if(!groupWriteScopeMatches(db,request,access.user.scope,access.context))throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));return access;
   });
   if(saved)db.prepare('INSERT INTO group_bot_retry_operations VALUES(?,?,?,?,?)').run(groupId,security.scopedMember(request).id,key,BigInt(value.originalId),BigInt(value.queuedId));return value;
   }).immediate();
  });
 }
 app.get('/api/v2/groups/:groupId/bot-delivery-results/:requestId',groupActivityReadOptions,async(request,reply)=>{
  reply.header('Cache-Control','no-store');const {groupId,requestId}=GroupRequestIdPath.parse(request.params);EmptyHttpQuery.parse(request.query);const user=security.scopedMember(request);
  const owned=db.prepare('SELECT CAST(o.original_id AS TEXT) id FROM group_bot_retry_operations o WHERE o.group_id=? AND o.user_id=? AND o.request_key=?').get(groupId,user.id,requestId) as {id:string}|undefined;
  if(!owned){requireGroupOperationAccess(db,groupMemberRead(db,security,request,groupId).context,request);return {state:'not_found' as const};}
  const original=load(groupId,owned.id),{context}=resolve(request,groupId,entityOf(original)),value=result(context,requestId);return value?{state:'completed' as const,result:value}:{state:'not_found' as const};
 });
}
