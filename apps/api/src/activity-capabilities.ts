import type { DB } from '@qgroup/database';
import { ActivityCapabilities } from '@qgroup/contracts';
import { requireActivityAccess } from './activity-access';
import { eventRow } from './activity-arrangements';
import { activityLifecycle } from './activity-lifecycle';
import { activityArrangements } from './activity-management';
import { activityDelegationSummary } from './activity-delegation';
import { settlementVersion } from './settlement-context';
import { attendanceEntryCapabilities } from './activity-attendance';

/** Called inside the detail transaction after applying the original access policy. */
export function activityCapabilities(db: DB, id: string, userId: string, now: Date) {
  requireActivityAccess(db,id,userId);
  const event=eventRow(db,id)!,roles=activityDelegationSummary(db,event,userId);
  const hasSettlement=!!db.prepare('SELECT 1 FROM settlement_history WHERE event_id=? AND version=?').get(id,settlementVersion(db,id));
  return ActivityCapabilities.parse({
    ownerName:roles.ownerName,settlerName:roles.roles.find(role=>role.permissions.includes('settlement'))?.name??null,collaborators:roles.roles.map(role=>role.name),
    isOwner:roles.isOwner,myScopes:roles.myScopes,
    canEditArrangements:event.lifecycle!=='draft'&&activityArrangements(db,id,userId).canEdit,
    canManageSettlement:roles.myScopes.includes('settlement'),hasSettlement,
    lifecycle:activityLifecycle(db,id,userId,now),
    attendance:attendanceEntryCapabilities(db,event,userId,now),
  });
}
