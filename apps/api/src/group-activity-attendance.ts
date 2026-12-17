import { optionalEffect } from './optional-effect';
import { randomBytes } from 'node:crypto';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { activityState, DomainError } from '@qgroup/domain';
import type { AddOnsite, ChangeAttendance } from '@qgroup/contracts';
import type { z } from 'zod';
import { withApiError } from './error-display';
import { observationBlocker, attendanceOnsiteBlocker } from './activity-attendance';
import { activityDate, arrangementSnapshot, legacyStamp, requireEventRevision } from './activity-arrangements';
import { groupEventScopes, readGroupEvent, requireGroupActivityAccess } from './group-activities-repository';
import { groupActivityActor, groupActivityPeople, groupActivityPeopleSnapshot, groupHasSettlement, rosterDelta, appendGroupEventAudit } from './group-activity-arrangements';
import { createGroupActivityBot } from './group-activity-bot';
import type { ActivityBotDefaults } from './activity-bot';

function requireGroupAttendance(db: DB, context: GroupContext, id: string, onsite = false) {
  return withGroupTransaction(db, context, () => {
    groupActivityActor(db, context);
    const event = requireGroupActivityAccess(db, context, id), scopes = groupEventScopes(db, context, id);
    if (!scopes.has('attendance') || (onsite && !scopes.has('roster')))
      throw withApiError(new DomainError('ATTENDANCE_PERMISSION', onsite ? '現場補錄需要名單及出席管理權限' : '沒有出席管理權限', 403));
    return event;
  });
}

export function authorizeGroupAttendance(db: DB, context: GroupContext, id: string, personId?: string) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupAttendance(db, context, id, !personId);
    if (personId) {
      if (!db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(context.groupId, id, personId))
        throw withApiError(new DomainError('ATTENDEE_NOT_FOUND', '報名不存在或已退出', 404));
    }
    return event;
  });
}
export function groupAttendanceEntryCapabilities(db: DB, context: GroupContext, id: string, time: Date) {
  return withGroupTransaction(db, context, () => {
    const event = readGroupEvent(db, context, id), scopes = groupEventScopes(db, context, id), manages = scopes.has('attendance');
    return { canObserve:manages && !observationBlocker(event,time), canAdd:manages && scopes.has('roster') && !attendanceOnsiteBlocker(event,time,groupHasSettlement(db,context,event)) };
  });
}
export function groupActivityAttendance(db: DB, context: GroupContext, id: string, time: Date) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupAttendance(db,context,id), user = groupActivityActor(db,context), people = groupActivityPeople(db,context,id);
    const scopes = groupEventScopes(db,context,id), phase = activityState(event,time).phase;
    return { id,title:event.title,revision:event.revision,conditionsVersion:event.conditions_version,arrangement:arrangementSnapshot(event),phase,serverTime:legacyStamp(time),
      ...groupAttendanceEntryCapabilities(db,context,id,time),observationBlocker:observationBlocker(event,time),
      onsiteBlocker:!scopes.has('roster')?'現場補錄另需名單管理權限':attendanceOnsiteBlocker(event,time,groupHasSettlement(db,context,event)),
      reasonRequired:['ended','cancelled'].includes(phase),nickname:user.nickname,selfRegistered:people.some(person=>person.user_id===user.id&&person.status!=='withdrawn'),
      capacity:event.capacity,confirmed:people.filter(person=>person.status==='confirmed').length,waiting:people.filter(person=>person.status==='waiting').length,
      people:people.filter(person=>person.status==='confirmed'||person.attendance!=='unknown').map(person=>{
        const origin=db.prepare('SELECT payer_name FROM attendee_payment_origins WHERE group_id=? AND attendee_id=?').get(context.groupId,person.id) as {payer_name:string}|undefined;
        return { id:person.id,name:person.nickname,status:person.status,isGuest:!person.user_id,payerKind:person.payer_kind,payerName:origin?.payer_name??(person.payer_kind==='self'?person.nickname:person.manager_name),
          attendance:person.attendance,note:person.attendance_note,arrivedAt:person.arrived_at,leftAt:person.left_at };
      }) };
  });
}
function record(db:DB,context:GroupContext,id:string,action:string,before:ReturnType<typeof groupActivityPeopleSnapshot>,reason:string,time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void) {
  const delta=rosterDelta(before,groupActivityPeopleSnapshot(db,context,id));
  if(appendGroupEventAudit(db,context,id,action,{participants:delta.prior},{participants:delta.current},reason,legacyStamp(time)))
    optionalEffect(db,()=>createGroupActivityBot(db,context,()=>time,defaults).rosterUpdated(id,action,delta.prior as {id:string;status:string}[],delta.current as {id:string;status:string}[]),()=>{ hookError(id); });
}
export function changeGroupAttendance(db:DB,context:GroupContext,id:string,personId:string,input:z.infer<typeof ChangeAttendance>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const event=authorizeGroupAttendance(db,context,id,personId);requireEventRevision(event,input.revision);
    const blocker=observationBlocker(event,time);if(blocker)throw new DomainError('ATTENDANCE_LOCKED',blocker,409);
    const person=groupActivityPeople(db,context,id).find(person=>person.id===personId)!;
    if(person.status!=='confirmed'&&person.attendance==='unknown')throw withApiError(new DomainError('ATTENDANCE_PERSON','請先確認正式名額，臨時加入請使用現場補錄',409));
    if(['ended','cancelled'].includes(activityState(event,time).phase)&&!input.reason)throw withApiError(new DomainError('ATTENDANCE_REASON','活動已結束或取消，更正出席時請填寫原因',400));
    const arrived=input.arrivedAt?activityDate(input.arrivedAt):null,left=input.leftAt?activityDate(input.leftAt):null;
    if((arrived&&Date.parse(arrived)>time.getTime())||(left&&Date.parse(left)>time.getTime())||(arrived&&left&&left<arrived))throw withApiError(new DomainError('ATTENDANCE_TIME','實際到離場時間不能在將來，離場不能早於到場',400));
    if(['unknown','absent'].includes(input.attendance)&&(arrived||left))throw withApiError(new DomainError('ATTENDANCE_TIME','未核對或缺席狀態不能填寫到離場時間',400));
    const before=groupActivityPeopleSnapshot(db,context,id);
    if(input.attendance!==person.attendance||input.note!==person.attendance_note||arrived!==person.arrived_at||left!==person.left_at)
      db.prepare('UPDATE attendees SET attendance=?,attendance_note=?,arrived_at=?,left_at=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?')
        .run(input.attendance,input.note,arrived,left,legacyStamp(time),context.groupId,id,personId);
    record(db,context,id,'attendance_updated',before,input.reason,time,defaults,hookError);
    return {id,revision:readGroupEvent(db,context,id).revision};
  },true);
}
export function addGroupOnsite(db:DB,context:GroupContext,id:string,input:z.infer<typeof AddOnsite>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const event=authorizeGroupAttendance(db,context,id),user=groupActivityActor(db,context);requireEventRevision(event,input.revision);
    const blocker=attendanceOnsiteBlocker(event,time,groupHasSettlement(db,context,event));if(blocker)throw new DomainError('ONSITE_LOCKED',blocker,409);
    if(input.acceptConditions!==true)throw withApiError(new DomainError('ONSITE_TERMS','請確認已與現場參加者核對目前安排和費用規則',400));
    if(input.conditionsVersion!==event.conditions_version)throw withApiError(new DomainError('CONDITIONS_CHANGED','請載入最新安排並確認現場人員已接受目前費用規則',409));
    const existing=groupActivityPeople(db,context,id),people=input.people.map(person=>{
      if(person.isSelf&&existing.some(row=>row.user_id===user.id&&row.status!=='withdrawn'))throw withApiError(new DomainError('ALREADY_REGISTERED','你已報名或待確認，請管理現有報名',409));
      if((!person.isSelf&&!person.name)||(person.isSelf&&person.payerKind!=='self'))throw withApiError(new DomainError('INVALID_REGISTRATION','請填寫現場參加者稱呼及正確的付款歸屬',400));
      return {...person,name:person.isSelf?user.nickname:person.name};
    });
    if(event.capacity&&existing.filter(row=>row.status==='confirmed').length+people.length>event.capacity&&!input.allowOverCapacity)throw withApiError(new DomainError('ONSITE_CAPACITY','補錄會超過人數上限，請明確確認超額名額',409));
    if(existing.some(row=>row.status==='waiting')&&!input.overrideWaitlist)throw withApiError(new DomainError('ONSITE_WAITLIST','仍有候補，請先協調並明確確認本次現場補錄不按原候補排隊',409));
    const before=groupActivityPeopleSnapshot(db,context,id),stamp=legacyStamp(time),party=randomBytes(8).toString('hex');
    db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,'individual',?)").run(context.groupId,party,id,user.id,stamp);
    for(const person of people){
      const personId=randomBytes(8).toString('hex');
      db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,attendance,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,?,?,?,?,?,?,?,?,'confirmed','present',?,?,?,'accepted')")
        .run(context.groupId,personId,id,user.id,person.isSelf?user.id:null,party,person.name,person.note,person.payerKind,stamp,stamp,event.conditions_version);
      db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)")
        .run(context.groupId,personId,id,event.conditions_version,user.id,user.nickname,stamp);
    }
    record(db,context,id,'onsite_added',before,input.reason,time,defaults,hookError);
    return {id,revision:readGroupEvent(db,context,id).revision};
  },true);
}
