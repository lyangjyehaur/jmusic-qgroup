import { optionalEffect } from './optional-effect';
import {randomBytes} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError,activityState,botMoment} from '@qgroup/domain';
import type {PreviewRegistration,SubmitRegistration,ChangeRegistration} from '@qgroup/contracts';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessScopes} from './group-original-activity-access';
import {planRegistration,planRegistrationSignup,planRegistrationChange,registrationMutableBlocker,type RegistrationUser,type SignupInput,type ChangeInput} from './activity-registration';
import {arrangementSnapshot,legacyStamp,type EventRow} from './activity-arrangements';
import {allocateActivity,rosterDelta,type activityPeople} from './activity-publish';
import {groupPeopleSnapshot} from './group-activity-arrangements';
import {createOriginalRegistrationBot} from './group-original-activity-bot';
import type {ActivityBotDefaults} from './activity-bot';

/** Only a private retained-route binding can select this namespace. Account names,
 * ordering and preview digests retain the original registration contract. */
export function originalRegistrationPeople(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string){
 const groupId=originalAdministrationGroup(db,binding,request);
 return db.prepare(`SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,m.nickname AS manager_name,p.queue_mode
 FROM attendees a JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id
 LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
 WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq`).all(groupId,id) as ReturnType<typeof activityPeople>;
}
export function prepareOriginalRegistration(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:RegistrationUser,input:Pick<z.infer<typeof PreviewRegistration>,'people'|'queueMode'|'intent'>,time:Date){
 const groupId=originalAdministrationGroup(db,binding,request);
 return planRegistration(event,user,input,time,{
  alreadyRegistered:!!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(groupId,event.id,user.id),
  people:originalRegistrationPeople(db,binding,request,event.id),
 });
}
function mutableBlocker(db:DB,groupId:string,event:EventRow){return registrationMutableBlocker(event,!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(groupId,event.id));}
export function originalRegistrationPerson(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,personId:string){
 const person=originalRegistrationPeople(db,binding,request,id).find(person=>person.id===personId);
 if(!person)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這條報名不存在或已退出',404));
 return person;
}
export function prepareOriginalRegistrationSignup(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:RegistrationUser,input:SignupInput,time:Date,requirePreview=true,requireAgreement=true){
 const groupId=originalAdministrationGroup(db,binding,request);
 return planRegistrationSignup(event,input,requirePreview,requireAgreement,{
  mutable:()=>{const blocker=mutableBlocker(db,groupId,event);if(blocker)throw new DomainError('ROSTER_LOCKED',blocker,409);},
  prepare:()=>prepareOriginalRegistration(db,binding,request,event,user,input,time),
 });
}
export function prepareOriginalRegistrationChange(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:RegistrationUser,personId:string,input:ChangeInput,time:Date){
 const groupId=originalAdministrationGroup(db,binding,request),blocker=mutableBlocker(db,groupId,event);if(blocker)throw new DomainError('ROSTER_LOCKED',blocker,409);
 const person=originalRegistrationPerson(db,binding,request,event.id,personId),scopes=originalActivityAccessScopes(db,binding,request,event,user.id);
 return planRegistrationChange(event,user,person,input,time,{rosterScope:scopes.has('roster'),hasPaymentOrigin:!!db.prepare('SELECT 1 FROM attendee_payment_origins WHERE group_id=? AND attendee_id=?').get(groupId,personId)});
}
export function originalRegistrationContext(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:RegistrationUser,time:Date){
 const groupId=originalAdministrationGroup(db,binding,request),scopes=originalActivityAccessScopes(db,binding,request,event,user.id),blocked=mutableBlocker(db,groupId,event),open=activityState(event,time).registrationOpen;
 return {id:event.id,title:event.title,revision:event.revision,nickname:user.nickname,conditionsVersion:event.conditions_version,arrangement:arrangementSnapshot(event),signupBlocker:blocked||(!open?'這個活動已停止報名':''),
 selfRegistered:!!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(groupId,event.id,user.id),
 people:originalRegistrationPeople(db,binding,request,event.id).filter(person=>person.status!=='withdrawn'&&(person.manager_id===user.id||scopes.has('roster'))).map(person=>{
  const origin=db.prepare('SELECT payer_name FROM attendee_payment_origins WHERE group_id=? AND attendee_id=?').get(groupId,person.id) as {payer_name:string}|undefined,other=person.manager_id!==user.id;
  return {id:person.id,name:person.nickname,isGuest:!person.user_id,isMe:person.user_id===user.id,managedByMe:!other,note:person.note,payerKind:person.payer_kind,payerName:origin?.payer_name??(person.payer_kind==='self'?person.nickname:person.manager_name),paymentLocked:!!origin,status:person.status,queueMode:person.queue_mode,withdrawalRequested:!!person.withdrawal_requested,withdrawalReason:person.withdrawal_reason,
   needsWithdrawalRequest:person.status==='confirmed'&&!(scopes.has('roster')&&other)&&botMoment(event.withdrawal_deadline||event.deadline,event.timezone)<=time.getTime(),canChange:!blocked&&open,canWithdraw:!blocked,canDecide:!blocked&&scopes.has('roster')&&!!person.withdrawal_requested,requiresReason:other};
 })};
}

/** Business and required receipt writes belong to the caller's IMMEDIATE transaction.
 * Bot hooks keep their original optional savepoint and original URLs/queue bytes. */
export function createOriginalRegistrationBusiness(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,user:RegistrationUser,time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void){
 if(!db.inTransaction)throw Error('Original registration requires its receipt transaction');
 const groupId=originalAdministrationGroup(db,binding,request),stamp=legacyStamp(time),now=()=>time;
 const people=(id:string)=>originalRegistrationPeople(db,binding,request,id),snapshot=(id:string)=>groupPeopleSnapshot(people(id));
 function optional(id:string,run:(bot:ReturnType<typeof createOriginalRegistrationBot>)=>void){
  optionalEffect(db,()=>{run(createOriginalRegistrationBot(db,binding,request,now,defaults));},()=>{hookError(id);});
 }
 function notify(id:string,userId:string,kind:'withdrawal_request'|'withdrawal_decision'|'removed'|'promoted',message:string){
  db.prepare('INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,?,?,?)').run(groupId,userId,id,kind,message,stamp);
  optional(id,bot=>kind==='promoted'?bot.promoted(id,userId):bot.personal(id,userId,kind));
 }
 function record(event:EventRow,action:string,before:ReturnType<typeof snapshot>,reason:string){
  const delta=rosterDelta(before,snapshot(event.id)),a=JSON.stringify({participants:delta.prior}),b=JSON.stringify({participants:delta.current});
  if(a===b)return;
  db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(groupId,event.id);
  const {revision}=db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,event.id) as {revision:number};
  db.prepare('INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(groupId,event.id,revision,user.id,user.nickname,action,a,b,reason,stamp);
  optional(event.id,bot=>bot.rosterUpdated(event.id,action,delta.prior as {id:string;status:string}[],delta.current as {id:string;status:string}[]));
 }
 function rebalance(event:EventRow){
  if(!activityState(event,time).registrationOpen)return;
  const roster=people(event.id),assignments=allocateActivity(roster,event.capacity);
  for(const person of roster)if(person.status==='waiting'&&assignments.get(person.id)==='confirmed'){
   db.prepare("UPDATE attendees SET status='confirmed',updated_at=? WHERE group_id=? AND id=?").run(stamp,groupId,person.id);
   notify(event.id,person.manager_id,'promoted',person.nickname+' 已递补为正式报名');
  }
 }
 function signupPrepared(plan:ReturnType<typeof prepareOriginalRegistrationSignup>){
   const {event,input,people:planned,statuses}=plan;
   const before=snapshot(event.id),party=randomBytes(8).toString('hex');
   db.prepare('INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,?,?)').run(groupId,party,event.id,user.id,input.queueMode,stamp);
   planned.forEach((person,index)=>{
    const id=randomBytes(8).toString('hex');
    db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'accepted')").run(groupId,id,event.id,user.id,person.is_self?user.id:null,party,person.name,person.note,person.payer_kind,statuses[index],stamp,stamp,event.conditions_version);
    db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)").run(groupId,id,event.id,event.conditions_version,user.id,user.nickname,stamp);
   });
   db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,event.id,user.id,stamp);
   rebalance(event);record(event,'signup',before,'');
 }
 function changePrepared(plan:ReturnType<typeof prepareOriginalRegistrationChange>){
   const {event,person,input,rosterScope}=plan,personId=person.id;
   const {action,reason}=input,before=snapshot(event.id),id=event.id;
   if(['edit','confirm','split'].includes(action)){
    if(action==='confirm'){
     const party=randomBytes(8).toString('hex');db.prepare('INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,?,?)').run(groupId,party,id,person.manager_id,person.queue_mode||'individual',stamp);
     if(person.queue_mode==='together')db.prepare("UPDATE attendees SET status='waiting',party_id=?,updated_at=? WHERE group_id=? AND party_id=? AND status='tentative'").run(party,stamp,groupId,person.party_id);
     else db.prepare("UPDATE attendees SET status='waiting',party_id=?,updated_at=? WHERE group_id=? AND id=?").run(party,stamp,groupId,personId);
     rebalance(event);
    }else if(action==='split'){
     db.prepare("UPDATE roster_parties SET queue_mode='individual' WHERE group_id=? AND id=?").run(groupId,person.party_id);rebalance(event);
    }else{
     const name=person.user_id?person.name:input.name;
     if(name!==person.name||input.note!==person.note||input.payerKind!==person.payer_kind)db.prepare('UPDATE attendees SET name=?,note=?,payer_kind=?,updated_at=? WHERE group_id=? AND id=?').run(name,input.note,input.payerKind,stamp,groupId,personId);
    }
    record(event,'attendee_'+action,before,reason);return;
   }
   if(action==='approve'||action==='reject'){
    if(action==='reject')db.prepare('UPDATE attendees SET withdrawal_requested=0,withdrawal_reason=?,updated_at=? WHERE group_id=? AND id=?').run(reason,stamp,groupId,personId);
    else{db.prepare("UPDATE attendees SET status='withdrawn',withdrawal_requested=0,updated_at=? WHERE group_id=? AND id=?").run(stamp,groupId,personId);rebalance(event);}
    notify(id,person.manager_id,'withdrawal_decision',person.nickname+' 的退出申请已'+(action==='approve'?'同意':'拒绝')+'：'+reason);record(event,'withdrawal_'+action,before,reason);return;
   }
   if(rosterScope&&person.manager_id!==user.id)notify(id,person.manager_id,'removed',person.nickname+' 的报名已由发起者撤销：'+reason);
   else if(person.status==='confirmed'&&botMoment(event.withdrawal_deadline||event.deadline,event.timezone)<=time.getTime()){
    db.prepare('UPDATE attendees SET withdrawal_requested=1,withdrawal_reason=?,updated_at=? WHERE group_id=? AND id=?').run(reason,stamp,groupId,personId);
    notify(id,event.owner_id,'withdrawal_request',person.nickname+' 申请退出：'+reason);record(event,'withdrawal_request',before,reason);return;
   }
   db.prepare("UPDATE attendees SET status='withdrawn',withdrawal_requested=0,invitation_token=NULL,updated_at=? WHERE group_id=? AND id=?").run(stamp,groupId,personId);rebalance(event);record(event,'withdraw',before,reason);
 }
 return {
  signup(event:EventRow,input:z.infer<typeof SubmitRegistration>){signupPrepared(prepareOriginalRegistrationSignup(db,binding,request,event,user,input,time));},
  signupPrepared,
  change(event:EventRow,personId:string,input:z.infer<typeof ChangeRegistration>){changePrepared(prepareOriginalRegistrationChange(db,binding,request,event,user,personId,input,time));},
  changePrepared,
 };

}
