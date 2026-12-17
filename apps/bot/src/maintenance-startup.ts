import {openRuntimeStorage,RuntimeStorageSchemaError,assertDatabaseUsable,assertGroupSchema,recordBotDeployment,recordGroupBotDeployment,requireBotGroup} from '@qgroup/database';
import type {MaintenanceConfig,StartupRefusalReason} from './maintenance-types';
import {originalMaintenanceGroup,recordOriginalMaintenanceDeployment} from './maintenance-original';

export class MaintenanceStartupRefusal extends Error {
 constructor(readonly reason:StartupRefusalReason){super('Native bot startup refused');}
}
/** Startup never migrates storage, claims work, or replays an uncertain send. */
export function openMaintenanceStorage(config:MaintenanceConfig) {
 let storage:ReturnType<typeof openRuntimeStorage>;
 try{storage=openRuntimeStorage(config.database);}
 catch(error){if(error instanceof RuntimeStorageSchemaError)throw new MaintenanceStartupRefusal('unsupported_schema');throw error;}
 const {db,kind}=storage;
 try{
  db.transaction(()=>{
   if(kind==='group')assertGroupSchema(db);else assertDatabaseUsable(db);
   if(db.prepare("SELECT 1 FROM bot_outbox WHERE status='sending' LIMIT 1").get())throw new MaintenanceStartupRefusal('unreviewed_sending');
   if(kind==='single'){recordBotDeployment(db,config.group);return;}
   const original=originalMaintenanceGroup(db,config);
   if(original){recordOriginalMaintenanceDeployment(db,original,config.group);return;}
   const sources=db.prepare(`SELECT b.platform_group_id FROM group_bot_bindings b JOIN groups g ON g.id=b.group_id
    WHERE b.provider='qq' AND b.app_id=? AND b.status='active' AND g.status='active' ORDER BY b.group_id`).all(config.appId) as {platform_group_id:string}[];
   for(const row of sources)recordGroupBotDeployment(db,requireBotGroup(db,config.appId,row.platform_group_id));
  }).immediate();
  return storage;
 }catch(error){db.close();throw error;}
}
