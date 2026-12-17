import { optionalEffect } from './optional-effect';
import {randomBytes} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {legacyStamp,requireEventRevision,type EventRow} from './activity-arrangements';
import {registrationMutableBlocker} from './activity-registration';
import {rosterDelta} from './activity-publish';
import type {ActivityBotDefaults} from './activity-bot';
import type {activityInvitationCommands} from './activity-invitations';
import type {activityDelegationCommands} from './activity-delegation';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {createOriginalActivityPatchBusiness} from './group-original-activity-patch-business';
import {originalRegistrationPeople} from './group-original-activity-registration';
import {originalActivityTokenPreview} from './group-original-activity-token-previews';
import {createOriginalRegistrationBot} from './group-original-activity-bot';
import {createOriginalActivityPatchBot} from './group-original-activity-patch-bot';
import {readOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';

type User={id:string;nickname:string};
type Roster=ReturnType<typeof activityInvitationCommands>;
type Delegation=ReturnType<typeof activityDelegationCommands>;
type Invitation=ReturnType<Delegation['prepareAccept']>['invitation'];
type Role={id:string;event_id:string;user_id:string;permissions_json:string;created_at:string};
/** Every fact and write is privately bound to the immutable original group.
 * Original account names, authority, entropy and optional bot ordering remain. */
export function createOriginalLegacyInvitationBusiness(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,now:()=>Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void){
 const groupId=originalAdministrationGroup(db,binding,request),authority=createOriginalActivityPatchBusiness(db,binding,request),tokens=originalActivityTokenPreview(db,binding,request);
 const bound=()=>{if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original invitation namespace changed');};
 const required=()=>{bound();if(!db.inTransaction)throw Error('Original invitation requires its receipt transaction');};
 function plain<T extends object>(row:T){const {group_id,...value}=row as T&{group_id?:string};void group_id;return value as T;}
 const people=(id:string)=>{bound();return originalRegistrationPeople(db,binding,request,id).map(plain);};
 const snapshot=(id:string)=>authority.peopleSnapshot(id);
 function event(id:string){const value=authority.current(id);if(!value||value.status==='deleted')throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));return value;}
 function rosterPermission(event:EventRow,userId:string){authority.access(event.id,userId);if(!authority.scopes(event,userId).has('roster'))throw withApiError(new DomainError('ROSTER_PERMISSION','只有名單管理者可以建立補報名邀請',403));}
 function owner(event:EventRow,userId:string){authority.access(event.id,userId);if(!authority.scopes(event,userId).has('owner'))throw withApiError(new DomainError('ACTIVITY_PERMISSION','只有發起者或管理員可以邀請或撤銷活動管理者',403));}
 function mutable(event:EventRow){const message=registrationMutableBlocker(event,!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(groupId,event.id));if(message)throw new DomainError('ROSTER_LOCKED',message,409);}
 function rosterInvitation(id:string,token:string){const person=people(id).find(person=>person.status==='invited'&&person.invitation_token===token);if(!person)throw withApiError(new DomainError('INVITATION_NOT_FOUND','邀請不存在、已使用或已撤銷',404));return person;}
 function invitation(event:EventRow,token:string,time:Date){const row=db.prepare("SELECT * FROM management_invitations WHERE group_id=? AND event_id=? AND token=? AND status='pending'").get(groupId,event.id,token) as Invitation|undefined;
  if(!row||!authority.scopes(event,row.initiator_id).has('owner')||!(Date.parse(row.expires_at)>time.getTime()))throw withApiError(new DomainError('MANAGEMENT_INVITATION_NOT_FOUND','交接邀請不存在、已過期、已接受或已撤銷',404));return plain(row);}
 const roles=(id:string)=>{bound();return (db.prepare('SELECT r.*,u.nickname FROM event_roles r JOIN users u ON u.id=r.user_id WHERE r.group_id=? AND r.event_id=? ORDER BY r.created_at,r.id').all(groupId,id) as (Role&{nickname:string})[]).map(plain);};
 const invitations=(id:string)=>{bound();return (db.prepare('SELECT * FROM management_invitations WHERE group_id=? AND event_id=? ORDER BY id').all(groupId,id) as Invitation[]).map(plain);};
 const delegationSnapshot=(event:EventRow)=>({owner_name:(db.prepare('SELECT nickname FROM users WHERE id=?').get(event.owner_id) as {nickname:string}).nickname,roles:roles(event.id).map(role=>({id:role.id,name:role.nickname,permissions:JSON.parse(role.permissions_json) as string[]}))});
 function optional(id:string,run:()=>unknown){optionalEffect(db,run,()=>{hookError(id);});}
 const bot=()=>createOriginalRegistrationBot(db,binding,request,now,defaults);
 function append(event:EventRow,user:User,action:string,before:unknown,after:unknown,reason:string,stamp:string){if(authority.audit(event,user,action,before,after,reason,stamp))optional(event.id,()=>{bot().rosterUpdated(event.id,action,[],[]);if(action==='ownership_transferred')createOriginalActivityPatchBot(db,binding,request,now,defaults).broadcast(authority.current(event.id)!,'ownership_changed');});}
 function notify(event:EventRow,userId:string,kind:'ownership_transferred'|'cohost_accepted'|'cohost_removed',message:string,stamp:string){db.prepare('INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,?,?,?)').run(groupId,userId,event.id,kind,message,stamp);optional(event.id,()=>bot().personal(event.id,userId,kind));}
 function record(event:EventRow,user:User,action:string,before:ReturnType<typeof snapshot>,reason:string,stamp:string){const delta=rosterDelta(before,snapshot(event.id));if(authority.audit(event,user,action,{participants:delta.prior},{participants:delta.current},reason,stamp))optional(event.id,()=>bot().rosterUpdated(event.id,action,delta.prior as {id:string;status:string}[],delta.current as {id:string;status:string}[]));}
 function prepareIssue(event:EventRow,user:User,input:Parameters<Roster['prepareIssue']>[2]){rosterPermission(event,user.id);requireEventRevision(event,input.revision);mutable(event);return {event,input};}
 function prepareRosterAccept(event:EventRow,user:User,token:string,input:Parameters<Roster['prepareAccept']>[3],requireAgreement:boolean){requireEventRevision(event,input.revision);mutable(event);const person=rosterInvitation(event.id,token);
  if(requireAgreement&&input.conditionsVersion!==event.conditions_version)throw withApiError(new DomainError('CONDITIONS_CHANGED','安排已有變更，請重新核對後確認',409));
  if(!user.nickname)throw withApiError(new DomainError('NICKNAME_REQUIRED','請先設定稱呼再操作',400));
  if(db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(groupId,event.id,user.id))throw withApiError(new DomainError('ALREADY_REGISTERED','你已有本人報名，請讓名單管理者核對',409));
  const status=tokens.allocation(event,now());if(status==='waiting'&&!input.acceptWaiting)throw withApiError(new DomainError('WAITING_CONFIRM','目前需要候補，請明確接受候補後重試',409));return {event,person,status};}
 function issue(prepared:ReturnType<typeof prepareIssue>,user:User,time:Date){required();const {event,input}=prepared,id=event.id,stamp=legacyStamp(time),before=snapshot(id);
  for(const person of input.people)db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,name,note,payer_kind,status,invitation_token,created_at,updated_at) VALUES(?,?,?,?,?,?,'self','invited',?,?,?)").run(groupId,randomBytes(8).toString('hex'),id,user.id,person.name,person.note,randomBytes(24).toString('base64url'),stamp,stamp);
  record(event,user,'invite',before,input.reason,stamp);return null;}
 function acceptRoster(prepared:ReturnType<typeof prepareRosterAccept>,user:User,time:Date){required();const {event,person,status}=prepared,id=event.id,stamp=legacyStamp(time),before=snapshot(id),party=randomBytes(8).toString('hex');
  db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,'individual',?)").run(groupId,party,id,user.id,stamp);
  db.prepare("UPDATE attendees SET manager_id=?,user_id=?,name=?,party_id=?,status=?,invitation_token=NULL,updated_at=?,accepted_conditions_version=?,confirmation_state='accepted' WHERE group_id=? AND id=?").run(user.id,user.id,user.nickname,party,status,stamp,event.conditions_version,groupId,person.id);
  db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,id,user.id,stamp);
  db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)").run(groupId,person.id,id,event.conditions_version,user.id,user.nickname,stamp);
  record(event,user,'invitation_accepted',before,'',stamp);return person.id;}
 function prepareInvite(event:EventRow,user:User,input:Parameters<Delegation['prepareInvite']>[2]){owner(event,user.id);requireEventRevision(event,input.revision);if(event.archived_at)throw withApiError(new DomainError('ACTIVITY_ARCHIVED','請先取消歸檔再邀請管理者',409));let recipientId:string|null=null;
  if(input.attendeeId){const person=people(event.id).find(person=>person.id===input.attendeeId&&person.user_id&&person.status!=='withdrawn');if(!person)throw withApiError(new DomainError('MANAGEMENT_RECIPIENT','對方尚未綁定本人報名，請使用專屬交接連結',400));recipientId=person.user_id as string;if(recipientId===user.id||recipientId===event.owner_id)throw withApiError(new DomainError('MANAGEMENT_SELF','不能邀請自己或現任發起者接受交接',400));}
  const permissions=input.kind==='cohost'?[...new Set(input.permissions)].sort():[];return {event,input,recipientId,permissions};}
 function invite(prepared:ReturnType<typeof prepareInvite>,user:User,time:Date){required();const {event,input,recipientId,permissions}=prepared,id=event.id,stamp=legacyStamp(time);
  if(input.kind==='transfer')db.prepare("UPDATE management_invitations SET status='revoked' WHERE group_id=? AND event_id=? AND kind='transfer' AND status='pending'").run(groupId,id);
  const invitationId=randomBytes(8).toString('hex'),token=randomBytes(24).toString('base64url'),expiresAt=legacyStamp(new Date(time.getTime()+7*86400000));
  db.prepare('INSERT INTO management_invitations(group_id,id,event_id,token,kind,target_name,recipient_id,permissions_json,initiator_id,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(groupId,invitationId,id,token,input.kind,input.targetName,recipientId,JSON.stringify(permissions),user.id,stamp,expiresAt);
  append(event,user,'management_invited',{}, {invitation_id:invitationId,kind:input.kind,target_name:input.targetName,permissions,expires_at:expiresAt},input.reason,stamp);return invitationId;}
 function recipient(value:Invitation,userId:string|null){if(value.recipient_id&&value.recipient_id!==userId)throw withApiError(new DomainError('MANAGEMENT_RECIPIENT','這份交接邀請屬於另一位報名者，請使用受邀帳號',403));}
 function prepareManagerAccept(event:EventRow,user:User,token:string,input:Parameters<Delegation['prepareAccept']>[3]){const value=invitation(event,token,now());recipient(value,user.id);requireEventRevision(event,input.revision);if(event.owner_id===user.id||value.initiator_id===user.id)throw withApiError(new DomainError('MANAGEMENT_SELF','不能接受自己發出的交接邀請或現任發起者的交接',409));return {event,invitation:value};}
 function acceptManager(prepared:ReturnType<typeof prepareManagerAccept>,user:User,time:Date){required();const {event,invitation}=prepared,id=event.id,stamp=legacyStamp(time);let before:Record<string,unknown>=delegationSnapshot(event);
  if(invitation.kind==='transfer'){
   db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run(user.id,groupId,id);db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').run(groupId,id,user.id);db.prepare("UPDATE management_invitations SET status='revoked' WHERE group_id=? AND event_id=? AND status='pending'").run(groupId,id);
   notify(event,event.owner_id,'ownership_transferred',event.title+' 已由 '+user.nickname+' 接任发起者；你仍可管理自己的报名',stamp);
  }else{
   const accepted=new Set<string>(JSON.parse(invitation.permissions_json));
   if(accepted.has('settlement')){const priorRoles=db.prepare('SELECT * FROM event_roles WHERE group_id=? AND event_id=?').all(groupId,id) as Role[];
    for(const role of priorRoles){const prior=new Set<string>(JSON.parse(role.permissions_json));if(role.user_id!==user.id&&prior.delete('settlement')){if(prior.size)db.prepare('UPDATE event_roles SET permissions_json=? WHERE group_id=? AND id=?').run(JSON.stringify([...prior].sort()),groupId,role.id);else db.prepare('DELETE FROM event_roles WHERE group_id=? AND id=?').run(groupId,role.id);notify(event,role.user_id,'cohost_removed',event.title+' 已另行指定结算人，你的结算权限已撤销',stamp);}}
    const prior=priorRoles.find(role=>role.user_id===user.id);if(prior)for(const permission of JSON.parse(prior.permissions_json))accepted.add(permission);}
   db.prepare('INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(group_id,event_id,user_id) DO UPDATE SET permissions_json=excluded.permissions_json').run(groupId,randomBytes(8).toString('hex'),id,user.id,JSON.stringify([...accepted].sort()),stamp);
   notify(event,event.owner_id,'cohost_accepted',user.nickname+' 已接受 '+event.title+' 的协办邀请',stamp);
  }
  db.prepare("UPDATE management_invitations SET status='accepted',accepted_by=?,accepted_at=? WHERE group_id=? AND id=?").run(user.id,stamp,groupId,invitation.id);db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,id,user.id,stamp);
  let after:Record<string,unknown>=delegationSnapshot(authority.current(id)!);if(invitation.kind==='transfer'&&JSON.stringify(before)===JSON.stringify(after)){before={...before,owner_id:event.owner_id};after={...after,owner_id:user.id};}
  append(event,user,invitation.kind==='transfer'?'ownership_transferred':'cohost_joined',before,after,'本人接受管理邀请',stamp);return invitation.id;}
 function prepareRevokeInvitation(event:EventRow,user:User,itemId:string,input:Parameters<Delegation['prepareRevokeInvitation']>[3]){owner(event,user.id);requireEventRevision(event,input.revision);const value=db.prepare("SELECT * FROM management_invitations WHERE group_id=? AND event_id=? AND id=? AND status='pending'").get(groupId,event.id,itemId) as Invitation|undefined;if(!value)throw withApiError(new DomainError('MANAGEMENT_INVITATION_NOT_FOUND','沒有這份待接受邀請',404));return {event,input,itemId,invitation:plain(value)};}
 function revokeInvitation(prepared:ReturnType<typeof prepareRevokeInvitation>,user:User,time:Date){required();const {event,input,itemId,invitation}=prepared,stamp=legacyStamp(time);db.prepare("UPDATE management_invitations SET status='revoked' WHERE group_id=? AND id=?").run(groupId,itemId);append(event,user,'management_invitation_revoked',{invitation_id:itemId,target_name:invitation.target_name,kind:invitation.kind},{},input.reason,stamp);return itemId;}
 function prepareRevokeRole(event:EventRow,user:User,itemId:string,input:Parameters<Delegation['prepareRevokeRole']>[3]){owner(event,user.id);requireEventRevision(event,input.revision);const role=db.prepare('SELECT r.*,u.nickname FROM event_roles r JOIN users u ON u.id=r.user_id WHERE r.group_id=? AND r.event_id=? AND r.id=?').get(groupId,event.id,itemId) as (Role&{nickname:string})|undefined;if(!role)throw withApiError(new DomainError('MANAGEMENT_ROLE_NOT_FOUND','沒有這位協辦',404));return {event,input,itemId,role:plain(role)};}
 function revokeRole(prepared:ReturnType<typeof prepareRevokeRole>,user:User,time:Date){required();const {event,input,itemId,role}=prepared,stamp=legacyStamp(time),before=delegationSnapshot(event).roles;db.prepare('DELETE FROM event_roles WHERE group_id=? AND id=?').run(groupId,itemId);append(event,user,'cohost_removed',{roles:before},{roles:delegationSnapshot(event).roles},input.reason,stamp);notify(event,role.user_id,'cohost_removed',event.title+' 的协办权限已撤销：'+input.reason,stamp);return itemId;}
 return {event,access:authority.access,rosterPermission,owner,rosterInvitation,invitation,recipient,people,roles,invitations,
  acceptedPerson:(id:string,personId:string,userId:string)=>!!db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND id=? AND user_id=? AND manager_id=?').get(groupId,id,personId,userId,userId),
  acceptedManager:(id:string,token:string,userId:string)=>!!db.prepare("SELECT 1 FROM management_invitations WHERE group_id=? AND event_id=? AND token=? AND status='accepted' AND accepted_by=?").get(groupId,id,token,userId),
  priorRole:(id:string,userId:string)=>!!db.prepare('SELECT 1 FROM event_roles WHERE group_id=? AND id=? AND user_id=?').get(groupId,id,userId),
  roster:{prepareIssue,prepareAccept:prepareRosterAccept,issue,accept:acceptRoster},manager:{prepareInvite,invite,prepareAccept:prepareManagerAccept,accept:acceptManager,prepareRevokeInvitation,revokeInvitation,prepareRevokeRole,revokeRole}};
}

/** Preserve the opaque legacy marker and commit required receipt pairs atomically.
 * Existing frozen receipts are checked by the registrar without adoption. */
export function recordOriginalLegacyInvitationReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,result:{id:string;starts_at:string},stamp:string){
 const groupId=originalAdministrationGroup(db,binding,request),json=JSON.stringify(result),unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
 if(!db.inTransaction)throw Error('Original invitation requires its business transaction');
 if(db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes!==1)throw unavailable();
 const saved=readOriginalActivityCommandReceipt(db,binding,request,userId,key,signature);
 if(!saved||saved.response_json!==json||saved.response_status!==200||saved.created_at!==stamp)throw unavailable();
}
