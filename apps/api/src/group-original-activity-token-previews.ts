import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {activityState,DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent,originalActivityAccessMusicGate,originalActivityAccessScopes} from './group-original-activity-access';
import {originalRegistrationPeople} from './group-original-activity-registration';
import {registrationMutableBlocker} from './activity-registration';
import {allocateActivity} from './activity-publish';
import type {EventRow} from './activity-arrangements';
import type {Security} from './security';

type Person=ReturnType<typeof originalRegistrationPeople>[number];
type Claim={id:string;event_id:string;attendee_id:string;token:string;issuer_id:string;requester_id:string|null;status:string;expires_at:string;created_at:string;decided_at:string|null};
type Invitation={id:string;event_id:string;token:string;kind:'cohost'|'transfer';target_name:string;recipient_id:string|null;permissions_json:string;status:string;initiator_id:string;accepted_by:string|null;created_at:string;expires_at:string;accepted_at:string|null};

/** Retain the original rate limit and music gate, before path/viewer parsing. */
export function originalActivityTokenPreviewOptions(db:DB,security:Security,original?:OriginalAdministrationBinding){
 if(original)originalAdministrationGroup(db,original);
 return {...(original?{onRequest:original.onRequest,preHandler:async(request:FastifyRequest)=>{originalActivityAccessMusicGate(db,original,security,request);}}:{}),config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
}

/** Token previews are read-only. Only the private original binding chooses the
 * namespace; account names, token state and rejection ordering remain original. */
export function originalActivityTokenPreview(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest){
 const groupId=originalAdministrationGroup(db,binding,request);
 const people=(id:string)=>originalRegistrationPeople(db,binding,request,id);
 const scopes=(event:EventRow,userId:string)=>originalActivityAccessScopes(db,binding,request,event,userId);
 function event(id:string){
  const row=originalActivityAccessEvent(db,binding,request,id);
  if(!row||row.status==='deleted')throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));
  return row;
 }
 function invitation(id:string,token:string){
  const person=people(id).find(person=>person.status==='invited'&&person.invitation_token===token);
  if(!person)throw withApiError(new DomainError('INVITATION_NOT_FOUND','邀請不存在、已使用或已撤銷',404));
  return person;
 }
 function allocation(event:EventRow,time:Date){
  const roster=people(event.id);
  return activityState(event,time).registrationOpen?allocateActivity(roster,event.capacity,['new']).get('new')!:!event.capacity||roster.filter(person=>person.status==='confirmed').length<event.capacity?'confirmed' as const:'waiting' as const;
 }
 function person(event:EventRow,id:string){
  const row=people(event.id).find(person=>person.id===id&&person.status!=='withdrawn');
  if(!row)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這條報名不存在或已退出',404));
  return row;
 }
 function claimToken(event:EventRow,token:string,time:Date,blocker:(event:EventRow,person:Person)=>string){
  const claim=db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND event_id=? AND token=?').get(groupId,event.id,token) as Claim|undefined;
  if(!claim||!['invited','requested'].includes(claim.status)||!(Date.parse(claim.expires_at)>time.getTime()))throw withApiError(new DomainError('CLAIM_NOT_FOUND','認領連結不存在、已使用、撤銷或過期',404));
  const row=person(event,claim.attendee_id),message=blocker(event,row);
  if(message)throw new DomainError('CLAIM_INELIGIBLE',message,409);
  if(!(claim.issuer_id&&(row.manager_id===claim.issuer_id||scopes(event,claim.issuer_id).has('roster'))))throw withApiError(new DomainError('CLAIM_ISSUER_CHANGED','原邀請人已失去管理權限，請重新邀請',409));
  return {claim,person:row};
 }
 function delegationInvitation(event:EventRow,token:string,time:Date){
  const row=db.prepare("SELECT * FROM management_invitations WHERE group_id=? AND event_id=? AND token=? AND status='pending'").get(groupId,event.id,token) as Invitation|undefined;
  if(!row||!scopes(event,row.initiator_id).has('owner')||!(Date.parse(row.expires_at)>time.getTime()))throw withApiError(new DomainError('MANAGEMENT_INVITATION_NOT_FOUND','交接邀請不存在、已過期、已接受或已撤銷',404));
  return row;
 }
 return {event,invitation,allocation,person,claimToken,delegationInvitation,
  blocker:(event:EventRow)=>registrationMutableBlocker(event,!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(groupId,event.id)),
  completedClaim:(id:string,token:string,viewer:string|null)=>db.prepare("SELECT attendee_id FROM attendee_claims WHERE group_id=? AND event_id=? AND token=? AND status='approved' AND requester_id=?").get(groupId,id,token,viewer??'') as {attendee_id:string}|undefined,
  duplicate:(id:string,viewer:string|null)=>!!viewer&&!!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(groupId,id,viewer),
  ownerName:(event:EventRow)=>(db.prepare('SELECT nickname FROM users WHERE id=?').get(event.owner_id) as {nickname:string}).nickname,
 };
}
