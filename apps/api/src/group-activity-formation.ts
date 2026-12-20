import { optionalEffect } from './optional-effect';
import {assertGroupSchema,requireGroupTask,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {botMoment,DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {eventSnapshot,legacyStamp} from './activity-arrangements';
import {readGroupEvent} from './group-activities-repository';
import {createGroupActivityBot} from './group-activity-bot';
import type {ActivityBotDefaults} from './activity-bot';

/** Durable start-time decisions use one sealed group scheduler transaction per
 * activity. Historical unenrolled events keep their original lifecycle. */
export function finalizeGroupActivityFormations(db:DB,context:GroupContext,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}){
 const ids=withGroupTransaction(db,context,()=>{
  if(context.authority!=='scheduler'||context.taskKind!=='activity_formation')throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
  return db.prepare("SELECT id FROM events WHERE group_id=? AND minimum_participants>0 AND lifecycle='scheduled' AND status!='deleted' AND archived_at IS NULL AND actual_started_at IS NULL AND formation_state NOT IN ('confirmed','formed','unformed') ORDER BY id").all(context.groupId) as {id:string}[];
 });
  const results:{id:string;formed:boolean}[]=[];
  for(const {id} of ids)withGroupTransaction(db,context,()=>{
   const event=readGroupEvent(db,context,id),start=botMoment(event.starts_at,event.timezone),end=start+(event.duration_hours??0)*3600000;
   if(event.status==='deleted'||event.minimum_participants<=0||event.lifecycle!=='scheduled'||event.archived_at||event.actual_started_at||['confirmed','formed','unformed'].includes(event.formation_state)||!Number.isFinite(start))return;
   if(start>time.getTime()){if(event.formation_state!=='auto_pending')db.prepare("UPDATE events SET formation_state='auto_pending' WHERE group_id=? AND id=?").run(context.groupId,id);return;}
   if(event.formation_state!=='auto_pending'&&end<=time.getTime())return;
   const confirmed=(db.prepare("SELECT count(*) n FROM attendees WHERE group_id=? AND event_id=? AND status='confirmed'").get(context.groupId,id) as {n:number}).n,formed=confirmed>=event.minimum_participants,stamp=legacyStamp(time),before=eventSnapshot(event);
   const reason=formed?`已到開始時間，正式報名達到成團人數（${confirmed}/${event.minimum_participants}）。`:`已到開始時間，正式報名未達成團人數（${confirmed}/${event.minimum_participants}），活動已取消。`;
   if(formed)db.prepare("UPDATE events SET lifecycle='ongoing',formation_state='formed' WHERE group_id=? AND id=?").run(context.groupId,id);
   else db.prepare("UPDATE events SET lifecycle='cancelled',status='cancelled',registration_open=0,formation_state='unformed',cancellation_reason=? WHERE group_id=? AND id=?").run(reason,context.groupId,id);
   db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(context.groupId,id);
   const after=readGroupEvent(db,context,id);
   db.prepare('INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,NULL,?,?,?,?,?,?)').run(context.groupId,id,after.revision,'系統',formed?'event_auto_formation':'event_auto_cancel',JSON.stringify(before),JSON.stringify(eventSnapshot(after)),reason,stamp);
   if(!formed){
    const people=db.prepare("SELECT owner_id id FROM events WHERE group_id=? AND id=? UNION SELECT manager_id id FROM attendees WHERE group_id=? AND event_id=? AND status NOT IN ('withdrawn','invited') UNION SELECT user_id id FROM event_roles WHERE group_id=? AND event_id=?").all(context.groupId,id,context.groupId,id,context.groupId,id) as {id:string}[];
    for(const person of people)db.prepare('INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,?,?,?)').run(context.groupId,person.id,id,'event_cancelled',event.title+'：'+reason,stamp);
    optionalEffect(db,()=>createGroupActivityBot(db,context,()=>time,defaults).lifecycleUpdated(id,'cancel',[]),()=>{hookError(id);});
   }
   results.push({id,formed});
  },true);
  return results;
}
export function finalizeActiveGroupActivityFormations(db:DB,time:Date,defaults:ActivityBotDefaults={},onError:(groupId:string,error:unknown)=>void=()=>{},hookError:(groupId:string,id:string)=>void=()=>{}){
 assertGroupSchema(db);const groups=db.prepare("SELECT id FROM groups WHERE status='active' ORDER BY id").all() as {id:string}[];
 const results:{groupId:string;id:string;formed:boolean}[]=[];
 for(const {id:groupId} of groups)try{for(const result of finalizeGroupActivityFormations(db,requireGroupTask(db,groupId,'activity_formation'),time,defaults,id=>hookError(groupId,id)))results.push({groupId,...result});}catch(error){onError(groupId,error);}
 return results;
}
