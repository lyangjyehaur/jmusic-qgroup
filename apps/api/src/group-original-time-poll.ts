import {randomBytes,randomUUID} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {PollCounts,PollHistoryDetails} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import {hash} from './security';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {readOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';
import {recordOriginalPollCommandReceipt} from './group-original-poll-receipts';
import {originalActivityBotPolicy} from './group-original-activity-bot';
import {createOriginalActivityDraft} from './group-original-activity-draft-business';
import {originalActivityAccessEvent} from './group-original-activity-access';
import {legacyStamp} from './activity-arrangements';
import {botActivityURL,type ActivityBotDefaults} from './activity-bot';
import {activityBotPayload,activityReminderKinds,activityReminderPlan,botShareable,composeActivityBotMessage,formatActivityBotRoster,rosterKinds,type ActivityBotKind} from './activity-bot-message';
import {pollAvailable,pollViewWithSources,type PollRow,type PollCandidate,type PollViewSources} from './time-poll-context';
import {preparePollVoteWithSources,preparePollManagementWithSources,type preparePollVote,type preparePollManagement,type preparePollCreation} from './time-poll-command';
import {composeTimePollBotMessage,pollShareable} from './time-poll-bot';

/** Only the private retained registrar can supply this immutable request binding.
 * Original account authority and protocol are preserved without enrolling the
 * account in a group or minting a public/group/scheduler context. */
export function createOriginalTimePoll(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,defaults:ActivityBotDefaults={}){
 const groupId=originalAdministrationGroup(db,binding,request);
 function group(){
  if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original poll namespace changed');
  if(!db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(groupId))throw withApiError(new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404));
  return groupId;
 }
 function read(id:string,allowDeleted=false){
  const row=db.prepare('SELECT * FROM time_polls WHERE group_id=? AND id=?').get(group(),id) as (PollRow&{group_id:string})|undefined;
  if(!row||!allowDeleted&&row.status==='deleted')throw withApiError(new DomainError('POLL_NOT_FOUND','找不到時間投票或已刪除',404));
  const {group_id,...poll}=row;void group_id;return poll;
 }
 const options=(id:string)=>db.prepare('SELECT id,starts_at FROM time_poll_options WHERE group_id=? AND poll_id=? ORDER BY position').all(group(),id) as PollCandidate[];
 function totals(poll:PollRow):Record<string,z.infer<typeof PollCounts>>{
  if(poll.result_json)return z.record(z.string(),PollCounts).parse(JSON.parse(poll.result_json));
  const counts=Object.fromEntries(options(poll.id).map(o=>[o.id,{yes:0,maybe:0,no:0}]));
  for(const row of db.prepare('SELECT option_id,choice,count(*) AS n FROM time_poll_votes WHERE group_id=? AND poll_id=? GROUP BY option_id,choice').all(group(),poll.id) as {option_id:string;choice:'yes'|'maybe'|'no';n:number}[])counts[row.option_id]![row.choice]=row.n;
  return counts;
 }
 const policy=()=>originalActivityBotPolicy(db,binding,request,defaults).config;
 const verifyReceipt=(userId:string,key:string,signature:string)=>readOriginalActivityCommandReceipt(db,binding,request,userId,key,signature);
 function ballotToken(id:string,userId:string){
  const ballot=db.prepare('SELECT updated_at FROM time_poll_ballots WHERE group_id=? AND poll_id=? AND user_id=?').get(group(),id,userId)??null;
  const votes=db.prepare('SELECT option_id,choice FROM time_poll_votes WHERE group_id=? AND poll_id=? AND user_id=? ORDER BY option_id').all(group(),id,userId);
  const originals=db.prepare(`SELECT r.request_key,r.signature FROM request_results r
   WHERE r.user_id=? AND CASE WHEN json_valid(r.response_json) THEN json_extract(r.response_json,'$.id') END=?
   AND (EXISTS(SELECT 1 FROM group_request_result_scopes s WHERE s.user_id=r.user_id AND s.request_key=r.request_key AND s.scope_kind='group' AND s.group_id=?)
    OR EXISTS(SELECT 1 FROM group_legacy_request_sources p WHERE p.user_id=r.user_id AND p.request_key=r.request_key AND p.group_id=?))
   ORDER BY r.request_key`).all(userId,id,groupId,groupId) as {request_key:string;signature:string}[];
  for(const row of originals)verifyReceipt(userId,row.request_key,row.signature);
  const native=db.prepare(`SELECT r.request_key,r.signature FROM group_request_results r
   JOIN group_poll_operations o ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key
   WHERE r.group_id=? AND r.user_id=? AND o.poll_id=? ORDER BY r.request_key`).all(groupId,userId,id) as {request_key:string;signature:string}[];
  const keys=new Set(originals.map(row=>row.request_key)),aliases=new Set(originals.filter(row=>row.signature.startsWith('poll-create-intent:')).map(row=>'intent:poll:'+hash(groupId+':'+row.request_key)));
  const receipts=[...originals,...native.filter(row=>!keys.has(row.request_key)&&!aliases.has(row.request_key))].sort((a,b)=>a.request_key<b.request_key?-1:a.request_key>b.request_key?1:0);
  return hash(JSON.stringify(['time-poll-ballot-v1',id,userId,ballot,votes,receipts]));
 }
 function view(poll:PollRow,viewer:string|null,time:Date){
  group();const id=poll.id;
  return pollViewWithSources(poll,viewer,time,{
   totals:()=>totals(poll),options:()=>options(id),
   votes:user=>Object.fromEntries((db.prepare('SELECT option_id,choice FROM time_poll_votes WHERE group_id=? AND poll_id=? AND user_id=?').all(groupId,id,user) as {option_id:string;choice:string}[]).map(v=>[v.option_id,v.choice])),
   event:()=>poll.event_id?db.prepare('SELECT status,starts_at,duration_hours,timezone FROM events WHERE group_id=? AND id=?').get(groupId,poll.event_id) as ReturnType<PollViewSources['event']>:undefined,
   botPolicy:policy,ballotToken:user=>ballotToken(id,user),
   respondentCount:()=>(db.prepare('SELECT count(*) AS n FROM time_poll_ballots WHERE group_id=? AND poll_id=?').get(groupId,id) as {n:number}).n,
   ownerName:()=>(db.prepare('SELECT nickname FROM users WHERE id=?').get(poll.owner_id) as {nickname:string}).nickname,
   deliveries:()=>db.prepare("SELECT id,status,attempts,last_error,created_at,sent_at,simulated_at FROM bot_outbox WHERE group_id=? AND poll_id=? AND channel='group' ORDER BY id DESC LIMIT 12").all(groupId,id) as ReturnType<PollViewSources['deliveries']>,
   respondents:()=>db.prepare('SELECT b.user_id,b.updated_at,u.nickname FROM time_poll_ballots b JOIN users u ON u.id=b.user_id WHERE b.group_id=? AND b.poll_id=? ORDER BY b.updated_at').all(groupId,id) as ReturnType<PollViewSources['respondents']>,
   history:()=>db.prepare('SELECT action,details_json,created_at FROM time_poll_history WHERE group_id=? AND poll_id=? ORDER BY id').all(groupId,id) as ReturnType<PollViewSources['history']>,
  });
 }
 function target(id:string){if(db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id!=? AND platform_group_id=?').get(group(),id))throw Error('Original bot destination belongs to another group');}
 function announcement(poll:PollRow,time:Date){
  const config=policy(),kind='time_poll_published';
  if(!config.enabled||!config.broadcast_kinds.includes(kind)||!pollShareable(poll,time))return;
  const destination=config.groups===null?'':config.groups.find(g=>g.broadcast)?.id;if(destination===undefined)return;
  const candidates=options(poll.id).filter(o=>pollAvailable(o,poll,time));if(!candidates.length)return;
  target(destination);return {target:destination,payload:composeTimePollBotMessage(poll,candidates,config,defaults).payload};
 }
 function enqueue(poll:PollRow,time:Date,notice:NonNullable<ReturnType<typeof announcement>>,fact:string){
  group();target(notice.target);const kind='time_poll_published';
  return db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,poll_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(?,NULL,?,?,?,'group',?,?,'pending',?)")
   .run(groupId,poll.id,kind,hash(kind+'\ngroup\n'+notice.target+'\n\n'+fact).slice(0,32),notice.target,JSON.stringify(notice.payload),legacyStamp(time)).changes>0;
 }
 function prepareVote(poll:PollRow,input:Parameters<typeof preparePollVote>[2],time:Date,nativeUserId?:string){
  return preparePollVoteWithSources(poll,input,time,{options:()=>options(poll.id),ballotToken:user=>ballotToken(poll.id,user)},nativeUserId);
 }
 function prepareManagement(poll:PollRow,user:Parameters<typeof preparePollManagement>[2],input:Parameters<typeof preparePollManagement>[3],time:Date){
  return preparePollManagementWithSources(poll,user,input,time,{
   options:()=>options(poll.id),totals:()=>totals(poll),
   respondentCount:()=>(db.prepare('SELECT count(*) AS n FROM time_poll_ballots WHERE group_id=? AND poll_id=?').get(group(),poll.id) as {n:number}).n,
   retryRow:()=>input.action==='bot_retry'?db.prepare("SELECT status,sent_at,simulated_at,last_error FROM bot_outbox WHERE group_id=? AND id=? AND poll_id=? AND channel='group'").get(group(),input.outbox_id,poll.id) as {status:string;sent_at:string|null;simulated_at:string|null;last_error:string}|undefined:undefined,
   hasPending:()=>!!db.prepare("SELECT 1 FROM bot_outbox WHERE group_id=? AND poll_id=? AND status IN ('pending','sending')").get(group(),poll.id),
   retryNotice:()=>announcement(poll,time),
  });
 }
 function transaction(){group();if(!db.inTransaction)throw Error('Original poll business requires its receipt transaction');}
 function list(page:number,period:'active'|'history'){
  const clause=period==='active'?"status IN ('open','closed')":"status IN ('finalized','cancelled')";
  return (db.prepare('SELECT id FROM time_polls WHERE group_id=? AND '+clause+' ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ?').all(group(),(page-1)*20) as {id:string}[]).map(row=>read(row.id));
 }
 function executeCreation(plan:ReturnType<typeof preparePollCreation>,user:{id:string;nickname:string},time:Date,hook:(work:()=>unknown)=>void){
  transaction();const {input,starts,deadline}=plan,id=randomBytes(8).toString('hex'),stamp=legacyStamp(time);
  db.prepare('INSERT INTO time_polls(group_id,id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,created_at,time_mode,bot_enabled) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(groupId,id,user.id,input.title,input.category,input.location,input.description,input.timezone,input.time_mode==='date'?0:input.duration_hours,input.capacity,input.minimum_participants,input.fee_policy,deadline,stamp,input.time_mode,Number(input.bot_enabled));
  starts.forEach((start,i)=>db.prepare('INSERT INTO time_poll_options(group_id,id,poll_id,position,starts_at) VALUES(?,?,?,?,?)').run(groupId,randomBytes(8).toString('hex'),id,i,start));
  db.prepare('INSERT INTO time_poll_history(group_id,poll_id,actor_id,action,details_json,created_at) VALUES(?,?,?,\'created\',?,?)')
   .run(groupId,id,user.id,JSON.stringify(PollHistoryDetails.parse({options:starts,deadline,time_mode:input.time_mode})),stamp);
  hook(()=>{const poll=read(id),notice=announcement(poll,time);if(notice)enqueue(poll,time,notice,'poll:'+id);});
  return id;
 }
 function executeVote(plan:ReturnType<typeof prepareVote>,user:{id:string},time:Date){
  transaction();const {poll,input,active}=plan,stamp=legacyStamp(time);
  db.prepare('INSERT INTO time_poll_ballots(group_id,poll_id,user_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(group_id,poll_id,user_id) DO UPDATE SET updated_at=excluded.updated_at').run(groupId,poll.id,user.id,stamp);
  for(const c of input.choices)if(active.has(c.option_id))db.prepare('INSERT INTO time_poll_votes(group_id,poll_id,user_id,option_id,choice) VALUES(?,?,?,?,?) ON CONFLICT(group_id,poll_id,user_id,option_id) DO UPDATE SET choice=excluded.choice').run(groupId,poll.id,user.id,c.option_id,c.choice);
  db.prepare('UPDATE time_polls SET vote_revision=vote_revision+1 WHERE group_id=? AND id=?').run(groupId,poll.id);
 }
 function executeManagement(plan:ReturnType<typeof prepareManagement>,user:{id:string;nickname:string},time:Date,hook:(work:()=>unknown)=>void){
  transaction();const {poll,input}=plan,id=poll.id,stamp=legacyStamp(time),details:z.infer<typeof PollHistoryDetails>={reason:input.reason};
  const record=(value:z.infer<typeof PollHistoryDetails>)=>db.prepare('INSERT INTO time_poll_history(group_id,poll_id,actor_id,action,details_json,created_at) VALUES(?,?,?,?,?,?)').run(groupId,id,user.id,input.action,JSON.stringify(PollHistoryDetails.parse(value)),stamp);
  const skip=(message:string)=>db.prepare("UPDATE bot_outbox SET status='skipped',last_error=? WHERE group_id=? AND poll_id=? AND status IN ('pending','sending')").run(message,groupId,id);
  if(input.action==='remove'){db.prepare("UPDATE time_polls SET status='deleted',bot_enabled=0,revision=revision+1 WHERE group_id=? AND id=?").run(groupId,id);skip('时间投票已删除');record({previous_status:poll.status});return;}
  if(input.action==='close')db.prepare("UPDATE time_polls SET status='closed' WHERE group_id=? AND id=?").run(groupId,id);
  else if(input.action==='extend'){db.prepare("UPDATE time_polls SET deadline=?,status='open' WHERE group_id=? AND id=?").run(plan.deadline!,groupId,id);details.deadline=plan.deadline!;}
  else if(input.action==='cancel')db.prepare("UPDATE time_polls SET status='cancelled',reason=?,decided_at=? WHERE group_id=? AND id=?").run(input.reason,stamp,groupId,id);
  else if(input.action==='bot_sync'){
   db.prepare('UPDATE time_polls SET bot_enabled=? WHERE group_id=? AND id=?').run(Number(input.bot_enabled),groupId,id);details.bot_enabled=input.bot_enabled;
   if(input.bot_enabled)hook(()=>{const notice=announcement({...poll,bot_enabled:1},time);return !!notice&&enqueue(poll,time,notice,'sync:'+poll.revision);});else skip('投票已关闭群同步');
  }else if(input.action==='bot_retry'){
   if(!plan.retryNotice||!enqueue(poll,time,plan.retryNotice,'retry:'+randomUUID().replaceAll('-','')))throw withApiError(new DomainError('POLL_BOT_DISABLED','管理員尚未開啟此類通知或未設定目標群',409));
  }else if(input.action==='finalize'){
   const f=plan.finalization!,event=createOriginalActivityDraft(db,binding,request,user,{values:{title:poll.title,category:poll.category as Parameters<typeof createOriginalActivityDraft>[4]['values']['category'],location:poll.location,description:poll.description,timezone:poll.timezone,durationHours:f.duration_hours,capacity:poll.capacity,minimumParticipants:poll.minimum_participants,feePolicy:poll.fee_policy,startsAt:f.starts_at,deadline:f.registration_deadline,visibility:'public',botEnabled:!!poll.bot_enabled,joinOwner:true,withdrawalDeadline:null},publish:true,confirm:true,acceptConditions:true},time,defaults,()=>{},eventId=>hook(()=>publication(eventId,time))).id;
   db.prepare("UPDATE time_polls SET status='finalized',event_id=?,selected_option_id=?,reason=?,decided_at=?,result_json=?,respondent_count=? WHERE group_id=? AND id=?").run(event,input.option_id,input.reason,stamp,JSON.stringify(f.counts),f.respondent_count,groupId,id);
   for(const row of db.prepare('SELECT user_id FROM time_poll_ballots WHERE group_id=? AND poll_id=? AND user_id!=?').all(groupId,id,user.id) as {user_id:string}[])db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'time_poll_finalized',?,?)").run(groupId,row.user_id,event,poll.title+' 的时间已确定，请查看安排后报名',stamp);
   Object.assign(details,{event_id:event,option_id:input.option_id,counts:f.counts,starts_at:f.starts_at,duration_hours:f.duration_hours});
  }
  if(['close','cancel','finalize'].includes(input.action))skip('投票已截止、定案或取消');
  db.prepare('UPDATE time_polls SET revision=revision+1 WHERE group_id=? AND id=?').run(groupId,id);record(details);
 }
 /** A newly created event uses original account names, reminder ordering,
  * URLs, policy and queue bytes. Its private binding supplies no new grants. */
 function publication(id:string,time:Date){
  group();const state=()=>originalActivityBotPolicy(db,binding,request,defaults);if(!state().config.enabled)return;
  const event=originalActivityAccessEvent(db,binding,request,id);if(!event)return;
  const counts=()=>db.prepare("SELECT COALESCE(SUM(status='confirmed'),0) AS confirmed,COALESCE(SUM(status='waiting'),0) AS waiting,COALESCE(SUM(confirmation_state='pending' AND status IN ('confirmed','waiting','tentative')),0) AS pending FROM attendees WHERE group_id=? AND event_id=?").get(groupId,id) as {confirmed:number;waiting:number;pending:number};
  function message(kind:ActivityBotKind,config:ReturnType<typeof policy>){
   const people=db.prepare("SELECT a.id,COALESCE(u.nickname,a.name) AS nickname,a.status FROM attendees a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id WHERE a.group_id=? AND a.event_id=? AND a.status IN ('confirmed','waiting') ORDER BY p.seq,a.seq").all(groupId,id) as {id:string;nickname:string;status:string}[];
   return composeActivityBotMessage(event!,kind,config,time,{counts:counts(),settlement:null,settlementVersion:0,previousStartsAt:'',roster:rosterKinds.has(kind)?formatActivityBotRoster(people):[]},action=>botActivityURL(id,action,defaults));
  }
  function send(kind:ActivityBotKind,config:ReturnType<typeof policy>,planned:NonNullable<ReturnType<typeof message>>,opts:{factKey:string;dueAt?:string;scheduleKey?:string}){
   if(!config.enabled||!config.broadcast_kinds.includes(kind)||!botShareable(event!))return false;
   const destination=config.groups===null?'':config.groups.find(g=>g.broadcast)?.id;if(destination===undefined)return false;target(destination);
   return db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'group',?,?,?,'pending',?,NULL,NULL)").run(groupId,id,kind,hash(kind+'\ngroup\n'+destination+'\n\n'+opts.factKey).slice(0,32),destination,JSON.stringify(activityBotPayload(event!,planned,opts,defaults.keyboard)),opts.dueAt??null,legacyStamp(time)).changes>0;
  }
  function schedule(){const s=state();for(const kind of activityReminderKinds){const plan=activityReminderPlan(event!,kind,s.config);let retained=false;
   for(const row of db.prepare('SELECT id,payload_json,status,last_error,simulated_at FROM bot_outbox WHERE group_id=? AND event_id=? AND kind=?').all(groupId,id,kind) as {id:number;payload_json:string;status:string;last_error:string;simulated_at:string|null}[]){let key:unknown=null;try{key=JSON.parse(row.payload_json)?._schedule_key;}catch{}
    if((!plan||key!==plan.key)&&['pending','sending'].includes(row.status))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='安排或群同步设置已变更，旧提醒作废' WHERE group_id=? AND id=?").run(groupId,row.id);
    else if(plan&&key===plan.key&&(row.status!=='skipped'||row.last_error==='dry-run'||row.simulated_at))retained=true;
   }
   if(plan&&Date.parse(plan.due)>time.getTime()&&!retained){const planned=message(kind,s.config);if(planned)send(kind,s.config,planned,{dueAt:plan.due,scheduleKey:plan.key,factKey:'schedule:'+plan.key+':revision:'+event!.revision+':config:'+s.revision});}
  }}
  if(!botShareable(event))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE group_id=? AND event_id=? AND channel='group' AND status IN ('pending','sending')").run(groupId,id);
  schedule();if(event.lifecycle!=='draft'){const s=state(),planned=message('activity_published',s.config);if(planned&&send('activity_published',s.config,planned,{factKey:'revision:'+event.revision}))schedule();}
 }
 function recordReceipt(userId:string,key:string,signature:string,result:unknown,stamp:string,id:string,operation:'create'|'vote'|'manage',action:string|null=null,status=200){
  transaction();read(id,true);recordOriginalPollCommandReceipt(db,binding,request,userId,key,signature,result,stamp,id,operation,action,status);
 }
 return {read,view,list,policy,announcement,prepareVote,prepareManagement,executeCreation,executeVote,executeManagement,verifyReceipt,recordReceipt};
}
