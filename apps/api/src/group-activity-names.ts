import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {hash} from './security';

/** SQL references are code-owned identifiers, never request values. Names grant no identity or access. */
export function groupActivityNameSQL(group:string,user:string,event:string){
 for(const value of [group,user,event])if(!/^(?:[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*|\$[a-zA-Z][a-zA-Z0-9]*)$/.test(value))throw Error('Invalid activity name SQL reference');
 return `CASE WHEN ${user} IS NULL THEN NULL ELSE COALESCE(
  (SELECT n.nickname FROM group_member_profiles n WHERE n.group_id=${group} AND n.user_id=${user}),
  (SELECT NULLIF(n.name,'') FROM attendees n WHERE n.group_id=${group} AND n.event_id=${event} AND n.user_id=${user} ORDER BY n.seq LIMIT 1),
  (SELECT NULLIF(n.target_name,'') FROM management_invitations n WHERE n.group_id=${group} AND n.event_id=${event} AND n.accepted_by=${user} AND n.status='accepted' ORDER BY n.accepted_at DESC,n.created_at DESC,n.id DESC LIMIT 1),
  '參與者') END`;
}

/** Callers authorize the activity before using names; invitation previews use only the exact sealed event. */
export function readGroupActivityName(db:DB,context:GroupContext,eventId:string,userId:string){
 return withGroupTransaction(db,context,()=>{
  if(!['member','resource','invitation','bot','public'].includes(context.authority)||
   (['resource','invitation'].includes(context.authority)&&(context.resourceKind!=='activity'||context.resourceId!==eventId)))
   throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));
  const row=db.prepare(`SELECT ${groupActivityNameSQL('e.group_id','$userId','e.id')} AS name FROM events e WHERE e.group_id=$groupId AND e.id=$eventId`).get({groupId:context.groupId,eventId,userId}) as {name:string}|undefined;
  if(!row)throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));return row.name;
 });
}

/** A guest keeps the name saved for this invitation; a shared-account nickname is never imported. */
export function groupInvitationActorName(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='invitation'||context.actorId==='anonymous'||!context.resourceId||!context.credentialHash)
   throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
  const profile=db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(context.groupId,context.actorId) as {nickname:string}|undefined;if(profile)return profile.nickname;
  const rows=context.purpose==='delegation_accept'?
   db.prepare("SELECT token,target_name AS name FROM management_invitations WHERE group_id=? AND event_id=? AND status='pending'").all(context.groupId,context.resourceId):context.purpose==='roster_accept'?
   db.prepare("SELECT invitation_token AS token,name FROM attendees WHERE group_id=? AND event_id=? AND status='invited'").all(context.groupId,context.resourceId):
   db.prepare("SELECT c.token,a.name FROM attendee_claims c JOIN attendees a ON a.group_id=c.group_id AND a.event_id=c.event_id AND a.id=c.attendee_id WHERE c.group_id=? AND c.event_id=? AND c.status IN ('invited','requested')").all(context.groupId,context.resourceId);
  const name=(rows as {token:string;name:string}[]).find(row=>hash(row.token)===context.credentialHash)?.name;
  return name||readGroupActivityName(db,context,context.resourceId,context.actorId);
 });
}
