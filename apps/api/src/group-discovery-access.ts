import type { DB, GroupContext } from '@qgroup/database';
import type { GroupAdmission } from './group-admission';
import { rosterAccess } from './roster-access';
import { groupMusicProfileVisibleSQL } from './group-music-profile-data';
import { originalGroupSource } from './group-original-source';

const snapshot = Symbol('discovery');
export type DiscoveryAccess = {
  admission?: GroupAdmission;
  excludeRemoved?: boolean;
  [snapshot]?: { db: DB; context: GroupContext; eligible: string };
};

// Derive a new object inside the current read transaction. Never attach results
// to the caller's options, which can outlive a request or be used in another group.
export function discoverySnapshot(db: DB, context: GroupContext, access?: DiscoveryAccess) {
  if (!access) return;
  // The original group's existing catalog and matching calculations include
  // historical profiles. Qualification still controls the requesting account.
  const original = originalGroupSource(db)?.groupId === context.groupId;
  if (original && !access.excludeRemoved) return;
  const cached = access[snapshot];
  if (cached?.db === db && cached.context === context) return access;
  const users = db.prepare('SELECT user_id FROM group_memberships WHERE group_id=?').all(context.groupId) as {user_id:string}[];
  const states = rosterAccess(db, users.map(row=>row.user_id), access.admission, context.groupId);
  const ids = users.filter(row=>original ? states.get(row.user_id)!=='removed' : !states.has(row.user_id)).map(row=>row.user_id);
  return { admission: access.admission, excludeRemoved: access.excludeRemoved, [snapshot]: { db, context, eligible: JSON.stringify(ids).replaceAll("'", "''") } };
}

/** Read projection only. Historical participation, selections and owner locks stay intact. */
export function discoveryUserSQL(db: DB, context: GroupContext, access: DiscoveryAccess, alias = 'p') {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) throw Error('Invalid discovery alias');
  if (originalGroupSource(db)?.groupId === context.groupId && !access.excludeRemoved) return '1';
  const json = discoverySnapshot(db, context, access)![snapshot]!.eligible;
  return `${alias}.user_id IN (SELECT value FROM json_each('${json}'))`;
}
export function discoveryProfileSQL(db: DB, context: GroupContext, access?: DiscoveryAccess, alias = 'p') {
  const visible = groupMusicProfileVisibleSQL(alias);
  // Unclaimed legacy profiles retain the original visibility contract.
  return access && (access.excludeRemoved || originalGroupSource(db)?.groupId !== context.groupId) ? `${visible} AND (${alias}.user_id IS NULL OR ${discoveryUserSQL(db,context,access,alias)})` : visible;
}
