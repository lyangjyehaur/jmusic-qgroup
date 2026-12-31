import { activitySections } from './activity-card-summary';
import {groupActivityNameSQL,readGroupActivityName} from './group-activity-names';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { ActivityCapabilities } from '@qgroup/contracts';
import { groupEventScopes, requireGroupActivityAccess } from './group-activities-repository';
import { groupActivityLifecycle } from './group-activity-lifecycle';
import { groupActivityArrangements } from './group-activity-drafts';
import { groupSettlementVersion } from './group-settlement-context';
import { groupAttendanceEntryCapabilities } from './group-activity-attendance';
import { safeAvatar } from './qq-provider';

export function groupActivityDelegationSummary(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id);
    const owner={name:readGroupActivityName(db,context,id,event.owner_id)};
    const roles=(db.prepare(`SELECT r.id,${groupActivityNameSQL('r.group_id','r.user_id','r.event_id')} AS name,r.permissions_json FROM event_roles r JOIN users u ON u.id=r.user_id
      LEFT JOIN group_member_profiles m ON m.group_id=r.group_id AND m.user_id=r.user_id WHERE r.group_id=? AND r.event_id=? ORDER BY r.created_at,r.id`)
      .all(context.groupId,id) as {id:string;name:string;permissions_json:string}[]).map(({permissions_json,...role})=>({...role,permissions:JSON.parse(permissions_json) as string[]}));
    return {ownerName:owner.name,isOwner:groupEventScopes(db,context,id).has('owner'),myScopes:[...groupEventScopes(db,context,id)],roles};
  });
}
export function groupActivityCapabilities(db:DB,context:GroupContext,id:string,time:Date) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id),roles=groupActivityDelegationSummary(db,context,id);
    const version=groupSettlementVersion(db,context,id),hasSettlement=!!db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version);
    return ActivityCapabilities.parse({ownerName:roles.ownerName,settlerName:roles.roles.find(role=>role.permissions.includes('settlement'))?.name??null,
      collaborators:roles.roles.map(role=>role.name),isOwner:roles.isOwner,myScopes:roles.myScopes,
      canEditArrangements:event.lifecycle!=='draft'&&groupActivityArrangements(db,context,id).canEdit,
      canManageSettlement:roles.myScopes.includes('settlement'),hasSettlement,lifecycle:groupActivityLifecycle(db,context,id,time),
      attendance:groupAttendanceEntryCapabilities(db,context,id,time)});
  });
}

export function groupMemberActivityDetails(db:DB,context:GroupContext,id:string,time:Date,qqClientId?:string) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id),capabilities=groupActivityCapabilities(db,context,id,time);
    const profile=qqClientId ? db.prepare(`SELECT ep.avatar_url
      FROM external_identities ei JOIN external_profiles ep
        ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id
      WHERE ei.user_id=? AND ei.provider='qq' AND ei.client_id=?`)
      .get(event.owner_id,qqClientId) as {avatar_url:string|null}|undefined : undefined;
    return {capabilities,sections:activitySections(db,id,groupSettlementVersion(db,context,id),context.groupId),ownerAvatarUrl:safeAvatar(profile?.avatar_url??'')};
  });
}
