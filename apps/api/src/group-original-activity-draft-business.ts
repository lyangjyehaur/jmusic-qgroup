import { optionalEffect } from './optional-effect';
import {randomBytes} from 'node:crypto';
import {requireActivityGrantGroup,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import type {FastifyRequest} from 'fastify';
import type {CreateActivityDraft,ActivityArrangementInput} from '@qgroup/contracts';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent} from './group-original-activity-access';
import {prepareActivityCreation} from './activity-create-command';
import {arrangementSnapshot,eventSnapshot,legacyStamp,validateArrangementValues,type EventRow} from './activity-arrangements';
import {allocateActivity,rosterDelta} from './activity-publish';
import {rebalanceGroupActivity} from './group-activity-arrangements';
import {createOriginalActivityBot} from './group-original-activity-bot';
import type {ActivityBotDefaults} from './activity-bot';

type User={id:string;nickname:string};
const rosterFields=['id','nickname','note','status','payer_kind','manager_name','withdrawal_requested','withdrawal_reason','created_at','updated_at','party_id','queue_mode','accepted_conditions_version','confirmation_state','attendance','attendance_note','arrived_at','left_at'] as const;
function people(db:DB,groupId:string,id:string){
 return db.prepare(`SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,m.nickname AS manager_name,p.queue_mode FROM attendees a
 JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
 WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq`).all(groupId,id) as (Record<string,string|number|null>&{id:string;nickname:string;manager_id:string;party_id:string|null;status:string;queue_mode:string|null})[];
}
function snapshot(db:DB,groupId:string,id:string){return new Map(people(db,groupId,id).map(row=>[row.id,Object.fromEntries(rosterFields.map(key=>[key,row[key]]))]));}
function audit(db:DB,groupId:string,event:EventRow,user:User,action:string,before:unknown,after:unknown,stamp:string){
 const a=JSON.stringify(before),b=JSON.stringify(after);if(a===b)return;
 db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(groupId,event.id);
 const {revision}=db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,event.id) as {revision:number};
 db.prepare('INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run(groupId,event.id,revision,user.id,user.nickname,action,a,b,'',stamp);
}
function transaction(db:DB){if(!db.inTransaction)throw Error('Original draft business requires its receipt transaction');}
function signUp(db:DB,groupId:string,event:EventRow,user:User,stamp:string){
 const party=randomBytes(8).toString('hex'),person=randomBytes(8).toString('hex'),status=allocateActivity(people(db,groupId,event.id),event.capacity,[person]).get(person)!;
 db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,'individual',?)").run(groupId,party,event.id,user.id,stamp);
 db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,?,?,?,?,?,?,'','self',?,?,?,?,'accepted')")
  .run(groupId,person,event.id,user.id,user.id,party,user.nickname,status,stamp,stamp,event.conditions_version);
 db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)")
  .run(groupId,person,event.id,event.conditions_version,user.id,user.nickname,stamp);
}

/** The private original route already authorized the account. Creating its own
 * activity does not enroll it, or grant any authority over another namespace. */
export function createOriginalActivityDraft(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,user:User,input:z.infer<typeof CreateActivityDraft>,time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void,publication?:(id:string)=>unknown){
 const plan=prepareActivityCreation(input.publish?{...input.values,joinOwner:true}:input.values,time,input.publish?'scheduled':'draft');
 return createOriginalPreparedActivity(db,binding,request,user,plan,time,hookError,input.publish?publication??(id=>{const context=requireActivityGrantGroup(db,originalAdministrationGroup(db,binding,request),id,user.id);db.transaction(()=>createOriginalActivityBot(db,binding,request,context,()=>time,defaults).publication(id))();}):undefined);
}

/** Both original creation protocols share the same scoped business order.
 * Their callers retain their own validation, publication and receipt rules. */
export function createOriginalPreparedActivity(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,user:User,plan:ReturnType<typeof prepareActivityCreation>,time:Date,hookError:(id:string)=>void,publication?:(id:string)=>unknown){
 transaction(db);const groupId=originalAdministrationGroup(db,binding,request),{values:v,lifecycle}=plan;
 const id=randomBytes(8).toString('hex'),stamp=legacyStamp(time);
 db.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,duration_hours,created_at,withdrawal_deadline,visibility,invite_token,lifecycle,registration_open,status,timezone,minimum_participants,fee_policy,draft_join_owner,bot_enabled)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(groupId,id,user.id,v.title,v.category,v.location,v.startsAt,v.deadline,v.capacity,v.description,v.durationHours,stamp,v.withdrawalDeadline,v.visibility,randomBytes(24).toString('base64url'),lifecycle,Number(lifecycle!=='draft'),lifecycle==='draft'?'closed':'open',v.timezone,v.minimumParticipants,v.feePolicy,Number(v.joinOwner),Number(v.botEnabled));
 db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,id,user.id,stamp);
 let event=originalActivityAccessEvent(db,binding,request,id)!;
 if(lifecycle!=='draft')db.prepare('INSERT INTO event_conditions(group_id,event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,?,1,?,?,?,?)')
  .run(groupId,id,JSON.stringify(arrangementSnapshot(event)),'初始安排',user.nickname,stamp);
 audit(db,groupId,event,user,'event_created',{},eventSnapshot(event),stamp);
 if(lifecycle!=='draft'&&v.joinOwner){signUp(db,groupId,event,user,stamp);event=originalActivityAccessEvent(db,binding,request,id)!;audit(db,groupId,event,user,'signup',{participants:[]},{participants:[...snapshot(db,groupId,id).values()]},stamp);}
 if(publication)optionalEffect(db,()=>publication(id),()=>hookError(id));
 return {id,revision:originalActivityAccessEvent(db,binding,request,id)!.revision,removed:false};
}

/** Called after the original draft-mode validation, authorization and revision. */
export function publishOriginalActivityDraft(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:User,values:z.infer<typeof ActivityArrangementInput>,now:()=>Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void){
 transaction(db);const groupId=originalAdministrationGroup(db,binding,request),id=event.id;
 validateArrangementValues({...values},now(),false,event);
 if(Date.parse(event.starts_at)<=now().getTime())throw withApiError(new DomainError('ACTIVITY_START_PASSED','請先把草稿的活動時間調整到將來',409));
 if(Date.parse(event.deadline)<=now().getTime())throw withApiError(new DomainError('ACTIVITY_DEADLINE_PASSED','報名截止已過，請先調整截止時間',409));
 if(event.archived_at||db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(groupId,id))throw withApiError(new DomainError('ACTIVITY_LOCKED','活動已有歸檔或結算記錄，不能發布',409));
 if(db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(groupId,id,user.id))throw withApiError(new DomainError('ALREADY_REGISTERED','你已報名或待確認，請先核對原報名',409));
 const stamp=legacyStamp(now()),before=eventSnapshot(event),rosterBefore=snapshot(db,groupId,id);
 db.prepare("UPDATE events SET lifecycle='scheduled',registration_open=1,status='open',draft_join_owner=1 WHERE group_id=? AND id=?").run(groupId,id);
 const published=originalActivityAccessEvent(db,binding,request,id)!;
 db.prepare('INSERT INTO event_conditions(group_id,event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,?,?,?,?,?,?)')
  .run(groupId,id,published.conditions_version,JSON.stringify(arrangementSnapshot(published)),'初始安排',user.nickname,stamp);
 signUp(db,groupId,published,user,stamp);
 db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,id,user.id,stamp);
 const context=requireActivityGrantGroup(db,groupId,id,user.id),bot=createOriginalActivityBot(db,binding,request,context,now,defaults);
 rebalanceGroupActivity(db,context,id,now(),defaults,hookError,now,bot,()=>people(db,groupId,id));
 const delta=rosterDelta(rosterBefore,snapshot(db,groupId,id));
 audit(db,groupId,published,user,'signup',{participants:delta.prior},{participants:delta.current},stamp);
 audit(db,groupId,event,user,'event_publish',{event:before,participants:delta.prior},{event:eventSnapshot(originalActivityAccessEvent(db,binding,request,id)!),participants:delta.current},stamp);
 optionalEffect(db,()=>bot.publication(id),()=>{hookError(id);});
 return {id,revision:originalActivityAccessEvent(db,binding,request,id)!.revision,removed:false};
}

export function removeOriginalActivityDraft(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,event:EventRow,user:User,stamp:string){
 transaction(db);const groupId=originalAdministrationGroup(db,binding,request),id=event.id;
 db.prepare("UPDATE events SET status='deleted',registration_open=0,bot_enabled=0 WHERE group_id=? AND id=?").run(groupId,id);
 db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已删除' WHERE group_id=? AND event_id=? AND status IN ('pending','sending')").run(groupId,id);
 audit(db,groupId,event,user,'event_remove',{event:eventSnapshot(event),participants:[]},{event:eventSnapshot(originalActivityAccessEvent(db,binding,request,id)!),participants:[]},stamp);
 return {id,revision:originalActivityAccessEvent(db,binding,request,id)!.revision,removed:true};
}
