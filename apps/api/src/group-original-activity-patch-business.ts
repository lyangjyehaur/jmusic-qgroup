import { optionalEffect } from './optional-effect';
import {randomBytes,randomUUID} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import type {ActivityArrangementInput} from '@qgroup/contracts';
import type {z} from 'zod';
import {activityState,DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {isActivityAdministrator,eventSnapshot,arrangementSnapshot,validateArrangementValues,legacyStamp,type EventRow} from './activity-arrangements';
import {planActivityEdit,type prepareActivityEdit} from './activity-edit-command';
import {lifecycleBlocker,lifecycleRequiresReason,type prepareActivityLifecycle} from './activity-lifecycle';
import {allocateActivity,rosterDelta} from './activity-publish';
import {botShareable,type ActivityBotDefaults} from './activity-bot';
import type {RetryNotice} from './bot-delivery-command';
import {createOriginalActivityPatchBot} from './group-original-activity-patch-bot';
import {originalActivityBotPolicy} from './group-original-activity-bot';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent} from './group-original-activity-access';
import {groupPeopleSnapshot,type groupActivityPeople} from './group-activity-arrangements';

const labels={category:'类型',starts_at:'时间',duration_hours:'时长',location:'地点',description:'注意事项',withdrawal_deadline:'退出期限',timezone:'时区',fee_policy:'费用规则'};
/** Original patch business is authorized by its registrar; no public group key
 * can enter this repository. It preserves decoded legacy commands and audit order. */
export function createOriginalActivityPatchBusiness(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest){
 const groupId=originalAdministrationGroup(db,binding,request);
 const bound=()=>{if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original activity patch namespace changed');};
 const read=(id:string)=>{
  const row=originalActivityAccessEvent(db,binding,request,id) as (EventRow&{group_id:string;invite_token:string|null})|undefined;
  if(!row)return;const {group_id,...event}=row;void group_id;return event;
 };
 const required=()=>{bound();if(!db.inTransaction)throw Error('Original patch business requires its receipt transaction');};
 const readPeople=(id:string)=>{bound();return db.prepare(`SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,m.nickname AS manager_name,p.queue_mode
  FROM attendees a JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id
  LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq`)
  .all(groupId,id) as ReturnType<typeof groupActivityPeople>;};
 const snapshot=(id:string)=>groupPeopleSnapshot(readPeople(id));
 function scopes(event:Pick<EventRow,'id'|'owner_id'>,userId:string){
  bound();if(event.owner_id===userId||isActivityAdministrator(db,userId))return new Set(['owner','schedule','roster','attendance','settlement']);
  const row=db.prepare('SELECT permissions_json FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').get(groupId,event.id,userId) as {permissions_json:string}|undefined;
  const values:unknown=row?JSON.parse(row.permissions_json):[];if(!Array.isArray(values)||values.some(value=>typeof value!=='string'))throw Error('Invalid stored event scopes');return new Set(values as string[]);
 }
 function access(id:string,userId:string){
  const event=read(id),missing=()=>withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));if(!event||event.status==='deleted')throw missing();
  let allowed=event.visibility==='public'||scopes(event,userId).has('owner');if(event.lifecycle==='draft')allowed=scopes(event,userId).size>0;
  else if(!allowed)allowed=!!db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').get(groupId,id,userId);
  if(!allowed)throw missing();return event;
 }
 const canAssist=(event:EventRow,userId:string)=>['scheduled','ongoing'].includes(event.lifecycle)&&!event.archived_at&&isActivityAdministrator(db,userId);
 function prepareEdit(event:EventRow,user:{id:string;nickname:string},values:z.infer<typeof ActivityArrangementInput>,reason:string,time:Date,assisted:boolean){
  if(!scopes(event,user.id).has('schedule')&&!canAssist(event,user.id))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
  return planActivityEdit(event,values,reason,time,{owner:scopes(event,user.id).has('owner'),
   hasSettlement:!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(groupId,event.id),assisted,
   confirmed:(db.prepare("SELECT count(*) AS n FROM attendees WHERE group_id=? AND event_id=? AND status='confirmed'").get(groupId,event.id) as {n:number}).n,
   hasActivePeople:!!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND status IN ('confirmed','waiting','tentative')").get(groupId,event.id)});
 }
 function prepareLifecycle(event:EventRow,userId:string,action:Parameters<typeof prepareActivityLifecycle>[3],reason:string,time:Date){
  access(event.id,userId);if(!scopes(event,userId).has(['cancel','archive','unarchive','formation','remove'].includes(action)?'owner':'schedule'))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
  let removalBlocker='';if(action==='remove'){
   for(const table of ['settlements','settlement_history','finance_entries','finance_reports'])if(db.prepare('SELECT 1 FROM '+table+' WHERE group_id=? AND event_id=? LIMIT 1').get(groupId,event.id)){removalBlocker='已有結算或款項記錄，請保留活動並使用歸檔';break;}
   if(!removalBlocker&&db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND (user_id IS NULL OR user_id!=? OR manager_id!=?) LIMIT 1').get(groupId,event.id,event.owner_id,event.owner_id))removalBlocker='已有其他人的報名記錄（含退出或代報名），請保留活動';
   if(!removalBlocker&&db.prepare('SELECT 1 FROM event_roles WHERE group_id=? AND event_id=? LIMIT 1').get(groupId,event.id))removalBlocker='已有協辦參與管理，請保留活動';
  }
  const blocked=lifecycleBlocker(event,action,time,{hasSettlement:['pause','resume'].includes(action)&&!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(groupId,event.id),removalBlocker});
  if(blocked)throw new DomainError('LIFECYCLE_BLOCKED',blocked,409);
  const confirmed=(db.prepare("SELECT count(*) AS n FROM attendees WHERE group_id=? AND event_id=? AND status='confirmed'").get(groupId,event.id) as {n:number}).n;
  if(lifecycleRequiresReason(event,action,confirmed)&&!reason)throw withApiError(new DomainError('LIFECYCLE_REASON',action==='cancel'?'請填寫取消原因；原名單和帳務將保留':'尚未達到最低人數，請填寫仍決定成團的原因',400));
  return {event,action,reason};
 }
 const version=(id:string)=>(db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(groupId,id) as {version:number}).version;
function executeEdit(plan:ReturnType<typeof prepareActivityEdit>,user:{id:string;nickname:string},time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void,nativeDraftAudit=false,originalAction:string|null=null){
  required();
  const {event,v,assisted,changed,reason}=plan,id=event.id,stamp=legacyStamp(time),before=eventSnapshot(event),peopleBefore=snapshot(id),bot=createOriginalActivityPatchBot(db,binding,request,()=>time,defaults);
  const hook=(work:()=>unknown)=>{optionalEffect(db,work,()=>{hookError(id);});};
  db.prepare('UPDATE events SET title=?,category=?,location=?,starts_at=?,deadline=?,capacity=?,description=?,duration_hours=?,withdrawal_deadline=?,visibility=?,timezone=?,minimum_participants=?,fee_policy=?,draft_join_owner=?,bot_enabled=? WHERE id=? AND group_id=?').run(v.title,v.category,v.location,v.startsAt,v.deadline,v.capacity,v.description,v.durationHours,v.withdrawalDeadline,v.visibility,v.timezone,v.minimumParticipants,v.feePolicy,Number(v.joinOwner),Number(v.botEnabled),id,groupId);
  if(changed.length&&event.lifecycle!=='draft'){
    const summary=changed.map(field=>labels[field]).join('、')+'已变更',version=event.conditions_version+1;
    db.prepare('UPDATE events SET conditions_version=?,change_summary=? WHERE id=? AND group_id=?').run(version,summary,id,groupId);
    db.prepare('INSERT INTO event_conditions(group_id,event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,?,?,?,?,?,?)').run(groupId,id,version,JSON.stringify(arrangementSnapshot(read(id)!)),summary+(reason?'：'+reason:''),user.nickname,stamp);
    db.prepare("UPDATE attendees SET confirmation_state='pending' WHERE event_id=? AND status IN ('confirmed','waiting','tentative') AND group_id=?").run(id,groupId);
    if(user.id===event.owner_id){
      const own=db.prepare("SELECT id FROM attendees WHERE event_id=? AND user_id=? AND status IN ('confirmed','waiting','tentative') AND group_id=?").all(id,event.owner_id,groupId) as {id:string}[];
      for(const person of own){
        db.prepare("UPDATE attendees SET confirmation_state='accepted',accepted_conditions_version=?,updated_at=? WHERE id=? AND group_id=?").run(version,stamp,person.id,groupId);
        db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,?,?)").run(groupId,person.id,id,version,user.id,user.nickname,'发起者修改安排时接受新版安排',stamp);
      }
    }
    const managers=db.prepare("SELECT DISTINCT manager_id FROM attendees WHERE event_id=? AND status IN ('confirmed','waiting','tentative') AND confirmation_state='pending' AND group_id=?").all(id,groupId) as {manager_id:string}[];
    for(const manager of managers){
      db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'conditions_changed',?,?)").run(groupId,manager.manager_id,id,v.title+'：'+summary+'，请确认本人及代报名单的安排',stamp);
      hook(()=>bot.broadcast(read(id)!,'conditions_changed'));
    }
  }
  const promoted=rebalance(read(id)!,()=>time,defaults,hookError),delta=rosterDelta(peopleBefore,snapshot(id));
  const updated=read(id)!;
  const audited=audit(event,user,assisted?'event_admin_updated':'event_'+(originalAction||'updated'),{event:before,participants:delta.prior,...(nativeDraftAudit&&event.lifecycle==='draft'?{draft_join_owner:event.draft_join_owner}:{})},{event:eventSnapshot(updated),participants:delta.current,...(nativeDraftAudit&&event.lifecycle==='draft'?{draft_join_owner:updated.draft_join_owner}:{})},reason,stamp);
  if(audited)hook(()=>bot.arrangementsUpdated(event,promoted));
  if(assisted&&JSON.stringify(before)!==JSON.stringify(eventSnapshot(updated)))db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'admin_event_updated',?,?)").run(groupId,event.owner_id,id,user.nickname+' 以管理员身份协助修改了「'+updated.title+'」：'+reason+'；请查看活动记录核对',stamp);

  return {id,revision:read(id)!.revision,removed:false};
}
function executeLifecycle(plan:ReturnType<typeof prepareActivityLifecycle>,user:{id:string;nickname:string},time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void){
  required();
  const {event}=plan,id=event.id;
  const {action,reason}=plan;
  const stamp=legacyStamp(time),before=eventSnapshot(event),peopleBefore=snapshot(id);
  let notice: {kind:string;message:string}|undefined;
  const noOp=(action==='start'&&event.lifecycle==='ongoing'&&!!event.actual_started_at)||(action==='finish'&&event.lifecycle==='ended')||(action==='cancel'&&event.lifecycle==='cancelled'&&event.cancellation_reason===reason)||(action==='formation'&&event.formation_state==='confirmed');
  if(!noOp){
    if(action==='pause'||action==='resume')db.prepare('UPDATE events SET registration_open=?,status=? WHERE id=? AND group_id=?').run(Number(action==='resume'),action==='resume'?'open':'closed',id,groupId);
    if(action==='start'){
      db.prepare("UPDATE events SET lifecycle='ongoing',actual_started_at=? WHERE id=? AND group_id=?").run(stamp,id,groupId);
      notice={kind:'event_started',message:event.title+' 已开始'};
    }
    if(action==='finish'){
      db.prepare("UPDATE events SET lifecycle='ended',actual_ended_at=?,registration_open=0,status='finished' WHERE id=? AND group_id=?").run(stamp,id,groupId);
      notice={kind:'event_finished',message:event.title+' 已结束，请核对结算'};
    }
    if(action==='cancel'){
      db.prepare("UPDATE events SET lifecycle='cancelled',registration_open=0,status='cancelled',cancellation_reason=? WHERE id=? AND group_id=?").run(reason,id,groupId);
      notice={kind:'event_cancelled',message:event.title+' 已取消：'+reason+'；费用与退款以公布的结算为准'};
    }
    if(action==='archive'||action==='unarchive')db.prepare('UPDATE events SET archived_at=? WHERE id=? AND group_id=?').run(action==='archive'?stamp:null,id,groupId);
    if(action==='formation'){
      db.prepare("UPDATE events SET formation_state='confirmed' WHERE id=? AND group_id=?").run(id,groupId);
      notice={kind:'formation_confirmed',message:event.title+' 已由发起者确认成团'};
    }
    if(action==='remove'){
      db.prepare("UPDATE events SET status='deleted',registration_open=0,bot_enabled=0 WHERE id=? AND group_id=?").run(id,groupId);
      db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已删除' WHERE event_id=? AND status IN ('pending','sending') AND group_id=?").run(id,groupId);
    }
    if(notice){
      const targets=db.prepare("SELECT manager_id AS id FROM attendees WHERE event_id=? AND status!='withdrawn' AND group_id=? UNION SELECT user_id AS id FROM event_roles WHERE event_id=? AND group_id=? ORDER BY id").all(id,groupId,id,groupId) as {id:string}[];
      for(const target of targets)db.prepare('INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,?,?,?)').run(groupId,target.id,id,notice.kind,notice.message,stamp);
    }
    const promoted=rebalance(read(id)!,()=>time,defaults,hookError),delta=rosterDelta(peopleBefore,snapshot(id));
    const changed=audit(event,user,'event_'+action,{event:before,participants:delta.prior},{event:eventSnapshot(read(id)!),participants:delta.current},reason,stamp);
    if(changed)optionalEffect(db,()=>createOriginalActivityPatchBot(db,binding,request,()=>time,defaults).lifecycleUpdated(id,action,promoted),()=>{hookError(id);});
  }
  return {id,revision:read(id)!.revision,removed:plan.action==='remove'};
}

function rebalance(event:EventRow,now:()=>Date,defaults:ActivityBotDefaults,hookError:(eventId:string)=>void){
  if(!activityState(event,now()).registrationOpen)return [];
  const people=readPeople(event.id),assignments=allocateActivity(people,event.capacity),promoted:string[]=[];
  for(const person of people)if(person.status==='waiting'&&assignments.get(person.id)==='confirmed'){
    db.prepare("UPDATE attendees SET status='confirmed',updated_at=? WHERE id=? AND group_id=?").run(legacyStamp(now()),person.id,groupId);
    db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'promoted',?,?)").run(groupId,person.manager_id,event.id,person.nickname+' 已递补为正式报名',legacyStamp(now()));
    optionalEffect(db,()=>createOriginalActivityPatchBot(db,binding,request,now,defaults).promoted(event.id,person.manager_id),()=>{hookError(event.id);});
    promoted.push(person.id);
  }
  return promoted;
}
function preparePublication(event:EventRow,user:{id:string;nickname:string},now:()=>Date,values:z.infer<typeof ActivityArrangementInput>){
  if(event.lifecycle!=='draft')throw withApiError(new DomainError('NOT_A_DRAFT','只有草稿可以發布',409));
  // Validate the stored arrangement as well as the revision supplied by the caller.
  const arrangement=validateArrangementValues({...values},now(),false,event);
  if(Date.parse(event.starts_at)<=now().getTime())throw withApiError(new DomainError('ACTIVITY_START_PASSED','請先把草稿的活動時間調整到將來',409));
  if(Date.parse(event.deadline)<=now().getTime())throw withApiError(new DomainError('ACTIVITY_DEADLINE_PASSED','報名截止已過，請先調整截止時間',409));
  if(event.archived_at||db.prepare('SELECT 1 FROM settlements WHERE event_id=? AND group_id=?').get(event.id,groupId))throw withApiError(new DomainError('ACTIVITY_LOCKED','活動已有歸檔或結算記錄，不能發布',409));
  if(db.prepare("SELECT 1 FROM attendees WHERE event_id=? AND user_id=? AND status!='withdrawn' AND group_id=?").get(event.id,user.id,groupId))throw withApiError(new DomainError('ALREADY_REGISTERED','你已報名或待確認，請先核對原報名',409));
  return arrangement;
}
function publish(event:EventRow,user:{id:string;nickname:string},now:()=>Date,values:z.infer<typeof ActivityArrangementInput>,defaults:ActivityBotDefaults,hookError:(eventId:string)=>void){
  required();
  preparePublication(event,user,now,values);
  const stamp=legacyStamp(now());
  const before=eventSnapshot(event),rosterBefore=snapshot(event.id);
  db.prepare("UPDATE events SET lifecycle='scheduled',registration_open=1,status='open',draft_join_owner=1 WHERE id=? AND group_id=?").run(event.id,groupId);
  const published=read(event.id)!;
  db.prepare('INSERT INTO event_conditions(group_id,event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,?,?,?,?,?,?)').run(groupId,event.id,published.conditions_version,JSON.stringify(arrangementSnapshot(published)),'初始安排',user.nickname,stamp);
  const partyId=randomBytes(8).toString('hex'),personId=randomBytes(8).toString('hex');
  const allocation=allocateActivity(readPeople(event.id),event.capacity,[personId]);const status=allocation.get(personId)!;
  db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,'individual',?)").run(groupId,partyId,event.id,user.id,stamp);
  db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,?,?,?,?,?,?,'','self',?,?,?,?, 'accepted')").run(groupId,personId,event.id,user.id,user.id,partyId,user.nickname,status,stamp,stamp,published.conditions_version);
  db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)").run(groupId,personId,event.id,published.conditions_version,user.id,user.nickname,stamp);
  db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,event.id,user.id,stamp);
  const bot=createOriginalActivityPatchBot(db,binding,request,now,defaults);
  rebalance(published,now,defaults,hookError);
  const after=snapshot(event.id),delta=rosterDelta(rosterBefore,after);
  audit(published,user,'signup',{participants:delta.prior},{participants:delta.current},'',stamp);
  audit(event,user,'event_publish',{event:before,participants:delta.prior},{event:eventSnapshot(read(event.id)!),participants:delta.current},'',stamp);
  // Publication includes the final auto-signup roster. No duplicate signup broadcast.
  optionalEffect(db,()=>bot.publication(event.id),()=>{hookError(event.id);});
  return {id:event.id,revision:read(event.id)!.revision,removed:false};
}
function requireRetryDestination(target:string){
 bound();
 if(db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id!=? AND platform_group_id=?').get(groupId,target))throw new DomainError('BOT_RETRY_BLOCKED','原通知目的地已屬於其他群，無法重送',409);
}
function prepareRetry(event:EventRow,id:number,time:Date,defaults:ActivityBotDefaults){
 const config=originalActivityBotPolicy(db,binding,request,defaults).config;
 if(!config.enabled||!botShareable(event))throw new DomainError('BOT_RETRY_BLOCKED','目前活動未開啟公開群同步，無法重送',409);
 const row=db.prepare("SELECT CAST(id AS TEXT) id,event_id,poll_id,kind,target,payload_json,due_at,status,last_error FROM bot_outbox WHERE id=? AND event_id=? AND channel='group' AND group_id=?").get(id,event.id,groupId) as RetryNotice|undefined;
 if(!row||!(row.status==='failed'||row.last_error==='dry-run'))throw new DomainError('BOT_RETRY_BLOCKED','只能重送失敗或模擬的通知',409);
 const payload:Record<string,unknown>=JSON.parse(row.payload_json);
 if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new DomainError('BOT_RETRY_BLOCKED','原通知內容無法驗證；請保全並核對原紀錄',409);
 if(payload._settlement_version&&payload._settlement_version!==version(event.id))throw new DomainError('BOT_RETRY_BLOCKED','結算已更新，請使用新版通知，不能重送舊收款碼',409);
 if(db.prepare("SELECT 1 FROM bot_outbox WHERE event_id=? AND kind=? AND payload_json=? AND status IN ('pending','sending') AND group_id=?").get(event.id,row.kind,row.payload_json,groupId))throw new DomainError('BOT_RETRY_BLOCKED','這條通知已有待送工作，請等待投遞結果',409);
 if(row.kind==='deadline_reminder'||row.kind==='estimated_over_reminder'){
  const plan=createOriginalActivityPatchBot(db,binding,request,()=>time,defaults).reminderPlan(event,row.kind,config);
  if(!plan||payload._schedule_key!==plan.key)throw new DomainError('BOT_RETRY_BLOCKED','活動安排已變更，請使用新版提醒，不能重送舊提醒',409);
 }
 requireRetryDestination(row.target);
 return row;
}
/** Caller completes audit and receipt inside its required business transaction. */
function insertRetry(row:Pick<RetryNotice,'event_id'|'poll_id'|'kind'|'target'|'payload_json'|'due_at'>,time:Date){
 required();requireRetryDestination(row.target);
 return (db.prepare("INSERT INTO bot_outbox(group_id,event_id,poll_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at) VALUES(?,?,?,?,?,'group',?,?,?,'pending',?) RETURNING CAST(id AS TEXT) id").get(groupId,row.event_id,row.poll_id,row.kind,'retry:'+randomUUID().replaceAll('-',''),row.target,row.payload_json,row.due_at,legacyStamp(time)) as {id:string}).id;
}
function audit(event:EventRow,user:{id:string|null;nickname:string},action:string,before:unknown,after:unknown,reason:string,stamp:string,serialize:(value:unknown)=>string|undefined=JSON.stringify){
  required();
  const beforeJSON=serialize(before),afterJSON=serialize(after);
  if(beforeJSON===afterJSON)return false;
  db.prepare('UPDATE events SET revision=revision+1 WHERE id=? AND group_id=?').run(event.id,groupId);
  const version=read(event.id)!.revision;
  db.prepare('INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(groupId,event.id,version,user.id,user.nickname,action,beforeJSON,afterJSON,reason,stamp);
  return true;
}

 function botSync(event:EventRow,user:{id:string;nickname:string},enabled:boolean,reason:string,time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void){
  required();
  const before=eventSnapshot(event),prior=snapshot(event.id);
  db.prepare('UPDATE events SET bot_enabled=? WHERE group_id=? AND id=?').run(Number(enabled),groupId,event.id);
  const promoted=rebalance(read(event.id)!,()=>time,defaults,hookError),delta=rosterDelta(prior,snapshot(event.id));
  if(audit(event,user,'event_bot_sync',{event:before,participants:delta.prior},{event:eventSnapshot(read(event.id)!),participants:delta.current},reason,legacyStamp(time)))
   optionalEffect(db,()=>createOriginalActivityPatchBot(db,binding,request,()=>time,defaults).arrangementsUpdated(event,promoted),()=>{hookError(event.id);});
 }
 return {current:read,scopes,access,canAssist,peopleSnapshot:snapshot,prepareEdit,executeEdit,prepareLifecycle,executeLifecycle,preparePublication:preparePublication,publish,prepareRetry,insertRetry,audit,botSync,
  settlementRetry:(id:string,outboxId:number)=>{bound();return !!db.prepare("SELECT 1 FROM bot_outbox WHERE group_id=? AND id=? AND event_id=? AND kind='settlement_updated'").get(groupId,outboxId,id);}};
}
