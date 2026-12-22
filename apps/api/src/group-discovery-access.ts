import type { DB, GroupContext } from '@qgroup/database';
import type { GroupAdmission } from './group-admission';
import { rosterAccess } from './roster-access';
import { groupMusicProfileVisibleSQL } from './group-music-profile-data';

export type DiscoveryAccess = { admission?: GroupAdmission };
/** Read projection only. Historical participation, selections and owner locks stay intact. */
export function discoveryUserSQL(db: DB, context: GroupContext, access: DiscoveryAccess, alias = 'p') {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) throw Error('Invalid discovery alias');
  const users = db.prepare('SELECT user_id FROM group_memberships WHERE group_id=?').all(context.groupId) as {user_id:string}[];
  const states = rosterAccess(db, users.map(row=>row.user_id), access.admission, context.groupId);
  const eligible = users.filter(row=>!states.has(row.user_id)).map(row=>row.user_id);
  const json = JSON.stringify(eligible).replaceAll("'", "''");
  return `${alias}.user_id IN (SELECT value FROM json_each('${json}'))`;
}
export function discoveryProfileSQL(db: DB, context: GroupContext, access?: DiscoveryAccess, alias = 'p') {
  const visible = groupMusicProfileVisibleSQL(alias);
  // Unclaimed legacy profiles retain the original visibility contract.
  return access ? `${visible} AND (${alias}.user_id IS NULL OR ${discoveryUserSQL(db,context,access,alias)})` : visible;
}
