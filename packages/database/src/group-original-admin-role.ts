import type {DB} from './index';

/** Only the immutable rebuild_v2 namespace retains the legacy role version.
 * Call in the same authorized transaction as its membership change. Other
 * groups never write this global compatibility projection or its history. */
export function synchronizeOriginalAdministratorRole(db:DB,groupId:string,userId:string,isAdmin:boolean,actorRef:string,stamp:string){
 if(!db.inTransaction)throw Error('Original role projection requires the membership transaction');
 if(!db.prepare(`SELECT 1 FROM group_legacy_browser_sources b JOIN group_migration_sources s
  ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2' AND b.group_id=?`).get(groupId))return;
 const before=db.prepare('SELECT is_admin,revision FROM user_admin_roles WHERE user_id=?').get(userId) as {is_admin:number;revision:number}|undefined;
 if(!!before?.is_admin===isAdmin)return;
 const revision=(before?.revision??0)+1;
 db.prepare(`INSERT INTO user_admin_roles VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
  is_admin=excluded.is_admin,revision=excluded.revision,updated_at=excluded.updated_at`).run(userId,Number(isAdmin),revision,stamp);
 db.prepare('INSERT INTO admin_role_history(group_id,user_id,actor_ref,before_value,after_value,revision,created_at) VALUES(?,?,?,?,?,?,?)')
  .run(groupId,userId,actorRef,Number(!!before?.is_admin),Number(isAdmin),revision,stamp);
}
