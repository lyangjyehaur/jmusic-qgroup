import { optionalEffect } from './optional-effect';
import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent} from './group-original-activity-access';
import {planActivityConsent,type prepareActivityConsent} from './activity-management';
import {legacyStamp,type EventRow} from './activity-arrangements';
import {createOriginalRegistrationBot} from './group-original-activity-bot';
import type {ActivityBotDefaults} from './activity-bot';

/** Preserve original account names and validation order within the private namespace. */
export function prepareOriginalActivityConsent(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:{id:string},personId:string,input:Parameters<typeof prepareActivityConsent>[4]){
 const groupId=originalAdministrationGroup(db,binding,request);
 return planActivityConsent(event,input,()=>{
  const person=db.prepare(`SELECT a.*,COALESCE(u.nickname,a.name) AS current_name FROM attendees a
   LEFT JOIN users u ON u.id=a.user_id WHERE a.group_id=? AND a.id=? AND a.event_id=? AND a.status IN ('confirmed','waiting','tentative')`)
   .get(groupId,personId,event.id) as ReturnType<typeof prepareActivityConsent>['person']|undefined;
  if(!person)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這位參加者不在有效名單中',404));
  if(person.manager_id!==user.id)throw withApiError(new DomainError('CONSENT_PERMISSION','只能確認本人或自己代報人員的安排',403));
  return person;
 });
}

export function executeOriginalActivityConsent(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,plan:ReturnType<typeof prepareActivityConsent>,user:{id:string;nickname:string},time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}){
 const groupId=originalAdministrationGroup(db,binding,request),{event,person,input}=plan,id=event.id,personId=person.id,decision=input.decision,stamp=legacyStamp(time);
 if(person.confirmation_state===decision&&(decision!=='accepted'||person.accepted_conditions_version===event.conditions_version))return {id,revision:event.revision,removed:false};
 const before={person_id:personId,nickname:person.current_name,confirmation:person.confirmation_state,accepted_version:person.accepted_conditions_version};
 const accepted=decision==='accepted'?event.conditions_version:person.accepted_conditions_version;
 db.prepare('UPDATE attendees SET confirmation_state=?,accepted_conditions_version=?,updated_at=? WHERE group_id=? AND id=?').run(decision,accepted,stamp,groupId,personId);
 db.prepare('INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(groupId,personId,id,event.conditions_version,decision,user.id,user.nickname,input.reason,stamp);
 const after={person_id:personId,nickname:person.current_name,confirmation:decision,accepted_version:accepted},a=JSON.stringify(before),b=JSON.stringify(after);
 if(a!==b){
  db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(groupId,id);
  const revision=originalActivityAccessEvent(db,binding,request,id)!.revision;
  db.prepare('INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(groupId,id,revision,user.id,user.nickname,'conditions_response',a,b,input.reason,stamp);
 }
 if(decision==='declined'){
  db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'conditions_declined',?,?)").run(groupId,event.owner_id,id,person.current_name+' 暂不同意新安排：'+input.reason+'；原报名及原约定保留，请协调处理',stamp);
  optionalEffect(db,()=>{
   createOriginalRegistrationBot(db,binding,request,()=>time,defaults).personal(id,event.owner_id,'conditions_declined');
  },()=>{hookError(id);});
 }
 return {id,revision:originalActivityAccessEvent(db,binding,request,id)!.revision,removed:false};
}
