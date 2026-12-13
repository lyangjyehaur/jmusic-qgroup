import {randomUUID} from 'node:crypto';
import {assertGroupSchema,requireBotGroup,withGroupTransaction,adoptOriginalGroupOutbox,readVerifiedDeliveryContract,originalOutboxIdentitySQL,type DB,type GroupContext} from '@qgroup/database';
import {validPlatformId} from './protocol';
import {outboxStamp,type OutboxRow} from './outbox-store';
declare const groupClaimBrand:unique symbol;
export type GroupOutboxRow=Readonly<OutboxRow&{group_id:string;dedupe_key:string;recipient_user_id:string|null;[groupClaimBrand]:true}>;
export type GroupDeliveryContract={appId:string;platformGroupId:string;bindingRevision:number;payloadVersion:number};
const identityKeys=['id','group_id','dedupe_key','event_id','poll_id','kind','channel','target','payload_json','created_at','due_at','recipient_user_id'] as const;
const claims=new WeakMap<object,{db:DB;contract:GroupDeliveryContract}>();

function contract(db:DB,row:Pick<GroupOutboxRow,'group_id'|'id'>):GroupDeliveryContract {
 const value=db.prepare(`SELECT app_id AS appId,platform_group_id AS platformGroupId,binding_revision AS bindingRevision,payload_version AS payloadVersion
  FROM group_delivery_contracts WHERE group_id=? AND outbox_id=?`).get(row.group_id,row.id) as GroupDeliveryContract|undefined;
 if(!value||!validPlatformId(value.appId)||!validPlatformId(value.platformGroupId)||value.payloadVersion!==1)throw Error('Verified group delivery contract required');
 return value;
}
function metadata(db:DB,row:GroupOutboxRow,delivery:GroupDeliveryContract) {
 const verified=readVerifiedDeliveryContract(db,row);
 if(JSON.stringify(verified)!==JSON.stringify(delivery))throw Error('Group delivery contract changed');
}
function claimProof(db:DB,row:GroupOutboxRow) {
 assertGroupSchema(db);
 const proof=claims.get(row);
 if(!proof||proof.db!==db)throw Error('Sealed group outbox claim required');
 const current=contract(db,row);
 if(JSON.stringify(current)!==JSON.stringify(proof.contract))throw Error('Group delivery contract changed');
 const stored=db.prepare('SELECT * FROM bot_outbox WHERE group_id=? AND id=?').get(row.group_id,row.id) as GroupOutboxRow|undefined;
 if(!stored||identityKeys.some(key=>stored[key]!==row[key]))throw Error('Group delivery intent changed');
 metadata(db,row,current);return {stored,contract:current};
}

/** Pending verified work is claimable. Only reviewed immutable original work
 * retains its original pending/error and sending-timeout recovery semantics.
 * Other groups and unadopted legacy work never acquire authority from a timeout.
 * Persisted turns interleave groups even for batch=1 or an unchanged clock. */
export function claimGroupOutbox(db:DB,appId:string,now:Date,batch:number,originalTimeout?:number):GroupOutboxRow[] {
 if(!validPlatformId(appId)||!Number.isSafeInteger(batch)||batch<1||batch>10000||!Number.isFinite(now.getTime()))throw Error('Invalid group outbox claim limits');
 if(originalTimeout!==undefined&&(!Number.isFinite(originalTimeout)||originalTimeout<1))throw Error('Invalid original outbox claim timeout');
 const stale=originalTimeout===undefined?null:outboxStamp(new Date(now.getTime()-originalTimeout*1000));
 return db.transaction(()=>{
  assertGroupSchema(db);
  adoptOriginalGroupOutbox(db,appId,now);
  const rows=db.prepare(`WITH candidates AS (
   SELECT o.*,r.claim_sequence AS turn,
    ROW_NUMBER() OVER(PARTITION BY o.group_id ORDER BY CASE WHEN a.outbox_id IS NOT NULL THEN COALESCE(o.due_at,o.created_at)
     ELSE strftime('%Y-%m-%dT%H:%M:%f',COALESCE(o.due_at,o.created_at)) END,o.id) AS position
   FROM bot_outbox o JOIN group_delivery_contracts c ON c.group_id=o.group_id AND c.outbox_id=o.id
    LEFT JOIN group_original_delivery_adoptions a ON a.group_id=o.group_id AND a.outbox_id=o.id
    JOIN group_bot_bindings b ON b.group_id=c.group_id AND b.provider=c.provider AND b.app_id=c.app_id AND b.platform_group_id=c.platform_group_id AND b.revision=c.binding_revision AND b.status='active'
    JOIN groups g ON g.id=o.group_id AND g.status='active' JOIN group_bot_runtime r ON r.group_id=g.id
   WHERE c.app_id=? AND c.payload_version=1
    AND CASE WHEN a.outbox_id IS NOT NULL THEN (o.sent_at IS NULL AND o.simulated_at IS NULL
     AND ((o.status='pending' AND (o.due_at IS NULL OR o.due_at<=?) AND (o.retry_at IS NULL OR o.retry_at<=?))
      OR (o.status='sending' AND ? IS NOT NULL AND (o.claimed_at IS NULL OR o.claimed_at<=?)))
     AND EXISTS(SELECT 1 FROM group_original_outbox_sources s WHERE s.group_id=o.group_id AND s.outbox_id=o.id AND s.intent_json=${originalOutboxIdentitySQL('o')}))
     ELSE (o.status='pending' AND (o.due_at IS NULL OR unixepoch(o.due_at,'subsec')<=?) AND (o.retry_at IS NULL OR unixepoch(o.retry_at,'subsec')<=?)) END
  ) SELECT * FROM candidates ORDER BY position,turn,group_id LIMIT ?`).all(appId,outboxStamp(now),outboxStamp(now),stale,stale,now.getTime()/1000,now.getTime()/1000,batch) as (GroupOutboxRow&{turn:number;position:number})[];
  let sequence=(db.prepare('SELECT COALESCE(MAX(claim_sequence),0) AS n FROM group_bot_runtime').get() as {n:number}).n;
  if(!Number.isSafeInteger(sequence)||sequence>Number.MAX_SAFE_INTEGER-rows.length)throw Error('Group claim sequence exhausted');
  const touched=new Set<string>(),result:GroupOutboxRow[]=[];
  for(const candidate of rows){
   const {turn:_turn,position:_position,...values}=candidate;
   const row=Object.freeze({...values,claim_token:randomUUID().replaceAll('-','')}) as GroupOutboxRow;
   const delivery=contract(db,row);
   const context=requireBotGroup(db,appId,delivery.platformGroupId);
   if(context.groupId!==row.group_id||context.authorityRevision!==delivery.bindingRevision)throw Error('Group claim binding changed');
   withGroupTransaction(db,context,()=>{
    if(!touched.has(row.group_id)){db.prepare('UPDATE group_bot_runtime SET claim_sequence=? WHERE group_id=?').run(++sequence,row.group_id);touched.add(row.group_id);}
    try{metadata(db,row,delivery);}catch{
     // An invalid job in another group cannot poison a shared claim batch.
     db.prepare("UPDATE bot_outbox SET status='failed',last_error='群投遞契約與通知內容不符，禁止送出' WHERE group_id=? AND id=? AND status='pending'").run(row.group_id,row.id);
     return;
    }
    const changed=db.prepare("UPDATE bot_outbox SET status='sending',claimed_at=?,claim_token=? WHERE group_id=? AND id=? AND status=?")
     .run(outboxStamp(now),row.claim_token,row.group_id,row.id,row.status).changes;
    if(changed!==1)throw Error('Group outbox claim lost');
    claims.set(row,{db,contract:delivery});result.push(row);
   },true);
  }
  return result;
 }).immediate();
}
export function groupOutboxContext(db:DB,appId:string,row:GroupOutboxRow):GroupContext {
 const proof=claimProof(db,row);
 if(proof.contract.appId!==appId)throw Error('Foreign bot app cannot consume group work');
 const context=requireBotGroup(db,appId,proof.contract.platformGroupId);
 if(context.groupId!==row.group_id||context.authorityRevision!==proof.contract.bindingRevision)throw Error('Group delivery binding changed');
 return context;
}
export function ownsGroupOutbox(db:DB,row:GroupOutboxRow) {
 const {stored}=claimProof(db,row);return stored.status==='sending'&&stored.claim_token===row.claim_token;
}
export function renewGroupOutbox(db:DB,row:GroupOutboxRow,now:Date) {
 return db.transaction(()=>{
  claimProof(db,row);
  return db.prepare("UPDATE bot_outbox SET claimed_at=? WHERE group_id=? AND id=? AND status='sending' AND claim_token=?")
   .run(outboxStamp(now),row.group_id,row.id,row.claim_token).changes===1;
 }).immediate();
}
export function markGroupOutbox(db:DB,row:GroupOutboxRow,now:Date,status:string,error='',options:{retryAt?:string|null;sent?:boolean;simulated?:boolean;payload?:Record<string,unknown>;failure?:boolean}={}) {
 if(!['pending','sent','failed','skipped'].includes(status))throw Error('Invalid group outbox state');
 return db.transaction(()=>{
  claimProof(db,row);
  return db.prepare(`UPDATE bot_outbox SET status=?,last_error=?,sent_at=?,retry_at=?,simulated_at=?,delivered_payload_json=?,attempts=attempts+?
   WHERE group_id=? AND id=? AND status='sending' AND claim_token=?`)
   .run(status,Array.from(error).slice(0,300).join(''),options.sent?outboxStamp(now):null,options.retryAt??null,
    options.simulated?outboxStamp(now):null,options.payload?JSON.stringify(options.payload):null,Number(!!options.failure),row.group_id,row.id,row.claim_token).changes===1;
 }).immediate();
}
