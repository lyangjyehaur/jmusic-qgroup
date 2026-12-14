import {assertGroupSchema,GROUP_SCHEMA_VERSION,type DB} from '@qgroup/database';

/** Immutable namespace provenance selects only the original HTTP target. */
export function originalGroupSource(db:DB){
 const schema=db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}|undefined;
 if(schema?.version!==GROUP_SCHEMA_VERSION)return undefined;
 assertGroupSchema(db);
 return db.prepare(`SELECT b.source_id AS sourceId,b.group_id AS groupId,s.source_digest AS sourceDigest
  FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id
  WHERE b.namespace='rebuild_v2'`).get() as {sourceId:string;groupId:string;sourceDigest:string}|undefined;
}
