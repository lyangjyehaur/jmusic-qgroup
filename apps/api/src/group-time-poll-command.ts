import { optionalEffect } from './optional-effect';
import {randomBytes,randomUUID} from 'node:crypto';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {ActivityArrangementInput,PollHistoryDetails,type CreateTimePoll,type VoteTimePoll,type ManageTimePoll} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {legacyStamp} from './activity-arrangements';
import {groupActivityActor,addGroupNotification} from './group-activity-arrangements';
import {createGroupActivity} from './group-activity-commands';
import {preparePollCreation,preparePollVoteWithSources,preparePollManagementWithSources} from './time-poll-command';
import {requireGroupPoll,groupPollOptions,groupPollTotals,groupPollBallotToken} from './group-time-poll-context';
import {prepareGroupPollAnnouncement,enqueueGroupPollAnnouncement,announceGroupPoll} from './group-time-poll-bot';
import type {ActivityBotDefaults} from './activity-bot';
const newId=()=>randomBytes(8).toString('hex');
function actor(db:DB,context:GroupContext){if(context.authority!=='member')throw withApiError(new DomainError('POLL_PERMISSION','需要本群資格才能操作時間投票',403));return groupActivityActor(db,context);}
export function recordGroupPoll(db:DB,context:GroupContext,id:string,action:string,details:z.infer<typeof PollHistoryDetails>,stamp:string){
 return withGroupTransaction(db,context,()=>{actor(db,context);requireGroupPoll(db,context,id,false,true);db.prepare('INSERT INTO time_poll_history(group_id,poll_id,actor_id,action,details_json,created_at) VALUES(?,?,?,?,?,?)').run(context.groupId,id,context.actorId,action,JSON.stringify(PollHistoryDetails.parse(details)),stamp);},true);
}
function botHook(db:DB,work:()=>unknown,id:string,onError:(id:string)=>void){optionalEffect(db,work,()=>{onError(id);});}
export function createGroupTimePoll(db:DB,context:GroupContext,input:z.infer<typeof CreateTimePoll>,time:Date,defaults:ActivityBotDefaults={},onError:(id:string)=>void=()=>{}){
 return withGroupTransaction(db,context,()=>{const user=actor(db,context),{starts,deadline}=preparePollCreation(input,time),id=newId(),stamp=legacyStamp(time);
  db.prepare('INSERT INTO time_polls(group_id,id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,created_at,time_mode,bot_enabled) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(context.groupId,id,user.id,input.title,input.category,input.location,input.description,input.timezone,input.time_mode==='date'?0:input.duration_hours,input.capacity,input.minimum_participants,input.fee_policy,deadline,stamp,input.time_mode,Number(input.bot_enabled));
  starts.forEach((start,i)=>db.prepare('INSERT INTO time_poll_options(group_id,id,poll_id,position,starts_at) VALUES(?,?,?,?,?)').run(context.groupId,newId(),id,i,start));
  recordGroupPoll(db,context,id,'created',{options:starts,deadline,time_mode:input.time_mode},stamp);botHook(db,()=>announceGroupPoll(db,context,id,time,defaults),id,onError);return id;
 },true);
}
export function voteGroupTimePoll(db:DB,context:GroupContext,id:string,input:z.infer<typeof VoteTimePoll>,time:Date,native=true){
 return withGroupTransaction(db,context,()=>{const user=actor(db,context),poll=requireGroupPoll(db,context,id),plan=preparePollVoteWithSources(poll,input,time,{options:()=>groupPollOptions(db,context,id),ballotToken:()=>groupPollBallotToken(db,context,id)},native?user.id:undefined),stamp=legacyStamp(time);
  db.prepare('INSERT INTO time_poll_ballots(group_id,poll_id,user_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(group_id,poll_id,user_id) DO UPDATE SET updated_at=excluded.updated_at').run(context.groupId,id,user.id,stamp);
  for(const c of input.choices)if(plan.active.has(c.option_id))db.prepare('INSERT INTO time_poll_votes(group_id,poll_id,user_id,option_id,choice) VALUES(?,?,?,?,?) ON CONFLICT(group_id,poll_id,user_id,option_id) DO UPDATE SET choice=excluded.choice').run(context.groupId,id,user.id,c.option_id,c.choice);
  db.prepare('UPDATE time_polls SET vote_revision=vote_revision+1 WHERE group_id=? AND id=?').run(context.groupId,id);return id;
 },true);
}
export function prepareGroupPollManagement(db:DB,context:GroupContext,id:string,input:z.infer<typeof ManageTimePoll>,time:Date,defaults:ActivityBotDefaults={}){
 return withGroupTransaction(db,context,()=>{const user=actor(db,context),poll=requireGroupPoll(db,context,id,true);
  return preparePollManagementWithSources(poll,user,input,time,{
   options:()=>groupPollOptions(db,context,id),totals:()=>groupPollTotals(db,context,id),
   respondentCount:()=>(db.prepare('SELECT count(*) AS n FROM time_poll_ballots WHERE group_id=? AND poll_id=?').get(context.groupId,id) as {n:number}).n,
   retryRow:()=>input.action==='bot_retry'?db.prepare("SELECT status,sent_at,simulated_at,last_error FROM bot_outbox WHERE group_id=? AND id=? AND poll_id=? AND channel='group'").get(context.groupId,input.outbox_id,id) as {status:string;sent_at:string|null;simulated_at:string|null;last_error:string}|undefined:undefined,
   hasPending:()=>!!db.prepare("SELECT 1 FROM bot_outbox WHERE group_id=? AND poll_id=? AND status IN ('pending','sending')").get(context.groupId,id),
   retryNotice:()=>prepareGroupPollAnnouncement(db,context,id,time,defaults),
  });
 });
}
export function manageGroupTimePoll(db:DB,context:GroupContext,id:string,input:z.infer<typeof ManageTimePoll>,time:Date,defaults:ActivityBotDefaults={},onError:(id:string)=>void=()=>{}){
 return withGroupTransaction(db,context,()=>{const user=actor(db,context),plan=prepareGroupPollManagement(db,context,id,input,time,defaults),poll=plan.poll,stamp=legacyStamp(time),details:z.infer<typeof PollHistoryDetails>={reason:input.reason};
  const skip=(message:string)=>db.prepare("UPDATE bot_outbox SET status='skipped',last_error=? WHERE group_id=? AND poll_id=? AND status='pending'").run(message,context.groupId,id);
  if(input.action==='remove'){db.prepare("UPDATE time_polls SET status='deleted',bot_enabled=0,revision=revision+1 WHERE group_id=? AND id=?").run(context.groupId,id);skip('时间投票已删除');recordGroupPoll(db,context,id,input.action,{previous_status:poll.status},stamp);return id;}
  if(input.action==='close')db.prepare("UPDATE time_polls SET status='closed' WHERE group_id=? AND id=?").run(context.groupId,id);
  else if(input.action==='extend'){db.prepare("UPDATE time_polls SET deadline=?,status='open' WHERE group_id=? AND id=?").run(plan.deadline!,context.groupId,id);details.deadline=plan.deadline!;}
  else if(input.action==='cancel')db.prepare("UPDATE time_polls SET status='cancelled',reason=?,decided_at=? WHERE group_id=? AND id=?").run(input.reason,stamp,context.groupId,id);
  else if(input.action==='bot_sync'){db.prepare('UPDATE time_polls SET bot_enabled=? WHERE group_id=? AND id=?').run(Number(input.bot_enabled),context.groupId,id);details.bot_enabled=input.bot_enabled;if(input.bot_enabled)botHook(db,()=>announceGroupPoll(db,context,id,time,defaults,'sync:'+poll.revision),id,onError);else skip('投票已关闭群同步');}
  else if(input.action==='bot_retry'){if(!plan.retryNotice||!enqueueGroupPollAnnouncement(db,context,id,time,plan.retryNotice,'retry:'+randomUUID().replaceAll('-',''),defaults))throw withApiError(new DomainError('POLL_BOT_DISABLED','管理員尚未開啟此類通知或未設定目標群',409));}
  else if(input.action==='finalize'){
   const f=plan.finalization!,event=createGroupActivity(db,context,{values:ActivityArrangementInput.parse({title:poll.title,category:poll.category,location:poll.location,description:poll.description,timezone:poll.timezone,durationHours:f.duration_hours,capacity:poll.capacity,minimumParticipants:poll.minimum_participants,feePolicy:poll.fee_policy,startsAt:f.starts_at,deadline:f.registration_deadline,visibility:'public',botEnabled:!!poll.bot_enabled,joinOwner:true,withdrawalDeadline:null}),publish:true,confirm:true,acceptConditions:true},time,defaults,onError);
   db.prepare("UPDATE time_polls SET status='finalized',event_id=?,selected_option_id=?,reason=?,decided_at=?,result_json=?,respondent_count=? WHERE group_id=? AND id=?").run(event.id,input.option_id,input.reason,stamp,JSON.stringify(f.counts),f.respondent_count,context.groupId,id);
   const voters=db.prepare("SELECT b.user_id FROM time_poll_ballots b JOIN group_memberships m ON m.group_id=b.group_id AND m.user_id=b.user_id WHERE b.group_id=? AND b.poll_id=? AND b.user_id!=? AND m.status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=b.user_id)").all(context.groupId,id,user.id) as {user_id:string}[];
   for(const row of voters)addGroupNotification(db,context,event.id,row.user_id,'time_poll_finalized',poll.title+' 的时间已确定，请查看安排后报名',stamp);
   Object.assign(details,{event_id:event.id,option_id:input.option_id,counts:f.counts,starts_at:f.starts_at,duration_hours:f.duration_hours});
  }
  if(['close','cancel','finalize'].includes(input.action))skip('投票已截止、定案或取消');
  db.prepare('UPDATE time_polls SET revision=revision+1 WHERE group_id=? AND id=?').run(context.groupId,id);recordGroupPoll(db,context,id,input.action,details,stamp);return id;
 },true);
}
