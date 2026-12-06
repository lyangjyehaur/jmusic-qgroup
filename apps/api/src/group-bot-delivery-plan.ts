import {requireActivityGrantGroup,requireGroupMember,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import type {BotPolicy} from '@qgroup/contracts';
import {botBroadcastTarget,botMoment} from '@qgroup/domain';
import {botShareable,renderActivityBot,type ActivityBotDefaults} from './activity-bot';
import {activityBotPayload,activityReminderPlan} from './activity-bot-message';
import {buildGroupActivityBotMessage} from './group-activity-bot';
import {groupEventScopes,readGroupEvent} from './group-activities-repository';
import {groupPollOptions,requireGroupPoll} from './group-time-poll-context';
import {pollShareable,composeTimePollBotMessage} from './time-poll-bot';
import {pollAvailable} from './time-poll-context';
import {groupPagePath} from '@qgroup/domain';
import {deliveryContext} from './bot-delivery-plan';
import {outboxPayload,reminderKinds,type DeliveryIntent} from './bot-delivery-rules';
import {readGroupBotBinding} from '@qgroup/database';
export type GroupDeliveryIntent=DeliveryIntent&{id:string|number;group_id:string;dedupe_key:string};
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function groupDeliveryContract(db:DB,context:GroupContext,row:GroupDeliveryIntent){
 return withGroupTransaction(db,context,()=>{
  if(!['member','resource','bot'].includes(context.authority)||context.groupId!==row.group_id)throw Error('Group delivery authority mismatch');
  const contract=db.prepare('SELECT app_id AS appId,platform_group_id AS platformGroupId,binding_revision AS bindingRevision,payload_version AS payloadVersion FROM group_delivery_contracts WHERE group_id=? AND outbox_id=?').get(context.groupId,row.id) as {appId:string;platformGroupId:string;bindingRevision:number;payloadVersion:number}|undefined;
  const binding=readGroupBotBinding(db,context),payload=outboxPayload(row),metadata=payload._group_delivery;
  if(!contract||!binding||contract.appId!==binding.appId||contract.platformGroupId!==binding.platformGroupId||contract.bindingRevision!==binding.revision||contract.payloadVersion!==1)throw Error('Verified current group delivery contract required');
  if(!object(metadata)||Object.keys(metadata).length!==4||metadata.groupId!==context.groupId||metadata.appId!==contract.appId||metadata.bindingRevision!==contract.bindingRevision||metadata.payloadVersion!==1||row.channel==='group'&&row.target!==contract.platformGroupId)throw Error('Group delivery contract mismatch');
  return contract;
 });
}

export function groupDeliverySkipReason(db:DB,context:GroupContext,row:GroupDeliveryIntent,policy:BotPolicy,now:Date):string|null {
 return withGroupTransaction(db,context,()=>{
  groupDeliveryContract(db,context,row);
  if(row.channel==='private')return 'no binding: 个人通知尚未启用，不能改发到群';
  if(row.channel!=='group')return '不支持的通知渠道';
  const target=botBroadcastTarget(policy);
  if(!target)return '后台未设置主动通知目标群';
  if(row.target!==target)return '目标群不在允许范围内';
  if(!policy.enabled||!policy.broadcast_kinds.includes(row.kind as keyof typeof import('@qgroup/contracts').BOT_KINDS))return '后台已关闭此类通知';
  if(row.poll_id){
   let poll;try{poll=requireGroupPoll(db,context,row.poll_id);}catch{return '投票已截止、定案、取消或关闭群同步';}
   return row.kind==='time_poll_published'&&pollShareable(poll,now)?null:'投票已截止、定案、取消或关闭群同步';
  }
  // The bot's sealed context can read only public resources in this group.
  let event;try{event=row.event_id?readGroupEvent(db,context,row.event_id):undefined;}catch{return '活动不再公开或已关闭群同步';}
  if(!botShareable(event))return '活动不再公开或已关闭群同步';
  const payload=outboxPayload(row);
  if(payload._settlement_image&&(row.kind!=='settlement_updated'||!Number.isSafeInteger(payload._settlement_version)||Number(payload._settlement_version)<1))return '收款码与本版结算不一致';
  if(payload._settlement_version){
   const latest=(db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(context.groupId,row.event_id) as {version:number}).version;
   if(payload._settlement_version!==latest)return '结算已更新，旧版通知作废';
   const actor=db.prepare('SELECT actor_id FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,row.event_id,latest) as {actor_id:string|null}|undefined;
   let publisher:GroupContext|undefined;
   if(actor?.actor_id)try{publisher=requireGroupMember(db,context.groupId,actor.actor_id);}catch{
    try{publisher=requireActivityGrantGroup(db,context.groupId,row.event_id!,actor.actor_id);}catch{/* A withdrawn publisher does not authorize payment media. */}
   }
   if(!publisher||!groupEventScopes(db,publisher,row.event_id!).has('settlement'))return '原发布者的结算权限已撤销，请重新核对收款人并发布';
   if(payload._settlement_image){
    const stored=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,row.event_id,latest) as {snapshot_json:string}|undefined;
    const detail:unknown=stored?JSON.parse(stored.snapshot_json):null,image=payload._settlement_image;
    const matches=object(image)&&Object.keys(image).length===3&&db.prepare('SELECT 1 FROM settlement_code_images WHERE group_id=? AND event_id=? AND version=? AND kind=? AND name=? AND digest=?').get(context.groupId,row.event_id,latest,image.kind,image.name,image.digest);
    if(!object(detail)||!detail.group_notice||!matches)return '收款码与本版结算不一致';
   }
  }
  if(reminderKinds.has(row.kind)){
   if(event!.archived_at||['ended','cancelled'].includes(event!.lifecycle))return '活动已结束／取消／归档，排程提醒过期';
   const plan=activityReminderPlan(event!,row.kind as 'deadline_reminder'|'estimated_over_reminder',policy);
   if(!plan||payload._schedule_key!==plan.key||Date.parse(row.due_at??'')!==Date.parse(plan.due))return '活动安排已变更，旧提醒作废';
   if(row.kind==='deadline_reminder'&&(botMoment(event!.deadline,event!.timezone)<=now.getTime()||!event!.registration_open||event!.lifecycle!=='scheduled'))return '报名已截止或暂停，提醒作废';
  }
  return null;
 });
}
export function prepareGroupDeliveryPayload(db:DB,context:GroupContext,row:GroupDeliveryIntent,policy:BotPolicy,now:Date,defaults:ActivityBotDefaults):Record<string,unknown>|null {
 return withGroupTransaction(db,context,()=>{
  groupDeliveryContract(db,context,row);
  const payload=outboxPayload(row);
  if(row.poll_id){
   const poll=requireGroupPoll(db,context,row.poll_id),candidates=groupPollOptions(db,context,poll.id).filter(option=>pollAvailable(option,poll,now));
   if(!candidates.length)return null;
   const url=(defaults.baseURL??'https://kanban.danndann.cn').replace(/\/+$/,'')+groupPagePath(context.groupId,'/time-polls/'+encodeURIComponent(poll.id));
   return composeTimePollBotMessage(poll,candidates,policy,defaults,url).payload;
  }
  const event=row.event_id?readGroupEvent(db,context,row.event_id):undefined;
  if(reminderKinds.has(row.kind)){
   if(!event)return null;
   const message=buildGroupActivityBotMessage(db,context,event.id,row.kind as 'deadline_reminder'|'estimated_over_reminder',policy,now,defaults);
   if(!message)return null;
   return activityBotPayload(event,message,{factKey:row.dedupe_key},defaults.keyboard);
  }
  if(object(payload._template_context)){
   const context=deliveryContext(payload._template_context as Parameters<typeof renderActivityBot>[2],event);
   payload.text=renderActivityBot(policy,row.kind as Parameters<typeof renderActivityBot>[1],context,now);
   try{payload.markdown_text=renderActivityBot(policy,row.kind as Parameters<typeof renderActivityBot>[1],context,now,true);}catch{payload.markdown_text=null;}
  }
  return payload;
 });
}
