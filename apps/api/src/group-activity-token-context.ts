import { withGroupTransaction, requireActivityInvitationGroup, type DB, type GroupContext } from '@qgroup/database';
import type { FastifyRequest } from 'fastify';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { requireGroupReady, groupAuthorityScope } from './group-security';
import type { Security } from './security';
import type { EventRow } from './activity-arrangements';

export function groupTokenRead(db:DB,security:Security,request:FastifyRequest,groupId:string,id:string,token:string,purpose:NonNullable<GroupContext['purpose']>,now:()=>Date) {
  requireGroupReady(db);
  const session=security.read(request);
  const user=session?.kind==='member'?security.scopedMember(request):null;
  return {user,context:requireActivityInvitationGroup(db,groupId,id,token,purpose,user?.id??null,now)};
}
export function groupTokenWrite(db:DB,security:Security,request:FastifyRequest,groupId:string,id:string,token:string,purpose:NonNullable<GroupContext['purpose']>,now:()=>Date) {
  const user=security.memberWrite(request);
  requireGroupReady(db);
  const context=requireActivityInvitationGroup(db,groupId,id,token,purpose,user.id,now);
  if(request.headers['x-group-scope']!==groupAuthorityScope(user.scope,context))
    throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));
  return {user,context};
}
/** Token facts are used only by their preview/accept commands, never generic activity APIs. */
export function groupTokenEvent(db:DB,context:GroupContext,purpose:NonNullable<GroupContext['purpose']>) {
  return withGroupTransaction(db,context,()=>{
    if(context.authority!=='invitation'||context.purpose!==purpose||context.resourceKind!=='activity')
      throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));
    return db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(context.groupId,context.resourceId) as EventRow;
  });
}
export function groupTokenActor(db:DB,context:GroupContext) {
  return withGroupTransaction(db,context,()=>{
    if(context.authority!=='invitation'||context.actorId==='anonymous') throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
    return db.prepare(`SELECT u.id,COALESCE(p.nickname,u.nickname) AS nickname FROM users u
      LEFT JOIN group_member_profiles p ON p.group_id=? AND p.user_id=u.id WHERE u.id=?`).get(context.groupId,context.actorId) as {id:string;nickname:string};
  });
}
