import {createHash} from 'node:crypto';
import {markBotPolicyApplied,readBotPolicy,requireBotGroup,withGroupTransaction,type DB} from '@qgroup/database';
import {botDryRun,botReplyAllowed,type BotPolicyDefaults} from '@qgroup/domain';
import {assertDispatchAuthority,groupDispatchSource,groupedDispatchDatabase} from './dispatch-source';
import {readBotAuthorizationBlock} from './group-state';
import type {MaintenanceConfig,RuntimePolicy,RuntimeGroupPolicy,PanelTarget} from './maintenance-types';
import {originalMaintenanceGroup,readOriginalMaintenancePolicy,markOriginalMaintenancePolicy} from './maintenance-original';

/** Owned maintenance state after the reviewed single/group storage startup.
 * Group policies come from current app bindings, never the fallback group. */
export function createMaintenanceState(db:DB,config:MaintenanceConfig,defaults:BotPolicyDefaults={},now=()=>new Date()) {
 const grouped=groupedDispatchDatabase(db);
 let panels=new Map<string,{target:PanelTarget;source:ReturnType<typeof groupDispatchSource>}>();
 const guard=()=>{if(groupedDispatchDatabase(db)!==grouped)throw Error('Maintenance storage mode changed');};
 const stamp=()=>now().toISOString();
 const refresh=():RuntimePolicy=>db.transaction(()=>{
  guard();
  if(!grouped){
   const settings=readBotPolicy(db,defaults);markBotPolicyApplied(db,settings.revision,stamp());
   return {revision:settings.revision,dryRun:botDryRun(settings.config,config.dryRun),group:config.group};
  }
  const original=originalMaintenanceGroup(db,config);
  if(original){
   const settings=readOriginalMaintenancePolicy(db,original,defaults);
   markOriginalMaintenancePolicy(db,original,settings.revision,stamp());panels.clear();
   return {revision:settings.revision,dryRun:botDryRun(settings.config,config.dryRun),group:config.group};
  }
  const sources=db.prepare(`SELECT b.group_id,b.platform_group_id FROM group_bot_bindings b JOIN groups g ON g.id=b.group_id
   WHERE b.provider='qq' AND b.app_id=? AND b.status='active' AND g.status='active' ORDER BY b.group_id`).all(config.appId) as {group_id:string;platform_group_id:string}[];
  const nextPanels=new Map<string,{target:PanelTarget;source:ReturnType<typeof groupDispatchSource>}>();
  const groups:RuntimeGroupPolicy[]=sources.map(row=>{
   // Parse failures are confined to this source. SQL/storage failures remain
   // fatal rather than masquerading as a disabled group.
   let source:ReturnType<typeof groupDispatchSource>;
   try{source=groupDispatchSource(db,config,row.platform_group_id);}
   catch(error){
    if(error&&typeof error==='object'&&'code' in error&&String(error.code).startsWith('SQLITE_'))throw error;
    const context=requireBotGroup(db,config.appId,row.platform_group_id);
    withGroupTransaction(db,context,()=>{db.prepare('UPDATE group_bot_runtime SET applied_revision=NULL,checked_at=? WHERE group_id=?').run(stamp(),context.groupId);},true);
    return {groupId:row.group_id,revision:null,state:'invalid'};
   }
   return withGroupTransaction(db,source.context,()=>{
    const dryRun=botDryRun(source.config,config.dryRun);
    const state=!source.config.enabled?'disabled':dryRun?'dry_run':'live';
    db.prepare('UPDATE group_bot_runtime SET applied_revision=?,checked_at=? WHERE group_id=?').run(source.revision,stamp(),source.context.groupId);
    const entry:RuntimeGroupPolicy={groupId:source.context.groupId,revision:source.revision,state};
    if(state==='live'&&source.config.replies_enabled&&botReplyAllowed(source.config,row.platform_group_id)){
     const key=createHash('sha256').update(JSON.stringify([config.appId,source.authority])).digest('hex');
     const target=Object.freeze({key,group:row.platform_group_id});nextPanels.set(key,{target,source});entry.panel=target;
    }
    return entry;
   },true);
  });
  panels=nextPanels;
  const revision=createHash('sha256').update(JSON.stringify(groups)).digest('hex');
  return {revision,dryRun:!groups.some(group=>group.state==='live'),groups};
 }).immediate();
 const panelsGuard=(target?:PanelTarget)=>db.transaction(()=>{
  guard();
  if(!grouped||originalMaintenanceGroup(db,config)){
   const current=refresh();
   if(current.dryRun)throw Error('Panels suppressed by current policy');
   if(target&&(target.group!==current.group||target.key!==String(current.revision)))throw Error('Panels policy changed');
   return;
  }
  if(!target)throw Error('Panels authority required');
  const captured=panels.get(target.key);
  if(!captured||captured.target.group!==target.group)throw Error('Expired panels authority');
  const source=groupDispatchSource(db,config,captured.target.group);
  assertDispatchAuthority(db,source,captured.source.authority);
  if(!source.config.enabled||!source.config.replies_enabled||botDryRun(source.config,config.dryRun)||!botReplyAllowed(source.config,target.group))throw Error('Panels disabled');
  if(readBotAuthorizationBlock(config.logDirectory,target.group,''))throw Error('Panels authorization blocked');
 }).immediate();
 return {grouped,guard,refresh,panelsGuard};
}
