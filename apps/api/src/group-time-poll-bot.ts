import {enqueueGroupDelivery,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {groupPagePath} from '@qgroup/domain';
import {groupPollOptions,requireGroupPoll} from './group-time-poll-context';
import {pollAvailable} from './time-poll-context';
import {pollShareable,composeTimePollBotMessage} from './time-poll-bot';
import type {ActivityBotDefaults} from './activity-bot';
import {groupActivityBotPolicy} from './group-activity-bot';
import {isOriginalSiteGroup} from './group-legacy-identity';
export function groupBotPollURL(db:DB,context:GroupContext,id:string,defaults:ActivityBotDefaults={}){
 return withGroupTransaction(db,context,()=>{
  const path='/time-polls/'+encodeURIComponent(id);
  return (defaults.baseURL??'https://kanban.danndann.cn').replace(/\/+$/,'')+(isOriginalSiteGroup(db,context)?'/?poll='+id:groupPagePath(context.groupId,path));
 });
}
export function prepareGroupPollAnnouncement(db:DB,context:GroupContext,id:string,time:Date,defaults:ActivityBotDefaults={}){
 return withGroupTransaction(db,context,()=>{const poll=requireGroupPoll(db,context,id),state=groupActivityBotPolicy(db,context,defaults),kind='time_poll_published';
  if(!state.config.enabled||!state.config.broadcast_kinds.includes(kind)||!state.binding||!pollShareable(poll,time))return undefined;
  const candidates=groupPollOptions(db,context,id).filter(o=>pollAvailable(o,poll,time));if(!candidates.length)return undefined;
  const url=groupBotPollURL(db,context,id,defaults);
  const {payload}=composeTimePollBotMessage(poll,candidates,state.config,defaults,url);return {target:state.binding.platformGroupId,payload};
 });
}
export function enqueueGroupPollAnnouncement(db:DB,context:GroupContext,id:string,time:Date,notice:NonNullable<ReturnType<typeof prepareGroupPollAnnouncement>>,fact='poll:'+id,defaults:ActivityBotDefaults={}){
 return withGroupTransaction(db,context,()=>{const poll=requireGroupPoll(db,context,id);if(!pollShareable(poll,time))return false;
  return enqueueGroupDelivery(db,context,{entity:{kind:'poll',id},kind:'time_poll_published',channel:'group',payload:notice.payload,factKey:fact},time,{enabled:defaults.enabled??false,...(defaults.broadcastKinds?{broadcast_kinds:groupActivityBotPolicy(db,context,defaults).config.broadcast_kinds}: {})});
 },true);
}
export function announceGroupPoll(db:DB,context:GroupContext,id:string,time:Date,defaults:ActivityBotDefaults={},fact='poll:'+id){
 return withGroupTransaction(db,context,()=>{const notice=prepareGroupPollAnnouncement(db,context,id,time,defaults);return !!notice&&enqueueGroupPollAnnouncement(db,context,id,time,notice,fact,defaults);},true);
}
