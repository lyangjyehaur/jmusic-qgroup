import { activitySections } from './activity-card-summary';
import { safeAvatar } from './qq-provider';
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
export function memberActivityDetails(db: DB, id: string, userId: string, now: Date, qqClientId?: string) {
  requireActivityAccess(db,id,userId);
  const event=eventRow(db,id)!,roles=activityDelegationSummary(db,event,userId);
  const version=settlementVersion(db,id),hasSettlement=!!db.prepare('SELECT 1 FROM settlement_history WHERE event_id=? AND version=?').get(id,version);
  const capabilities=ActivityCapabilities.parse({
    ownerName:roles.ownerName,settlerName:roles.roles.find(role=>role.permissions.includes('settlement'))?.name??null,collaborators:roles.roles.map(role=>role.name),
    isOwner:roles.isOwner,myScopes:roles.myScopes,
    canEditArrangements:event.lifecycle!=='draft'&&activityArrangements(db,id,userId).canEdit,
    canManageSettlement:roles.myScopes.includes('settlement'),hasSettlement,
    lifecycle:activityLifecycle(db,id,userId,now),
    attendance:attendanceEntryCapabilities(db,event,userId,now),
  });
  // Resolve the actual owner even after a transfer or withdrawal. The old
  // capabilities schema is strict, so keep the optional field beside it.
  const profile=qqClientId ? db.prepare(`
    SELECT ep.avatar_url
    FROM external_identities ei JOIN external_profiles ep
      ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id
    WHERE ei.user_id=? AND ei.provider='qq' AND ei.client_id=?
  `).get(event.owner_id,qqClientId) as {avatar_url:string|null}|undefined : undefined;
  return {capabilities,sections:activitySections(db,id,version),ownerAvatarUrl:safeAvatar(profile?.avatar_url??'')};
}
