import {groupBotMusicRankingDigest} from './music-ranking';
import {DomainError} from '@qgroup/domain';
import {createHash} from 'node:crypto';
import {assertDatabaseUsable,assertGroupSchema,GROUP_SCHEMA_VERSION,requireBotGroup,readGroupBotPolicy,readOriginalGroupBotPolicy,readGroupBotBinding,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {requireGroupActivityAccess} from '../../api/src/group-activities-repository';
import type {DispatchConfig,GroupDispatchAuthority} from './dispatch-types';

/** Inspect the owned database, never a configuration flag or deployment group.
 * This admits scoped dispatch only. The complete runtime startup guard remains. */
export function groupedDispatchDatabase(db:DB) {
 const version=(db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}|undefined)?.version;
 const grouped=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get();
 if(grouped||version===GROUP_SCHEMA_VERSION){assertGroupSchema(db);return true;}
 assertDatabaseUsable(db);return false;
}
export function groupDispatchSource(db:DB,config:Pick<DispatchConfig,'appId'>,platformGroup:string,original=false) {
 const context=requireBotGroup(db,config.appId,platformGroup);
 return withGroupTransaction(db,context,()=>{
  const state=original?{...readOriginalGroupBotPolicy(db,context),binding:readGroupBotBinding(db,context)}:readGroupBotPolicy(db,context);
  if(state.binding?.appId!==config.appId||state.binding.platformGroupId!==platformGroup)throw Error('Dispatch binding changed');
  const authority:GroupDispatchAuthority=Object.freeze({groupId:context.groupId,groupRevision:context.groupRevision,
   bindingRevision:context.authorityRevision,policyRevision:context.policyRevision,botPolicyRevision:state.revision,
   policyDigest:createHash('sha256').update(JSON.stringify(state.config)).digest('hex'),resources:Object.freeze([])});
  return {...state,context,authority};
 });
}
export function captureDispatchResources(db:DB,context:GroupContext,authority:GroupDispatchAuthority,ids:ReadonlySet<string>,ranking=false):GroupDispatchAuthority {
 let catalogDigest:string|undefined;if(ranking)try{catalogDigest=groupBotMusicRankingDigest(db,context);}catch(error){if(!(error instanceof DomainError)||error.code!=='GROUP_NOT_FOUND')throw error;}
 return withGroupTransaction(db,context,()=>Object.freeze({...authority,...catalogDigest?{catalogDigest}:{},resources:Object.freeze([...ids].map(id=>{
  requireGroupActivityAccess(db,context,id);
  const row=db.prepare('SELECT revision FROM group_activity_authority WHERE group_id=? AND event_id=?').get(context.groupId,id) as {revision:number}|undefined;
  if(!row)throw Error('Dispatch resource authority missing');
  return Object.freeze({id,revision:row.revision});
 }))}));
}
/** Rebinding, disable/re-enable, policy ABA and resource revocation cannot turn
 * an already prepared reply into a request under a new authority. */
export function assertDispatchAuthority(db:DB,source:ReturnType<typeof groupDispatchSource>,expected:GroupDispatchAuthority) {
 const keys=['groupId','groupRevision','bindingRevision','policyRevision','botPolicyRevision','policyDigest'] as const;
 if(!expected||keys.some(key=>expected[key]!==source.authority[key])||!Array.isArray(expected.resources)||expected.resources.length>9)throw Error('Dispatch authority changed');
 withGroupTransaction(db,source.context,()=>{
  if(expected.catalogDigest!==undefined&&(!/^[a-f0-9]{64}$/.test(expected.catalogDigest)||groupBotMusicRankingDigest(db,source.context)!==expected.catalogDigest))throw Error('Dispatch catalog authority changed');
  const seen=new Set<string>();
  for(const resource of expected.resources){
   if(!resource||typeof resource.id!=='string'||seen.has(resource.id)||!Number.isSafeInteger(resource.revision)||resource.revision<1)throw Error('Invalid dispatch resources');
   seen.add(resource.id);requireGroupActivityAccess(db,source.context,resource.id);
   const row=db.prepare('SELECT revision FROM group_activity_authority WHERE group_id=? AND event_id=?').get(source.context.groupId,resource.id) as {revision:number}|undefined;
   if(row?.revision!==resource.revision)throw Error('Dispatch resource authority changed');
  }
 });
}
