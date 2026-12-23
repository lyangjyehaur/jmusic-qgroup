import type { DB } from '@qgroup/database';
import type { ActivityRoster } from '@qgroup/contracts';
import type { z } from 'zod';
import type { GroupAdmission } from './group-admission';
import { originalGroupSource } from './group-original-source';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';

type AccessState = NonNullable<z.infer<typeof ActivityRoster>['participants'][number]['accessState']>;

/** Qualification describes current board access, never participation or payment responsibility.
 * Guests have no account to qualify. The original observer cannot qualify other groups. */
export function rosterAccess(db: DB, userIds: (string | null)[], admission?: GroupAdmission, groupId?: string) {
  const ids = [...new Set(userIds.filter((id): id is string => id !== null))];
  const observer = admission?.enabled && (!groupId || originalGroupSource(db)?.groupId === groupId)
    ? admission.checkMany(ids) : undefined;
  const states = new Map<string, AccessState>();
  for (const id of ids) {
    if (db.prepare('SELECT 1 FROM panel_blacklist WHERE user_id=? AND blocked=1').get(id) ||
      db.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(id)) {
      states.set(id, 'restricted'); continue;
    }
    if (groupId) {
      const member = db.prepare('SELECT status FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId, id) as {status:string}|undefined;
      if (member?.status !== 'active') {
        states.set(id, member?.status === 'left' ? 'removed' : 'restricted'); continue;
      }
    }
    if (!observer) continue;
    if (!observer.available) { states.set(id, 'unavailable'); continue; }
    const state = observer.accounts.get(id)?.state;
    if (state === 'removed') states.set(id, 'removed');
    else if (state !== 'allowed') states.set(id, 'pending');
  }
  return states;
}

// Public and activity-only readers can see that confirmation is needed,
// without learning which membership or account check failed.
export function rosterAccessFields(state: AccessState | undefined, member: boolean) {
  if (!state) return {};
  return member ? { accessState: state } : { participationNeedsReview: true as const };
}

export function requireRosterMusicAccess(state: AccessState | undefined) {
  if (!state) return;
  throw withApiError(new DomainError('NOT_FOUND', '找不到成分或沒有存取權限', 404));
}
