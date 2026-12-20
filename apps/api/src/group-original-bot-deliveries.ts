import {randomUUID} from 'node:crypto';
import {botDeliverySummary as summary,botDeliveryJSON as json,botDeliveryText as text} from './bot-deliveries';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessScopes,requireOriginalActivityAccess} from './group-original-activity-access';
import {createOriginalTimePoll} from './group-original-time-poll';
import {originalBotStorage} from './group-original-bot';
import {createOriginalBotDeliveryPlan} from './group-original-bot-delivery-plan';
import {readOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';
import { BotDeliveryEntityPath, BotDeliveryPath, RequestIdPath } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import { z } from 'zod';
import type { FastifyInstance,FastifyRequest } from 'fastify';
import { BotDeliveriesQuery, EmptyHttpQuery, BotDeliveries, BotDeliveryReview, BotDeliveryResult, RetryBotDelivery } from "@qgroup/contracts";
import {type DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { type ActivityBotDefaults } from './activity-bot';
import {legacyStamp} from './activity-arrangements';
import {deliveryRetryBlocker,type DeliveryIntent} from './bot-delivery-rules';
import { hash,type Security } from './security';
import type { AdminSecurity } from './admin-security';
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
type Context={entity:'activity'|'poll';id:string};
type Row=DeliveryIntent & {id:string;status:'pending'|'sending'|'sent'|'failed'|'skipped';attempts:number;last_error:string;created_at:string;retry_at:string|null;sent_at:string|null;simulated_at:string|null;delivered_payload_json:string|null;claimed_at:string|null;claim_token:string;title:string};
const columns=`CAST(o.id AS TEXT) id,o.event_id,o.poll_id,o.kind,o.channel,o.target,o.payload_json,o.due_at,o.status,o.attempts,o.last_error,o.created_at,o.retry_at,o.sent_at,o.simulated_at,o.delivered_payload_json,o.claimed_at,o.claim_token,COALESCE(e.title,p.title,'') title`;
const tables='bot_outbox o LEFT JOIN events e ON e.group_id=o.group_id AND e.id=o.event_id LEFT JOIN time_polls p ON p.group_id=o.group_id AND p.id=o.poll_id';

const contextOf=(row:Row):Context=>({entity:row.poll_id?'poll':'activity',id:(row.poll_id??row.event_id)!});
export function registerOriginalBotDeliveries(app:FastifyInstance,db:DB,security:Security,admin:AdminSecurity,now:()=>Date,defaults:ActivityBotDefaults,binding:OriginalAdministrationBinding){
  const options={onRequest:binding.onRequest};
  const group=(request:FastifyRequest)=>originalAdministrationGroup(db,binding,request);
  const plan=(request:FastifyRequest)=>createOriginalBotDeliveryPlan(db,binding,request);
  const event=(request:FastifyRequest,id:string)=>plan(request).event(id);
  const poll=(request:FastifyRequest,id:string)=>createOriginalTimePoll(db,binding,request,defaults).read(id,true);
  function load(request:FastifyRequest,id:string){
    const row=db.prepare(`SELECT ${columns} FROM ${tables} WHERE o.group_id=? AND o.id=? AND o.channel='group'`).get(group(request),BigInt(id)) as Row|undefined;
    if(!row)throw withApiError(new DomainError('BOT_DELIVERY_NOT_FOUND','找不到群通知紀錄',404));return row;
  }
  function authorize(request:FastifyRequest,context:Context,userId:string,row?:Row){
    if(row&&(contextOf(row).entity!==context.entity||contextOf(row).id!==context.id))throw withApiError(new DomainError('BOT_DELIVERY_NOT_FOUND','找不到這場的群通知紀錄',404));
    if(context.entity==='poll'){
      if(poll(request,context.id).owner_id!==userId)throw withApiError(new DomainError('POLL_PERMISSION','只有發起者可以核對投票通知',403));
      return false;
    }
    requireOriginalActivityAccess(db,binding,request,context.id,userId);
    const scopes=originalActivityAccessScopes(db,binding,request,event(request,context.id)!,userId),settlementOnly=!scopes.has('owner');
    if(settlementOnly&&(!scopes.has('settlement')||(row&&row.kind!=='settlement_updated')))throw withApiError(new DomainError('BOT_DELIVERY_PERMISSION','只有發起者或本場結算人可以核對對應通知',403));
    return settlementOnly;
  }
  function review(request:FastifyRequest,row:Row,readOnly=false){
    const context=contextOf(row),storage=originalBotStorage(db,binding,request,defaults),settings=storage.policy(),target=storage.target(settings.config),payload=json(row.payload_json),delivered=json(row.delivered_payload_json);
    let blocker:string|null=null,prepared:Record<string,unknown>|null=null;
    if(readOnly)blocker='請從活動或投票的授權入口核對重送';
    else blocker=deliveryRetryBlocker(row);
    if(!blocker&&!payload)blocker='原通知內容無法驗證，請保全紀錄並核對原始資料';
    if(!blocker&&context.entity==='activity'&&event(request,context.id)!.archived_at)blocker='請先取消歸檔，再核對通知';
    if(!blocker&&typeof delivered?._group_ref==='string'&&delivered._group_ref!==hash(target).slice(0,20))blocker='通知目標群已變更，不能把舊通知轉發給新群';
    if(!blocker){try{blocker=plan(request).skipReason(row,settings.config,(db.prepare('SELECT deployment_group FROM group_bot_runtime WHERE group_id=?').get(group(request)) as {deployment_group:string}|undefined)?.deployment_group??'',now());}catch{blocker='原通知內容無法驗證，請保全紀錄並核對原始資料';}}
    if(!blocker&&db.prepare(`SELECT 1 FROM bot_outbox WHERE group_id=? AND channel='group' AND status IN ('pending','sending') AND ${row.poll_id?'poll_id=?':'event_id=? AND kind=? AND payload_json=?'} LIMIT 1`).get(group(request),...(row.poll_id?[row.poll_id]:[row.event_id,row.kind,row.payload_json])))blocker='這條通知已有待送工作，請等待投遞結果';
    if(!blocker){try{prepared=plan(request).prepare(row,settings.config,now(),defaults);if(!prepared)blocker='通知目前已不適用，請使用最新安排';}catch{blocker='原通知內容無法驗證，請保全紀錄並核對原始資料';}}
    const entity=context.entity==='activity'?event(request,context.id):poll(request,context.id);
    const token=blocker?null:hash(JSON.stringify({row,policy:settings,target,entity,prepared}));
    return {view:BotDeliveryReview.parse({delivery:summary(row),target,mode:settings.config.dry_run===null?'inherit':settings.config.dry_run?'simulate':'live',originalText:text(payload?.text),preparedText:text(prepared?.text),deliveredText:text(delivered?.content??(object(delivered?.markdown)?delivered.markdown.content:null)),imageName:object(payload?._settlement_image)?text(payload._settlement_image.name):null,blocker,reviewToken:token}),prepared,target};
  }
  function list(request:FastifyRequest,context?:Context){
    const onlySettlement=context?authorize(request,context,security.scopedMember(request).id):false;
    if(!context)admin.authority(request);
    const input=BotDeliveriesQuery.parse(request.query),where=["o.group_id=?","o.channel='group'","o.id<?"],args:(string|bigint)[]=[group(request),input.before?BigInt(input.before):9223372036854775807n];
    if(!input.before)where[2]='o.id<=?';
    if(context){where.push(context.entity==='activity'?'o.event_id=?':'o.poll_id=?');args.push(context.id);}
    if(onlySettlement)where.push("o.kind='settlement_updated'");
    if(input.status){where.push('o.status=?');args.push(input.status);}
    if(input.kind){where.push('o.kind=?');args.push(input.kind);}
    const rows=db.prepare(`SELECT ${columns} FROM ${tables} WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT 51`).all(...args) as Row[];
    const mode=originalBotStorage(db,binding,request,defaults).policy().config.dry_run;
    return BotDeliveries.parse({entries:rows.slice(0,50).map(summary),nextBefore:rows.length>50?rows[49]!.id:null,mode:mode===null?'inherit':mode?'simulate':'live'});
  }
  app.get('/api/v2/admin/bot/deliveries',options,async request=>db.transaction(()=>list(request))());
  app.get('/api/v2/admin/bot/deliveries/:deliveryId',options,async request=>db.transaction(()=>{admin.authority(request);EmptyHttpQuery.parse(request.query);return review(request,load(request,BotDeliveryPath.parse(request.params).deliveryId),true).view;})());
  for(const [segment,entity] of [['activities','activity'],['time-polls','poll']] as const){

    const context=(request:FastifyRequest):Context=>({entity,id:BotDeliveryEntityPath.parse(request.params).id});
    app.get(`/api/v2/${segment}/:id/bot-deliveries`,options,async request=>db.transaction(()=>list(request,context(request)))());
    app.get(`/api/v2/${segment}/:id/bot-deliveries/:deliveryId`,options,async request=>db.transaction(()=>{
      const row=load(request,BotDeliveryEntityPath.parse(request.params).deliveryId!);authorize(request,context(request),security.scopedMember(request).id,row);EmptyHttpQuery.parse(request.query);return review(request,row).view;
    })());
    app.post(`/api/v2/${segment}/:id/bot-deliveries/:deliveryId/retry`,{...options,config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async request=>db.transaction(()=>{
      const user=security.memberWrite(request),scope=context(request),row=load(request,BotDeliveryEntityPath.parse(request.params).deliveryId!);authorize(request,scope,user.id,row);
      const input=RetryBotDelivery.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),signature='bot-delivery:'+hash(JSON.stringify({scope,id:row.id,input}));
      const prior=db.prepare('SELECT signature FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string}|undefined;
      if(prior&&prior.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於其他內容',409));
      const previous=readOriginalActivityCommandReceipt(db,binding,request,user.id,key,signature);
      if(previous){if(previous.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於其他內容',409));return BotDeliveryResult.parse(JSON.parse(previous.response_json));}
      const checked=review(request,row);
      if(checked.view.blocker)throw new DomainError('BOT_DELIVERY_BLOCKED',checked.view.blocker,409);
      if(checked.view.reviewToken!==input.reviewToken)throw withApiError(new DomainError('BOT_DELIVERY_CHANGED','通知、設定或權限已有變更，請重新核對',409));
      if(db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id!=? AND platform_group_id=?').get(group(request),checked.target))throw withApiError(new DomainError('BOT_DELIVERY_CHANGED','通知、設定或權限已有變更，請重新核對',409));
      const stamp=legacyStamp(now()),inserted=db.prepare("INSERT INTO bot_outbox(group_id,event_id,poll_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at) VALUES(?,?,?,?,?,'group',?,?,?,'pending',?) RETURNING CAST(id AS TEXT) id").get(group(request),row.event_id,row.poll_id,row.kind,'retry:'+randomUUID().replaceAll('-',''),checked.target,row.poll_id?JSON.stringify(checked.prepared):row.payload_json,row.poll_id?null:row.due_at,stamp) as {id:string};
      if(scope.entity==='activity'){db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(group(request),scope.id);db.prepare("INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,'bot_delivery_retry','{}',?,'',?)").run(group(request),scope.id,event(request,scope.id)!.revision,user.id,user.nickname,JSON.stringify({original_id:row.id,outbox_id:inserted.id}),stamp);}
      else{db.prepare('UPDATE time_polls SET revision=revision+1 WHERE group_id=? AND id=?').run(group(request),scope.id);db.prepare("INSERT INTO time_poll_history(group_id,poll_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'bot_retry',?,?)").run(group(request),scope.id,user.id,JSON.stringify({original_id:row.id,outbox_id:inserted.id}),stamp);}
      const result=BotDeliveryResult.parse({originalId:row.id,queuedId:inserted.id,entity,entityId:scope.id});
      db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,stamp);
      db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(group(request),user.id,key,signature,JSON.stringify(result),200,stamp);
      db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(user.id,key,group(request));
      db.prepare('INSERT INTO group_bot_retry_operations VALUES(?,?,?,?,?)').run(group(request),user.id,key,BigInt(row.id),BigInt(inserted.id));return result;
    }).immediate());
  }
  app.get('/api/v2/bot-delivery-results/:requestId',options,async request=>db.transaction(()=>{
    EmptyHttpQuery.parse(request.query);const user=security.scopedMember(request),key=RequestIdPath.parse(request.params).requestId;
    const previous=db.prepare(`SELECT r.signature,r.response_json FROM request_results r WHERE r.user_id=? AND r.request_key=? AND (EXISTS(SELECT 1 FROM group_legacy_request_sources p WHERE p.group_id=? AND p.user_id=r.user_id AND p.request_key=r.request_key) OR EXISTS(SELECT 1 FROM group_request_result_scopes s WHERE s.user_id=r.user_id AND s.request_key=r.request_key AND s.scope_kind='group' AND s.group_id=?))`).get(user.id,key,group(request),group(request)) as {signature:string;response_json:string}|undefined;
    if(!previous?.signature.startsWith('bot-delivery:'))return {state:'not_found' as const};
    const result=BotDeliveryResult.parse(JSON.parse(previous.response_json));authorize(request,{entity:result.entity,id:result.entityId},user.id,load(request,result.originalId));readOriginalActivityCommandReceipt(db,binding,request,user.id,key,previous.signature);return {state:'completed' as const,result};
  })());
}
