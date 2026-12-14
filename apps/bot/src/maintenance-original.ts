import {assertGroupSchema,markBotPolicyApplied,recordBotDeployment,type DB} from '@qgroup/database';
import {defaultBotPolicy,validateBotPolicy,type BotPolicyDefaults} from '@qgroup/domain';
import type {MaintenanceConfig} from './maintenance-types';

/** Only the retained original namespace, before any other group exists, can
 * use the original maintenance protocol. A disabled or replaced group cannot. */
export function originalMaintenanceGroup(db:DB,config?:Pick<MaintenanceConfig,'appId'|'group'>) {
 assertGroupSchema(db);
 if((db.prepare('SELECT count(*) AS count FROM groups').get() as {count:number}).count!==1)return undefined;
 const original=(db.prepare(`SELECT g.id FROM group_legacy_browser_sources b
  JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id
  JOIN groups g ON g.id=s.group_id
  WHERE b.namespace='rebuild_v2' AND g.status='active'`).get() as {id:string}|undefined)?.id;
 if(!original||!config)return original;
 const binding=db.prepare("SELECT app_id,platform_group_id,status FROM group_bot_bindings WHERE group_id=? AND provider='qq'").get(original) as
  {app_id:string;platform_group_id:string;status:string}|undefined;
 if(!binding)return original;
 if(binding.status!=='active'||binding.app_id!==config.appId)return undefined;
 const source=db.prepare('SELECT deployment_group FROM group_original_bot_sources WHERE group_id=?').get(original) as {deployment_group:string}|undefined;
 return binding.platform_group_id===config.group||source?.deployment_group===config.group?original:undefined;
}

export function readOriginalMaintenancePolicy(db:DB,groupId:string,defaults:BotPolicyDefaults={}) {
 if(originalMaintenanceGroup(db)!==groupId)throw Error('Original maintenance scope changed');
 const row=db.prepare('SELECT revision,config_json,updated_at FROM bot_settings WHERE group_id=? AND id=1').get(groupId) as
  {revision:number;config_json:string;updated_at:string}|undefined;
 if(!row)throw Error('Bot policy row missing');
 const raw:unknown=JSON.parse(row.config_json);
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Bot policy document invalid');
 return {revision:row.revision,config:validateBotPolicy({...defaultBotPolicy(defaults),...raw}),updated_at:row.updated_at};
}

/** Preserve the original missing-row behavior. No runtime is synthesized and
 * no fallback is used once another group exists. Caller owns the transaction. */
export function recordOriginalMaintenanceDeployment(db:DB,groupId:string,destination:string) {
 if(!db.inTransaction||originalMaintenanceGroup(db)!==groupId)throw Error('Original maintenance transaction required');
 recordBotDeployment(db,destination);
 const runtime=db.prepare('SELECT deployment_group FROM bot_runtime WHERE id=1').get() as {deployment_group:string}|undefined;
 if(runtime)db.prepare('UPDATE group_bot_runtime SET deployment_group=? WHERE group_id=?').run(runtime.deployment_group,groupId);
 if(/^[A-Za-z0-9_-]{1,128}$/.test(destination))
  db.prepare(`INSERT OR IGNORE INTO group_bot_observations(group_id,platform_group_id)
   VALUES(?,?)`).run(groupId,destination);
}

export function markOriginalMaintenancePolicy(db:DB,groupId:string,revision:number,stamp:string) {
 if(!db.inTransaction||originalMaintenanceGroup(db)!==groupId)throw Error('Original maintenance transaction required');
 markBotPolicyApplied(db,revision,stamp);
 db.prepare('UPDATE group_bot_runtime SET applied_revision=?,checked_at=? WHERE group_id=?').run(revision,stamp,groupId);
}
