import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {PollCounts} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import {hash} from './security';
import {isOriginalSiteGroup} from './group-legacy-identity';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';
import {pollViewWithSources,type PollRow,type PollCandidate,type PollViewSources} from './time-poll-context';
import {requirePollOwner} from './time-poll-command';
import {groupActivityBotPolicy} from './group-activity-bot';
import type {ActivityBotDefaults} from './activity-bot';
export function requireGroupPoll(db:DB,context:GroupContext,id:string,owner=false,allowDeleted=false){
 return withGroupTransaction(db,context,()=>{
  if(!['member','public','bot'].includes(context.authority))throw withApiError(new DomainError('POLL_NOT_FOUND','找不到時間投票或沒有存取權限',404));
  const poll=db.prepare('SELECT * FROM time_polls WHERE group_id=? AND id=?').get(context.groupId,id) as PollRow|undefined;
  if(!poll||poll.status==='deleted'&&(!allowDeleted||context.authority!=='member'||poll.owner_id!==context.actorId))throw withApiError(new DomainError('POLL_NOT_FOUND','找不到時間投票或已刪除',404));
  if(owner){if(context.authority!=='member')throw withApiError(new DomainError('POLL_PERMISSION','只有發起者可以管理時間投票',403));requirePollOwner(poll,context.actorId);}
  return poll;
 });
}
export function groupPollOptions(db:DB,context:GroupContext,id:string){
 return withGroupTransaction(db,context,()=>{requireGroupPoll(db,context,id,false,true);return db.prepare('SELECT id,starts_at FROM time_poll_options WHERE group_id=? AND poll_id=? ORDER BY position').all(context.groupId,id) as PollCandidate[];});
}
export function groupPollTotals(db:DB,context:GroupContext,id:string):Record<string,z.infer<typeof PollCounts>>{
 return withGroupTransaction(db,context,()=>{const poll=requireGroupPoll(db,context,id,false,true);if(poll.result_json)return z.record(z.string(),PollCounts).parse(JSON.parse(poll.result_json));
  const counts=Object.fromEntries(groupPollOptions(db,context,id).map(o=>[o.id,{yes:0,maybe:0,no:0}]));
  for(const row of db.prepare('SELECT option_id,choice,count(*) AS n FROM time_poll_votes WHERE group_id=? AND poll_id=? GROUP BY option_id,choice').all(context.groupId,id) as {option_id:string;choice:'yes'|'maybe'|'no';n:number}[])counts[row.option_id]![row.choice]=row.n;
  return counts;
 });
}
export function groupPollBallotToken(db:DB,context:GroupContext,id:string,userId=context.actorId){
 return withGroupTransaction(db,context,()=>{requireGroupPoll(db,context,id,false,true);if(context.authority!=='member'||userId!==context.actorId)throw withApiError(new DomainError('POLL_PERMISSION','只能核對本人的投票',403));
  const ballot=db.prepare('SELECT updated_at FROM time_poll_ballots WHERE group_id=? AND poll_id=? AND user_id=?').get(context.groupId,id,userId)??null;
  const votes=db.prepare('SELECT option_id,choice FROM time_poll_votes WHERE group_id=? AND poll_id=? AND user_id=? ORDER BY option_id').all(context.groupId,id,userId);
  const receipts=db.prepare('SELECT r.request_key,r.signature FROM group_request_results r JOIN group_poll_operations o ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key WHERE r.group_id=? AND r.user_id=? AND o.poll_id=? ORDER BY r.request_key').all(context.groupId,userId,id) as {request_key:string;signature:string}[];
  if(isOriginalSiteGroup(db,context)){
   // Opaque original receipts stay read-only. Their frozen provenance can
   // preserve a ballot token without granting replay or adoption authority.
   const frozen=db.prepare(`SELECT r.*,p.receipt_digest FROM group_legacy_request_sources p
    JOIN group_legacy_browser_sources b ON b.group_id=p.group_id AND b.source_id=p.source_id AND b.namespace='rebuild_v2'
    JOIN request_results r ON r.user_id=p.user_id AND r.request_key=p.request_key
    WHERE p.group_id=? AND p.user_id=? AND CASE WHEN json_valid(r.response_json) THEN json_extract(r.response_json,'$.id') END=?`).all(context.groupId,userId,id) as (Parameters<typeof legacyReceiptDigest>[0]&{receipt_digest:string})[];
   for(const row of frozen)if(legacyReceiptDigest(row)!==row.receipt_digest)throw withApiError(new DomainError('LEGACY_SOURCE_UNAVAILABLE','無法核對舊操作來源，請保全原紀錄；不能改用新版重送',409));
   const originals=new Set(frozen.map(r=>r.request_key)),aliases=new Set(frozen.filter(r=>r.signature.startsWith('poll-create-intent:')).map(r=>'intent:poll:'+hash(context.groupId+':'+r.request_key)));
   const combined=[...frozen.map(({request_key,signature})=>({request_key,signature})),...receipts.filter(r=>!originals.has(r.request_key)&&!aliases.has(r.request_key))].sort((a,b)=>a.request_key<b.request_key?-1:a.request_key>b.request_key?1:0);
   return hash(JSON.stringify(['time-poll-ballot-v1',id,userId,ballot,votes,combined]));
  }
  return hash(JSON.stringify(['group-time-poll-ballot-v1',context.groupId,id,userId,ballot,votes,receipts]));
 });
}
export function groupPollView(db:DB,context:GroupContext,id:string,time:Date,defaults:ActivityBotDefaults={},manage=false){
 return withGroupTransaction(db,context,()=>{const poll=requireGroupPoll(db,context,id,manage,manage),viewer=context.authority==='member'?context.actorId:null;
  return pollViewWithSources(poll,viewer,time,{
   totals:()=>groupPollTotals(db,context,id),options:()=>groupPollOptions(db,context,id),
   votes:user=>Object.fromEntries((db.prepare('SELECT option_id,choice FROM time_poll_votes WHERE group_id=? AND poll_id=? AND user_id=?').all(context.groupId,id,user) as {option_id:string;choice:string}[]).map(v=>[v.option_id,v.choice])),
   event:()=>poll.event_id?db.prepare('SELECT status,starts_at,duration_hours,timezone FROM events WHERE group_id=? AND id=?').get(context.groupId,poll.event_id) as ReturnType<PollViewSources['event']>:undefined,
   botPolicy:()=>groupActivityBotPolicy(db,context,defaults).config,ballotToken:user=>groupPollBallotToken(db,context,id,user),
   respondentCount:()=>(db.prepare('SELECT count(*) AS n FROM time_poll_ballots WHERE group_id=? AND poll_id=?').get(context.groupId,id) as {n:number}).n,
   ownerName:()=>(db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(context.groupId,poll.owner_id) as {nickname:string}|undefined)?.nickname??'已退出帳號',
   deliveries:()=>db.prepare("SELECT id,status,attempts,last_error,created_at,sent_at,simulated_at FROM bot_outbox WHERE group_id=? AND poll_id=? AND channel='group' ORDER BY id DESC LIMIT 12").all(context.groupId,id) as ReturnType<PollViewSources['deliveries']>,
   respondents:()=>db.prepare('SELECT b.user_id,b.updated_at,COALESCE(p.nickname,?) AS nickname FROM time_poll_ballots b LEFT JOIN group_member_profiles p ON p.group_id=b.group_id AND p.user_id=b.user_id WHERE b.group_id=? AND b.poll_id=? ORDER BY b.updated_at').all('已退出帳號',context.groupId,id) as ReturnType<PollViewSources['respondents']>,
   history:()=>db.prepare('SELECT action,details_json,created_at FROM time_poll_history WHERE group_id=? AND poll_id=? ORDER BY id').all(context.groupId,id) as ReturnType<PollViewSources['history']>,
  });
 });
}
