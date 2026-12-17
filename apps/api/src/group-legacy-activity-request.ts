import type {DB,GroupContext} from '@qgroup/database';
import {ActivityDraftResult,AttendanceResult,SettlementResult,FinanceResult,PlaylistResult,AcceptActivityAccess,ActivityAccessResult,
 ChangeActivityLifecycle,SubmitRegistration,ChangeRegistration,RespondActivityConditions,
 ChangeAttendance,AddOnsite,FinanceSaveInput,SaveSettlement,SaveRoomPlan,PlaylistCommand,
 IssueActivityInvitations,AcceptActivityInvitation,ActivityInvitationResult,
 IssueAttendeeClaim,RequestAttendeeClaim,DecideAttendeeClaim,AttendeeClaimResult,
 InviteActivityManager,AcceptActivityManager,RevokeActivityManager,ActivityDelegationResult} from '@qgroup/contracts';
import type {z} from 'zod';
import type {GroupLegacyRequestCheck} from '@qgroup/contracts';
import {ActivityTokenPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {hash} from './security';
import {authorizeGroupActivityResult,type GroupActivityOperation,type GroupActivityOperationDetail} from './group-activity-results';
import {groupRequireFinanceAuthority} from './group-finance-command';
import {requireGroupSettlement} from './group-settlement-context';
import {authorizeGroupPlaylistCommand} from './group-playlist-results';
import {readGroupAuthorityResult} from './group-activity-authority-results';
import {requireGroupActivityAccess} from './group-activities-repository';
type Recovery={signature:string;musicAccessRequired?:false;authorize:(db:DB,context:GroupContext,raw:unknown)=>string};
const invalid=()=>withApiError(new DomainError('LEGACY_SOURCE_UNAVAILABLE','無法核對舊操作來源，請保全原紀錄；不能改用新版重送',409));
/** Original signatures use each route's parsed input and encoded identities.
 * Authorization is read-only and rechecks current resource authority. */
export function legacyActivityRequest(check:z.infer<typeof GroupLegacyRequestCheck>):Recovery|undefined{
 if(check.method!=='POST')return undefined;
 const route=/^\/api\/v2\/activities\/([^/]+)\/(.+)$/.exec(check.path);if(!route)return undefined;
 const id=decodeURIComponent(route[1]!),suffix=route[2]!,digest=(input:unknown)=>hash(JSON.stringify(input));
 const access=/^access\/([^/]+)\/accept$/.exec(suffix);
 if(access){
  const {token}=ActivityTokenPath.parse({id,token:decodeURIComponent(access[1]!)}),input=AcceptActivityAccess.parse(check.data);
  return {signature:'activity-access:'+digest({id,token,input}),musicAccessRequired:false,authorize(db,context,raw){
   if(ActivityAccessResult.parse(raw).id!==id)throw invalid();
   requireGroupActivityAccess(db,context,id);
   // A current public/owner permission cannot stand in for the accepted grant.
   // The frozen receipt proves the original token; it need not still be usable.
   if(!db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').get(context.groupId,id,context.actorId))throw invalid();
   return id;
  }};
 }
 function activity(signature:string,operation:GroupActivityOperation,detail:GroupActivityOperationDetail={},shape:'activity'|'attendance'|'rooms'='activity'):Recovery{
  return {signature,authorize(db,context,raw){
   const result=shape==='attendance'?{...AttendanceResult.parse(raw),removed:false}:shape==='rooms'?{...SettlementResult.parse(raw),removed:false}:ActivityDraftResult.parse(raw);
   if(result.id!==id)throw invalid();authorizeGroupActivityResult(db,context,result,operation,detail);return id;
  }};
 }
 function authority(protocol:'invitation'|'claim'|'delegation',action:string,target:string,input:unknown):Recovery{
  return {signature:(protocol==='claim'?'attendee-claim':'activity-'+protocol)+':'+encodeURIComponent(id)+':'+action+':'+hash(target)+':'+digest(input),authorize(db,context,raw){
   const expected=(protocol==='claim'?AttendeeClaimResult:protocol==='delegation'?ActivityDelegationResult:ActivityInvitationResult).parse(raw),result=readGroupAuthorityResult(db,context,check.requestKey);
   if(expected.id!==id||!result||JSON.stringify(result)!==JSON.stringify(expected))throw invalid();return id;
  }};
 }
 if(suffix==='invitations')return authority('invitation','issue','',IssueActivityInvitations.parse(check.data));
 const invitation=/^invitations\/([^/]+)\/accept$/.exec(suffix);
 if(invitation)return authority('invitation','accept',decodeURIComponent(invitation[1]!),AcceptActivityInvitation.parse(check.data));
 if(suffix==='claims'){const input=IssueAttendeeClaim.parse(check.data);return authority('claim','issue',input.attendeeId,input);}
 const claimRequest=/^claims\/preview\/([^/]+)\/request$/.exec(suffix);
 if(claimRequest)return authority('claim','request',decodeURIComponent(claimRequest[1]!),RequestAttendeeClaim.parse(check.data));
 const claim=/^claims\/([^/]+)$/.exec(suffix);
 if(claim){const input=DecideAttendeeClaim.parse(check.data);return authority('claim',input.decision,decodeURIComponent(claim[1]!),input);}
 if(suffix==='delegation/invitations')return authority('delegation','invite','',InviteActivityManager.parse(check.data));
 const delegationAccept=/^delegation\/preview\/([^/]+)\/accept$/.exec(suffix);
 if(delegationAccept)return authority('delegation','accept',decodeURIComponent(delegationAccept[1]!),AcceptActivityManager.parse(check.data));
 const revoke=/^delegation\/(invitations|roles)\/([^/]+)\/revoke$/.exec(suffix);
 if(revoke)return authority('delegation',revoke[1]==='roles'?'revoke-role':'revoke-invitation',decodeURIComponent(revoke[2]!),RevokeActivityManager.parse(check.data));
 if(suffix==='lifecycle'){
  const input=ChangeActivityLifecycle.parse(check.data);return activity('activity-lifecycle:'+encodeURIComponent(id)+':'+input.action+':'+digest(input),'lifecycle',{action:input.action});
 }
 if(suffix==='registration'){
  const input=SubmitRegistration.parse(check.data);return activity('activity-registration:'+encodeURIComponent(id)+'::signup:'+digest(input),'registration',{action:'signup'});
 }
 const person=/^attendees\/([^/]+)\/(registration|conditions)$/.exec(suffix);
 if(person){
  const personId=decodeURIComponent(person[1]!);
  if(person[2]==='registration'){
   const input=ChangeRegistration.parse(check.data);return activity('activity-registration:'+encodeURIComponent(id)+':'+encodeURIComponent(personId)+':'+input.action+':'+digest(input),'registration',{personId,action:input.action});
  }
  const input=RespondActivityConditions.parse(check.data);return activity('activity-management:consent:'+encodeURIComponent(id)+':'+encodeURIComponent(personId)+':'+digest(input),'consent',{personId,action:input.decision});
 }
 const attendance=/^attendance\/([^/]+)$/.exec(suffix);
 if(attendance){const personId=decodeURIComponent(attendance[1]!),input=ChangeAttendance.parse(check.data);return activity('activity-attendance:'+encodeURIComponent(id)+':'+encodeURIComponent(personId)+':'+digest(input),'attendance',{personId,action:'change'},'attendance');}
 if(suffix==='onsite'){const input=AddOnsite.parse(check.data);return activity('activity-attendance:'+encodeURIComponent(id)+':onsite:'+digest(input),'onsite',{action:'add'},'attendance');}
 if(suffix==='rooms'){const input=SaveRoomPlan.parse(check.data);return activity('rooms:'+encodeURIComponent(id)+':'+digest(input),'rooms',{},'rooms');}
 if(suffix==='finance'){
  const input=FinanceSaveInput.parse(check.data);return {signature:'finance:'+encodeURIComponent(id)+':'+digest(input),authorize(db,context,raw){
   if(FinanceResult.parse(raw).id!==id)throw invalid();groupRequireFinanceAuthority(db,context,id,input.operation);return id;
  }};
 }
 if(suffix==='settlement'){
  const input=SaveSettlement.parse(check.data);return {signature:'settlement:'+encodeURIComponent(id)+':'+digest(input),authorize(db,context,raw){
   if(SettlementResult.parse(raw).id!==id)throw invalid();requireGroupSettlement(db,context,id);return id;
  }};
 }
 if(suffix==='playlist'){
  const input=PlaylistCommand.parse(check.data);return {signature:'playlist:'+digest({id,input}),authorize(db,context,raw){
   const result=PlaylistResult.parse(raw);if(result.id!==id||'songId' in input&&input.songId!==result.songId)throw invalid();authorizeGroupPlaylistCommand(db,context,id,input,true);return id;
  }};
 }
 return undefined;
}
