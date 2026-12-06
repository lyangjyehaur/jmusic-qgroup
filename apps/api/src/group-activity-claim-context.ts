import {groupActivityNameSQL} from './group-activity-names';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {groupActivityPeople} from './group-activity-arrangements';
import {requireGroupActivityAccess,groupEventScopes} from './group-activities-repository';
import {groupTokenEvent} from './group-activity-token-context';
import {claimBlocker} from './activity-claims';
import type {EventRow} from './activity-arrangements';
export type GroupClaim={id:string;event_id:string;attendee_id:string;token:string;issuer_id:string;requester_id:string|null;status:string;expires_at:string;created_at:string;decided_at:string|null};
export type ClaimPerson=ReturnType<typeof groupActivityPeople>[number];
export function groupClaimPerson(db:DB,context:GroupContext,id:string,attendeeId:string) {
  const person=groupActivityPeople(db,context,id).find(p=>p.id===attendeeId&&p.status!=='withdrawn');
  if(!person)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這條報名不存在或已退出',404));return person;
}
export function mayManageGroupClaim(db:DB,context:GroupContext,id:string,person:ClaimPerson) {
  return person.manager_id===context.actorId||groupEventScopes(db,context,id).has('roster');
}
export function requireGroupClaimManagement(db:DB,context:GroupContext,id:string,attendeeId:string) {
  const event=requireGroupActivityAccess(db,context,id),person=groupClaimPerson(db,context,id,attendeeId);
  if(!mayManageGroupClaim(db,context,id,person))throw withApiError(new DomainError('CLAIM_PERMISSION','只有原管理人或名單協辦可以核對認領',403));
  return {event,person};
}
export function readGroupClaim(db:DB,context:GroupContext,id:string,claimId:string) {
  return withGroupTransaction(db,context,()=>{
    if(!['member','resource'].includes(context.authority))throw withApiError(new DomainError('CLAIM_PERMISSION','只有原管理人或名單協辦可以核對認領',403));
    requireGroupActivityAccess(db,context,id);
    const row=db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND event_id=? AND id=?').get(context.groupId,id,claimId) as GroupClaim|undefined;
    if(!row)throw withApiError(new DomainError('CLAIM_NOT_FOUND','認領申請不存在',404));return row;
  });
}
export function groupClaimEligible(event:EventRow,person:ClaimPerson) {
  const message=claimBlocker(event,person);if(message)throw new DomainError('CLAIM_INELIGIBLE',message,409);
}
export const groupClaimActive=(claim:GroupClaim,now:Date)=>['invited','requested'].includes(claim.status)&&Date.parse(claim.expires_at)>now.getTime();
export function groupClaimTokenFacts(db:DB,context:GroupContext,token:string) {
  return withGroupTransaction(db,context,()=>{
    const event=groupTokenEvent(db,context,'claim_request');
    const claim=db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND event_id=? AND token=?').get(context.groupId,event.id,token) as GroupClaim;
    const person=db.prepare(`SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,${groupActivityNameSQL('a.group_id','a.manager_id','a.event_id')} AS manager_name,p.queue_mode
      FROM attendees a JOIN users account ON account.id=a.manager_id LEFT JOIN group_member_profiles m ON m.group_id=a.group_id AND m.user_id=a.manager_id
      LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
      WHERE a.group_id=? AND a.event_id=? AND a.id=?`).get(context.groupId,event.id,claim.attendee_id) as ClaimPerson;
    groupClaimEligible(event,person);return {event,claim,person};
  });
}
export function groupClaimDuplicate(db:DB,groupId:string,id:string,userId:string|null) {
  return !!userId&&!!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(groupId,id,userId);
}
