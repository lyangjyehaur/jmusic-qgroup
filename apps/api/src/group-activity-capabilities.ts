import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { ActivityCapabilities } from '@qgroup/contracts';
import { groupEventScopes, requireGroupActivityAccess } from './group-activities-repository';
import { groupActivityLifecycle } from './group-activity-lifecycle';
import { groupActivityArrangements } from './group-activity-drafts';
import { groupSettlementVersion } from './group-settlement-context';
import { groupAttendanceEntryCapabilities } from './group-activity-attendance';

export function groupActivityDelegationSummary(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id);
    const owner=db.prepare(`SELECT COALESCE(m.nickname,u.nickname) AS name FROM users u
      LEFT JOIN group_member_profiles m ON m.group_id=? AND m.user_id=u.id WHERE u.id=?`).get(context.groupId,event.owner_id) as {name:string};
    const roles=(db.prepare(`SELECT r.id,COALESCE(m.nickname,u.nickname) AS name,r.permissions_json FROM event_roles r JOIN users u ON u.id=r.user_id
      LEFT JOIN group_member_profiles m ON m.group_id=r.group_id AND m.user_id=r.user_id WHERE r.group_id=? AND r.event_id=? ORDER BY r.created_at,r.id`)
      .all(context.groupId,id) as {id:string;name:string;permissions_json:string}[]).map(({permissions_json,...role})=>({...role,permissions:JSON.parse(permissions_json) as string[]}));
    return {ownerName:owner.name,isOwner:event.owner_id===context.actorId,myScopes:[...groupEventScopes(db,context,id)],roles};
  });
}
export function groupActivityCapabilities(db:DB,context:GroupContext,id:string,time:Date) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id),roles=groupActivityDelegationSummary(db,context,id);
    const hasSettlement=!!db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,groupSettlementVersion(db,context,id));
    return ActivityCapabilities.parse({ownerName:roles.ownerName,settlerName:roles.roles.find(role=>role.permissions.includes('settlement'))?.name??null,
      collaborators:roles.roles.map(role=>role.name),isOwner:roles.isOwner,myScopes:roles.myScopes,
      canEditArrangements:event.lifecycle!=='draft'&&groupActivityArrangements(db,context,id).canEdit,
      canManageSettlement:roles.myScopes.includes('settlement'),hasSettlement,lifecycle:groupActivityLifecycle(db,context,id,time),
      attendance:groupAttendanceEntryCapabilities(db,context,id,time)});
  });
}
