import {createHash} from 'node:crypto';
import {z} from 'zod';
import {defaultBotPolicy,validateBotPolicy,botBroadcastTarget,type BotPolicyDefaults} from '@qgroup/domain';
import type {DB} from './index';
import {assertGroupSchema,requireBotGroup,withGroupTransaction,type GroupContext} from './groups';
import {withPlatformTransaction,type PlatformContext} from './group-management';
import {originalOutboxIdentitySQL} from './group-original-outbox-schema';
import {markBotPolicyApplied,recordBotDeployment} from './bot-policy';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const platformId=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const handoverInput=z.object({sourceId:z.string().min(1).max(128),sourceDigest:z.string().regex(/^[a-f0-9]{64}$/),
 groupId:z.string().regex(/^g_[a-f0-9]{32}$/),appId:platformId,platformGroupId:platformId,bindingRevision:z.number().int().positive(),
 sourcePolicyDigest:z.string().regex(/^[a-f0-9]{64}$/),sourceDeploymentGroup:z.string().max(128)}).strict();
type Handover={group_id:string;source_id:string;source_digest:string;app_id:string;platform_group_id:string;binding_revision:number};
export type VerifiedDeliveryContract={appId:string;platformGroupId:string;bindingRevision:number;payloadVersion:number};
export type DeliveryContractRow={group_id:string;id:number|string;payload_json:string;channel:string;target:string};

function originalSource(db:DB){
 assertGroupSchema(db);
 return db.prepare(`SELECT s.* FROM group_original_bot_sources s JOIN group_legacy_browser_sources b
  ON b.group_id=s.group_id AND b.source_id=s.source_id JOIN group_migration_sources m
  ON m.group_id=s.group_id AND m.source_id=s.source_id AND m.source_digest=s.source_digest
  WHERE b.namespace='rebuild_v2'`).get() as (Handover&{config_json:string;deployment_group:string})|undefined;
}
function handover(db:DB,groupId:string){
 const source=originalSource(db),proof=db.prepare('SELECT * FROM group_original_bot_handovers WHERE group_id=?').get(groupId) as Handover|undefined;
 if(!source||source.group_id!==groupId||!proof||proof.source_id!==source.source_id||proof.source_digest!==source.source_digest)throw Error('Verified original bot handover required');
 return proof;
}

/** Explicit offline confirmation after the operator has established this exact
 * app/QQ binding. Deployment configuration alone never creates a binding.
 * Pins must identify the original source, policy and deployment, not the latest
 * fallback. This changes only auxiliary proof records, never original jobs. */
export function confirmOriginalBotHandover(db:DB,context:PlatformContext,raw:z.input<typeof handoverInput>,now=new Date()){
 const input=handoverInput.parse(raw);
 return withPlatformTransaction(db,context,()=>{
  if(context.role!=='group_operations')throw Error('Platform group operations required');
  const source=originalSource(db);
  if(!source||source.group_id!==input.groupId||source.source_id!==input.sourceId||source.source_digest!==input.sourceDigest
   ||hash(source.config_json)!==input.sourcePolicyDigest||source.deployment_group!==input.sourceDeploymentGroup)throw Error('Original bot source differs from reviewed handover');
  const binding=db.prepare("SELECT * FROM group_bot_bindings WHERE group_id=? AND provider='qq' AND status='active'").get(input.groupId) as {app_id:string;platform_group_id:string;revision:number}|undefined;
  if(!binding||binding.app_id!==input.appId||binding.platform_group_id!==input.platformGroupId||binding.revision!==input.bindingRevision)throw Error('Reviewed original bot binding required');
  const config=validateBotPolicy({...defaultBotPolicy(),...JSON.parse(source.config_json)});
  // Native delivery selects the first broadcast entry. Other configured reply
  // destinations do not change that destination or grant delivery authority.
  // With broadcasting disabled, retain the recorded original deployment scope.
  const destination=botBroadcastTarget(config,source.deployment_group)||source.deployment_group;
  if(!destination||destination!==input.platformGroupId)throw Error('Original destination differs from reviewed binding');
  const current=db.prepare('SELECT config_json FROM bot_settings WHERE group_id=? AND id=1').get(input.groupId) as {config_json:string};
  const runtime=db.prepare('SELECT deployment_group FROM group_bot_runtime WHERE group_id=?').get(input.groupId) as {deployment_group:string};
  if(current.config_json!==source.config_json||runtime.deployment_group!==source.deployment_group)throw Error('Original policy or deployment changed before handover');
  const existing=db.prepare('SELECT * FROM group_original_bot_handovers WHERE group_id=?').get(input.groupId) as Handover|undefined;
  if(existing){
   if(existing.source_id!==input.sourceId||existing.source_digest!==input.sourceDigest||existing.app_id!==input.appId||existing.platform_group_id!==input.platformGroupId||existing.binding_revision!==input.bindingRevision)throw Error('Original handover is immutable');
   return;
  }
  db.prepare(`INSERT INTO group_original_bot_handovers(group_id,source_id,source_digest,app_id,platform_group_id,binding_revision,actor_ref,created_at)
   VALUES(?,?,?,?,?,?,?,?)`).run(input.groupId,input.sourceId,input.sourceDigest,input.appId,input.platformGroupId,input.bindingRevision,'account:'+context.userId,now.toISOString());
 },true);
}

/** Adopt original pending/sending intents after the exact reviewed handover.
 * Original status and error text are preserved. Adoption alone does not claim
 * a sending row; the consumer must apply the original timeout, and native
 * startup still rejects prior sending work under the shared ownership lock.
 * New original API inserts acquire origin in their own writer transaction. */
export function adoptOriginalGroupOutbox(db:DB,appId:string,now=new Date()){
 platformId.parse(appId);
 return db.transaction(()=>{
  const source=originalSource(db);if(!source)return 0;
  const proof=db.prepare('SELECT * FROM group_original_bot_handovers WHERE group_id=?').get(source.group_id) as Handover|undefined;
  if(!proof||proof.app_id!==appId)return 0;
  handover(db,source.group_id);
  const binding=db.prepare(`SELECT 1 FROM group_bot_bindings b JOIN groups g ON g.id=b.group_id
   WHERE b.group_id=? AND b.provider='qq' AND b.app_id=? AND b.platform_group_id=? AND b.revision=? AND b.status='active' AND g.status='active'`)
   .get(proof.group_id,proof.app_id,proof.platform_group_id,proof.binding_revision);
  if(!binding)return 0;
  const rows=db.prepare(`SELECT o.id FROM bot_outbox o JOIN group_original_outbox_sources s ON s.group_id=o.group_id AND s.outbox_id=o.id
   WHERE o.group_id=? AND s.source_id=? AND s.intent_json=${originalOutboxIdentitySQL('o')} AND o.status IN ('pending','sending')
   AND o.sent_at IS NULL AND o.simulated_at IS NULL AND NOT EXISTS(SELECT 1 FROM group_delivery_contracts c WHERE c.group_id=o.group_id AND c.outbox_id=o.id)
   ORDER BY o.id`).all(proof.group_id,proof.source_id) as {id:number}[];
  for(const row of rows){
   db.prepare('INSERT INTO group_delivery_contracts VALUES(?,?,?,?,?,?,?,?)').run(proof.group_id,row.id,'qq',proof.app_id,proof.platform_group_id,proof.binding_revision,1,now.toISOString());
   db.prepare('INSERT INTO group_original_delivery_adoptions VALUES(?,?,?)').run(proof.group_id,row.id,now.toISOString());
  }
  return rows.length;
 }).immediate();
}

export function originalDeliveryAdopted(db:DB,row:DeliveryContractRow){
 if(!db.prepare('SELECT 1 FROM group_original_delivery_adoptions WHERE group_id=? AND outbox_id=?').get(row.group_id,row.id))return false;
 const proof=handover(db,row.group_id);
 const source=db.prepare(`SELECT s.source_id,s.intent_json,o.payload_json,o.channel,o.target,${originalOutboxIdentitySQL('o')} AS current_intent
  FROM group_original_outbox_sources s JOIN bot_outbox o ON o.group_id=s.group_id AND o.id=s.outbox_id
  WHERE s.group_id=? AND s.outbox_id=?`).get(row.group_id,row.id) as {source_id:string;intent_json:string;current_intent:string;payload_json:string;channel:string;target:string}|undefined;
 const contract=db.prepare('SELECT app_id,platform_group_id,binding_revision FROM group_delivery_contracts WHERE group_id=? AND outbox_id=?').get(row.group_id,row.id) as Handover|undefined;
 if(!source||source.source_id!==proof.source_id||source.intent_json!==source.current_intent||source.payload_json!==row.payload_json||source.channel!==row.channel||source.target!==row.target||!contract
  ||contract.app_id!==proof.app_id||contract.platform_group_id!==proof.platform_group_id||contract.binding_revision!==proof.binding_revision)throw Error('Original delivery intent or handover changed');
 return true;
}
export function readVerifiedDeliveryContract(db:DB,row:DeliveryContractRow):VerifiedDeliveryContract {
 assertGroupSchema(db);
 const value=db.prepare(`SELECT app_id AS appId,platform_group_id AS platformGroupId,binding_revision AS bindingRevision,payload_version AS payloadVersion
  FROM group_delivery_contracts WHERE group_id=? AND outbox_id=?`).get(row.group_id,row.id) as VerifiedDeliveryContract|undefined;
 if(!value||!platformId.safeParse(value.appId).success||!platformId.safeParse(value.platformGroupId).success||value.payloadVersion!==1)throw Error('Verified group delivery contract required');
 if(originalDeliveryAdopted(db,row))return value;
 const payload:unknown=JSON.parse(row.payload_json),metadata=payload&&typeof payload==='object'&&!Array.isArray(payload)?(payload as Record<string,unknown>)._group_delivery:null;
 if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw Error('Group delivery metadata mismatch');
 const m=metadata as Record<string,unknown>;
 if(Object.keys(m).length!==4||m.groupId!==row.group_id||m.appId!==value.appId||m.bindingRevision!==value.bindingRevision||m.payloadVersion!==1
  ||row.channel==='group'&&row.target!==value.platformGroupId||row.channel==='private'&&row.target!=='')throw Error('Group delivery metadata mismatch');
 return value;
}
export function readOriginalGroupBotPolicy(db:DB,context:GroupContext,defaults:BotPolicyDefaults={}){
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='bot')throw Error('Original bot authority required');
  const proof=handover(db,context.groupId);
  const binding=db.prepare("SELECT app_id,platform_group_id,revision FROM group_bot_bindings WHERE group_id=? AND provider='qq' AND status='active'")
   .get(context.groupId) as {app_id:string;platform_group_id:string;revision:number}|undefined;
  if(!binding||binding.app_id!==proof.app_id||binding.platform_group_id!==proof.platform_group_id
   ||binding.revision!==proof.binding_revision||context.authorityRevision!==proof.binding_revision)throw Error('Reviewed original bot binding required');
  const row=db.prepare('SELECT revision,config_json,updated_at FROM bot_settings WHERE group_id=? AND id=1').get(context.groupId) as {revision:number;config_json:string;updated_at:string};
  const raw:unknown=JSON.parse(row.config_json);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Bot policy document invalid');
  const config=validateBotPolicy({...defaultBotPolicy(defaults),...raw});
  // A sole retained namespace keeps the native policy-edit semantics. Once
  // another application group exists, its QQ destination cannot consume the
  // original group's intents under an older handover binding.
  if((db.prepare('SELECT count(*) n FROM groups').get() as {n:number}).n>1){
   const source=originalSource(db)!;
   const destination=botBroadcastTarget(config,source.deployment_group);
   if(destination&&destination!==proof.platform_group_id)throw Error('Original delivery destination changed after handover');
  }
  return {revision:row.revision,config,updated_at:row.updated_at};
 });
}
/** Original poll preflight also runs when there is no claimable work. Only the
 * immutable original namespace and its still-current reviewed QQ handover may
 * update the original runtime; a worker's fallback never supplies authority. */
export function recordOriginalBotPoll(db:DB,appId:string,now=new Date(),defaults:BotPolicyDefaults={}){
 platformId.parse(appId);
 if(!Number.isFinite(now.getTime()))throw Error('Invalid original bot poll time');
 return db.transaction(()=>{
  const source=originalSource(db);if(!source)return false;
  const proof=db.prepare('SELECT * FROM group_original_bot_handovers WHERE group_id=? AND app_id=?').get(source.group_id,appId) as Handover|undefined;
  if(!proof)return false;
  handover(db,source.group_id);
  if(!db.prepare(`SELECT 1 FROM group_bot_bindings b JOIN groups g ON g.id=b.group_id
   WHERE b.group_id=? AND b.provider='qq' AND b.app_id=? AND b.platform_group_id=? AND b.revision=? AND b.status='active' AND g.status='active'`)
   .get(proof.group_id,proof.app_id,proof.platform_group_id,proof.binding_revision))return false;
  const context=requireBotGroup(db,proof.app_id,proof.platform_group_id);
  if(context.groupId!==proof.group_id||context.authorityRevision!==proof.binding_revision)throw Error('Original bot handover binding changed');
  return withGroupTransaction(db,context,()=>{
   const settings=readOriginalGroupBotPolicy(db,context,defaults);
   const stamp=now.toISOString().slice(0,19)+'+00:00';
   recordBotDeployment(db,source.deployment_group);
   db.prepare('UPDATE group_bot_runtime SET applied_revision=?,checked_at=? WHERE group_id=?').run(settings.revision,stamp,context.groupId);
   markBotPolicyApplied(db,settings.revision,stamp);
   return true;
  },true);
 }).immediate();
}
export function originalDeliveryFallback(db:DB,row:DeliveryContractRow){
 if(!originalDeliveryAdopted(db,row))return '';
 return handover(db,row.group_id).platform_group_id;
}
