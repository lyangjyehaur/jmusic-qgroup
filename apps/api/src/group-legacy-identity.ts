import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
/** Frozen source identity selects original wire identifiers, never authority. */
export function isOriginalSiteGroup(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>!!db.prepare("SELECT 1 FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2' AND b.group_id=?").get(context.groupId));
}
