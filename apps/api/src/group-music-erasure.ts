import {timingSafeEqual} from 'node:crypto';
import {assertGroupSchema,requireGroupErasure,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {GroupMusicErasureResult,ErasureResult} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {groupErasureJournal,groupErasureMarker,accountErasureMarker,AccountErasureIntent,GroupMusicErasureIntent,sealGroupErasureIntent,verifyGroupErasureSignature,readVerifiedGroupBackupErasureJournal,type GroupCurrentIntent,type GroupMusicIntent,type AccountIntent,type GroupErasureJournal,type GroupStoredIntent} from './group-erasure-journal';
import {assertVerifiedGroupBackupImage} from './paired-backups';
import {closeGroupAccount} from './group-account-erasure';
import {prunePrivateImages} from './privacy-assets';
import {erasureRequestId} from './erasure-journal';
import {hash} from './security';
import {withApiError} from './error-display';
import {invalidateGroupMusicOwnership,removeGroupMusicIdentity} from './group-music-ownership';
import {retainGroupMusicEntryLocks} from './group-music-entry-documents';
import {OriginalAdminMusicErasureIntent,assertOriginalAdminErasureSource,type OriginalAdminMusicIntent} from './group-original-admin-erasure-intent';
import {applyOriginalAdminMusicErasure} from './group-original-admin-erasure-apply';
import {originalErasureReceiptDigest} from '../../../packages/database/src/group-original-erasure-receipt-source';
import {AdminMusicErasureResult} from '@qgroup/contracts';
import {OriginalPersonalErasureIntent,assertOriginalPersonalErasureSource,type OriginalPersonalIntent} from './group-original-personal-erasure-intent';
import {applyOriginalPersonalErasure,verifyOriginalPersonalErasureApplied} from './group-original-personal-erasure-apply';

const unavailable=()=>withApiError(new DomainError('RECEIPT_NOT_FOUND','尚未找到此操作的結果；請回原帳號確認後重試',404));
const blocked=()=>withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED','資料刪除仍待恢復，暫停操作；請稍後重試',503));
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
export const groupErasureLineage=(db:DB)=>(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
function sourceDocuments(db:DB,c:GroupContext,status:string,kinds:readonly string[],predicate:string,values:string[]){
 const placeholders=kinds.map(()=>'?').join(',');
 db.prepare(`UPDATE migration_map SET status=? WHERE source='music' AND EXISTS(SELECT 1 FROM group_music_document_sources x JOIN music_documents d ON d.group_id=x.group_id AND d.kind=x.kind AND d.position=x.position WHERE x.group_id=? AND x.kind IN (${placeholders}) AND ${predicate} AND x.kind=migration_map.entity_type AND CAST(x.position AS TEXT)=migration_map.source_id AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)`).run(status,c.groupId,...kinds,...values);
}
function eraseProfile(db:DB,c:GroupContext,profile:{id:string;userId:string|null},stamp:string){
 const current=db.prepare('SELECT user_id FROM music_profiles WHERE group_id=? AND id=?').get(c.groupId,profile.id) as {user_id:string|null}|undefined;
 retainGroupMusicEntryLocks(db,c);
 const keys=(db.prepare('SELECT legacy_key FROM music_legacy_profiles WHERE group_id=? AND profile_id=? UNION SELECT legacy_key FROM group_music_profile_sources WHERE group_id=? AND profile_id=?').all(c.groupId,profile.id,c.groupId,profile.id) as {legacy_key:string}[]).map(row=>row.legacy_key);
 for(const key of keys){const tables=db.prepare("SELECT DISTINCT table_name FROM music_legacy_identity WHERE group_id=? AND json_extract(payload_json,'$.qq')=?").all(c.groupId,key) as {table_name:string}[];removeGroupMusicIdentity(db,c,tables.map(row=>row.table_name),key,'erased',profile.id);}
 if(current)invalidateGroupMusicOwnership(db,c,profile.id,[profile.userId,current.user_id]);
 else for(const userId of new Set([profile.userId].filter((v):v is string=>!!v))){if(db.prepare('SELECT 1 FROM users WHERE id=?').get(userId))db.prepare('INSERT INTO music_account_epochs(group_id,user_id,epoch) VALUES(?,?,1) ON CONFLICT(group_id,user_id) DO UPDATE SET epoch=epoch+1').run(c.groupId,userId);}
 const creators=[profile.id,...keys];
 for(const creator of creators){
  db.prepare("UPDATE migration_map SET status='erasure_redacted' WHERE source='music' AND entity_type='entry' AND target_id IN(SELECT entry_id FROM music_entry_details WHERE group_id=? AND created_by=?)").run(c.groupId,creator);
  db.prepare("UPDATE music_entry_details SET created_by='' WHERE group_id=? AND created_by=?").run(c.groupId,creator);
  db.prepare("UPDATE music_documents SET payload_json=json_set(payload_json,'$.entry.createdBy','') WHERE group_id=? AND kind='entry_source' AND json_extract(payload_json,'$.entry.createdBy')=?").run(c.groupId,creator);
 }
 db.prepare("UPDATE migration_map SET status='erased' WHERE source='music' AND entity_type='profile' AND EXISTS(SELECT 1 FROM group_music_profile_sources x WHERE x.group_id=? AND x.profile_id=? AND x.legacy_key=migration_map.source_id AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)").run(c.groupId,profile.id);
 sourceDocuments(db,c,'erased',['shouts','shoutHistory'],"json_extract(d.payload_json,'$.profileId')=?",[profile.id]);
 db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('profile_source','profile_retirement','shouts','shoutHistory') AND json_extract(payload_json,'$.profileId')=?").run(c.groupId,profile.id);
 for(const key of keys){
  const replacement=db.prepare('SELECT 1 FROM music_legacy_profiles WHERE group_id=? AND legacy_key=? AND profile_id!=?').get(c.groupId,key,profile.id);if(replacement)continue;
  sourceDocuments(db,c,'erased',['shouts','shoutHistory'],"json_extract(d.payload_json,'$.qq')=?",[key]);
  db.prepare("DELETE FROM music_documents WHERE group_id=? AND ((kind IN ('profile_source','profile_retirement') AND json_extract(payload_json,'$.legacyKey')=?) OR (kind IN ('shouts','shoutHistory') AND json_extract(payload_json,'$.qq')=?))").run(c.groupId,key,key);
 }
 // The permanent root identity and tombstone prevent old drafts or snapshots reviving this profile.
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at,erased_at) VALUES(?,?,NULL,0,?,?) ON CONFLICT(group_id,id) DO UPDATE SET user_id=NULL,erased_at=excluded.erased_at').run(c.groupId,profile.id,stamp,stamp);
 for(const table of ['music_legacy_profiles','music_profile_contacts','music_contact_history','music_ownership_history','music_pin_history','music_field_history','music_profile_fields','music_selections','music_profile_audit'])db.prepare('DELETE FROM '+table+' WHERE group_id=? AND profile_id=?').run(c.groupId,profile.id);
 for(const key of keys){if(db.prepare('SELECT 1 FROM music_legacy_profiles WHERE group_id=? AND legacy_key=?').get(c.groupId,key))continue;const prior=db.prepare('SELECT 1 FROM music_legacy_erasures WHERE group_id=? AND legacy_key=?').get(c.groupId,key);if(prior)db.prepare('UPDATE music_legacy_erasures SET erased_at_json=? WHERE group_id=? AND legacy_key=?').run(JSON.stringify(stamp),c.groupId,key);else db.prepare('INSERT INTO music_legacy_erasures(group_id,legacy_key,erased_at_json) VALUES(?,?,?)').run(c.groupId,key,JSON.stringify(stamp));}
 db.prepare('DELETE FROM group_onboarding_progress WHERE group_id=? AND profile_id=?').run(c.groupId,profile.id);
 db.prepare('UPDATE group_request_results SET response_status=410,response_json=? WHERE group_id=? AND (user_id,request_key) IN(SELECT user_id,request_key FROM music_profile_receipts WHERE group_id=? AND profile_id=?)').run(JSON.stringify({code:'PROFILE_ERASED',message:'這份成分已刪除，原保存操作不會重建資料'}),c.groupId,c.groupId,profile.id);
}
function resetGroupMusic(db:DB,c:GroupContext,entry:GroupMusicIntent){
 for(const document of entry.documents){const row=db.prepare('SELECT payload_json FROM music_documents WHERE group_id=? AND kind=? AND position=?').get(c.groupId,document.kind,document.position) as {payload_json:string}|undefined;if(!row||hash(row.payload_json)!==document.digest)continue;
  sourceDocuments(db,c,'deleted',[document.kind],'d.position=?',[String(document.position)]);db.prepare('DELETE FROM music_documents WHERE group_id=? AND kind=? AND position=?').run(c.groupId,document.kind,document.position);
 }
 for(const id of entry.shouts)db.prepare('DELETE FROM music_shouts WHERE group_id=? AND id=?').run(c.groupId,id);
 for(const id of entry.authors)db.prepare('DELETE FROM music_shout_authors WHERE group_id=? AND profile_id=?').run(c.groupId,id);
 for(const id of entry.entries){
  db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('entry_source','entry_names','entry_lock') AND json_extract(payload_json,'$.entryId')=?").run(c.groupId,id);
  db.prepare('DELETE FROM music_selections WHERE group_id=? AND entry_id=?').run(c.groupId,id);db.prepare('DELETE FROM music_entry_creations WHERE group_id=? AND entry_id=?').run(c.groupId,id);
  db.prepare('UPDATE anime_songs SET music_entry_id=NULL WHERE group_id=? AND music_entry_id=?').run(c.groupId,id);
  db.prepare('DELETE FROM music_entry_details WHERE group_id=? AND entry_id=?').run(c.groupId,id);
  db.prepare("UPDATE migration_map SET status='deleted' WHERE source='music' AND entity_type='entry' AND target_id=? AND EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name='music_entries' AND resource_id=migration_map.target_id AND group_id=?)").run(id,c.groupId);
  db.prepare('DELETE FROM music_entries WHERE group_id=? AND id=?').run(c.groupId,id);
 }
}
/** Accepted privacy intents are replayed independently of current membership and group status. */
export function createGroupMusicPrivacy(db:DB,journal:GroupErasureJournal=groupErasureJournal(db)){
 return groupMusicPrivacyState(db,journal);
}
/** Replay only into a fully verified disposable archive. The complete current
 * journal remains signed, and no receipt for an absent group is fabricated. */
export function replayGroupBackupPrivacy(db:DB,entries:GroupStoredIntent[]){
 assertVerifiedGroupBackupImage(db);
 const journal={read:()=>entries,append(){throw Error('Historical privacy replay cannot accept new intents');}};
 groupMusicPrivacyState(db,journal,true);
 readVerifiedGroupBackupErasureJournal(db,journal);
}
function groupMusicPrivacyState(db:DB,journal:GroupErasureJournal,history=false){
 assertGroupSchema(db);let recoveryRequired=false,journalFailed=false,acceptedDigest='';
 function represented(entry:GroupMusicIntent){
  if(!history)return true;
  if(entry.lineageId!==groupErasureLineage(db))throw Error('Group erasure lineage differs');
  verifyGroupErasureSignature(db,entry);
  return !!db.prepare('SELECT 1 FROM groups WHERE id=?').get(entry.groupId);
 }
 function scope(entry:GroupMusicIntent|OriginalAdminMusicIntent){
  if(entry.version===6)assertOriginalAdminErasureSource(db,entry);
  if(entry.lineageId!==groupErasureLineage(db)||!db.prepare('SELECT 1 FROM groups WHERE id=?').get(entry.groupId))throw Error('Group erasure lineage or group differs');
  verifyGroupErasureSignature(db,entry);
  const marker=entry.version===6?entry.requestId:groupErasureMarker(entry),intentDigest=hash(JSON.stringify(entry)),old=db.prepare('SELECT intent_digest FROM group_erasure_authorities WHERE group_id=? AND request_id=?').get(entry.groupId,entry.requestId) as {intent_digest:string}|undefined;
  if(old){if(old.intent_digest!==intentDigest)throw conflict();}
  else db.prepare('INSERT INTO group_erasure_authorities VALUES(?,?,?,?,?,?)').run(entry.groupId,entry.requestId,entry.signature,intentDigest,entry.actorRef,entry.audience);
  for(const [table,ids] of [['music_profiles',[...new Set([...entry.profiles.map(p=>p.id),...entry.authors])]],['music_entries',entry.entries],['music_shouts',entry.shouts]] as const)for(const id of ids){
   const root=db.prepare('SELECT group_id FROM group_resource_ownership WHERE table_name=? AND resource_id=?').get(table,id) as {group_id:string}|undefined;
   if(root&&root.group_id!==entry.groupId)throw Error('Erasure resource belongs to another group');
   if(!root)db.prepare('INSERT INTO group_resource_ownership VALUES(?,?,?)').run(table,id,entry.groupId);
   if(!db.prepare('SELECT 1 FROM group_erasure_resources WHERE group_id=? AND request_id=? AND table_name=? AND resource_id=?').get(entry.groupId,entry.requestId,table,id))db.prepare('INSERT INTO group_erasure_resources VALUES(?,?,?,?)').run(entry.groupId,entry.requestId,table,id);
  }
  return {marker,context:requireGroupErasure(db,entry.groupId,entry.requestId,entry.signature)};
 }
 function apply(raw:GroupMusicIntent){return db.transaction(()=>{const entry=GroupMusicErasureIntent.parse(raw),{marker,context}=scope(entry);return withGroupTransaction(db,context,()=>{
  const receipt=db.prepare('SELECT signature,secret_hash,result_json FROM group_erasure_results WHERE group_id=? AND request_id=?').get(entry.groupId,entry.requestId) as {signature:string;secret_hash:string;result_json:string}|undefined;
  if(db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(marker)){if(!receipt||receipt.signature!==entry.signature||receipt.secret_hash!==entry.secretHash)throw conflict();GroupMusicErasureResult.parse(JSON.parse(receipt.result_json));return;}
  if(receipt)throw conflict();
  for(const profile of entry.profiles)eraseProfile(db,context,profile,entry.createdAt);
  if(entry.command==='reset_music')resetGroupMusic(db,context,entry);
  if(entry.audience==='admin')db.prepare('INSERT INTO music_catalog_actions(group_id,actor_id,actor_ref,command,entry_id,target_id,affected_profiles,created_at) VALUES(?,?,?,?,?,?,?,?)').run(entry.groupId,entry.actorRef.startsWith('account:')&&db.prepare('SELECT 1 FROM users WHERE id=?').get(entry.actorRef.slice(8))?entry.actorRef.slice(8):null,entry.actorRef,entry.command,entry.command==='delete_profile'?entry.profiles[0]!.id:'','',entry.profiles.length,entry.createdAt);
  const result=GroupMusicErasureResult.parse({groupId:entry.groupId,requestId:entry.requestId,target:entry.audience==='owner'?'music':'admin_music',command:entry.command,status:'completed',profiles:entry.profiles.length,entries:entry.entries.length});
  db.prepare('INSERT INTO group_erasure_results VALUES(?,?,?,?,?)').run(entry.groupId,entry.requestId,entry.secretHash,entry.signature,JSON.stringify(result));db.prepare('INSERT INTO erasure_applied VALUES(?)').run(marker);
 },true);}).immediate();}
 function applyOriginal(raw:OriginalAdminMusicIntent){return db.transaction(()=>{
  const entry=OriginalAdminMusicErasureIntent.parse(raw),{marker,context}=scope(entry);
  const receipt=db.prepare('SELECT signature,secret_hash,result_json FROM privacy_receipts WHERE request_id=?').get(marker) as {signature:string;secret_hash:string;result_json:string}|undefined;
  if(db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(marker)){
   if(!receipt||receipt.signature!==entry.signature||receipt.secret_hash!==entry.secretHash)throw conflict();
   const wanted=AdminMusicErasureResult.parse({requestId:entry.requestId,target:'admin_music',command:entry.command,status:'completed',profiles:entry.profiles.length,entries:entry.entries.length});
   if(JSON.stringify(AdminMusicErasureResult.strict().parse(JSON.parse(receipt.result_json)))!==JSON.stringify(wanted))throw conflict();
   const proof=db.prepare('SELECT identity_digest FROM group_original_erasure_receipt_sources WHERE request_id=? AND group_id=? AND source_id=?').get(entry.requestId,entry.groupId,entry.sourceId) as {identity_digest:string}|undefined;
   if(proof?.identity_digest!==originalErasureReceiptDigest(assertOriginalAdminErasureSource(db,entry),{request_id:entry.requestId,...receipt}))throw conflict();return;
  }
  if(receipt)throw conflict();applyOriginalAdminMusicErasure(db,context,entry);
 }).immediate();}
 function applyAccount(raw:AccountIntent){return db.transaction(()=>{
  const entry=AccountErasureIntent.parse(raw),marker=accountErasureMarker(entry),intentDigest=hash(JSON.stringify(entry));
  if(entry.lineageId!==groupErasureLineage(db))throw Error('Account erasure lineage differs');
  verifyGroupErasureSignature(db,entry);
  const authority=db.prepare('SELECT signature,intent_digest,user_id FROM account_erasure_authorities WHERE request_id=?').get(entry.requestId) as {signature:string;intent_digest:string;user_id:string}|undefined;
  if(authority){if(authority.signature!==entry.signature||authority.intent_digest!==intentDigest||authority.user_id!==entry.userId)throw conflict();}
  else db.prepare('INSERT INTO account_erasure_authorities VALUES(?,?,?,?)').run(entry.requestId,entry.userId,entry.signature,intentDigest);
  const receipt=db.prepare('SELECT signature,secret_hash,result_json FROM privacy_receipts WHERE request_id=?').get(marker) as {signature:string;secret_hash:string;result_json:string}|undefined;
  const applied=!!db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(marker);
  if(applied){if(!receipt||receipt.signature!==entry.signature||receipt.secret_hash!==entry.secretHash)throw conflict();const result=ErasureResult.parse(JSON.parse(receipt.result_json));if(result.requestId!==entry.requestId||result.target!==entry.target)throw conflict();}
  else if(receipt)throw conflict();
  for(const music of entry.music)if(represented(music))apply(music);
  const status=closeGroupAccount(db,entry);
  if(!applied){const result=ErasureResult.parse({requestId:entry.requestId,target:entry.target,status});db.prepare('INSERT INTO privacy_receipts VALUES(?,?,?,?)').run(marker,entry.secretHash,entry.signature,JSON.stringify(result));db.prepare('INSERT INTO erasure_applied VALUES(?)').run(marker);}
 }).immediate();}
 function applyPersonal(raw:OriginalPersonalIntent){return db.transaction(()=>{
  const entry=OriginalPersonalErasureIntent.parse(raw);assertOriginalPersonalErasureSource(db,entry);
  if(entry.lineageId!==groupErasureLineage(db)||!db.prepare('SELECT 1 FROM groups WHERE id=?').get(entry.groupId))throw Error('Original personal erasure lineage or group differs');
  verifyGroupErasureSignature(db,entry);
  const intentDigest=hash(JSON.stringify(entry)),prior=db.prepare('SELECT intent_digest FROM group_erasure_authorities WHERE group_id=? AND request_id=?').get(entry.groupId,entry.requestId) as {intent_digest:string}|undefined;
  if(prior){if(prior.intent_digest!==intentDigest)throw conflict();}
  else db.prepare('INSERT INTO group_erasure_authorities VALUES(?,?,?,?,?,?)').run(entry.groupId,entry.requestId,entry.signature,intentDigest,'account:'+entry.userId,'owner');
  if(entry.target!=='account'&&entry.profileId){
   const root=db.prepare("SELECT group_id FROM group_resource_ownership WHERE table_name='music_profiles' AND resource_id=?").get(entry.profileId) as {group_id:string}|undefined;
   if(root&&root.group_id!==entry.groupId)throw Error('Original personal profile belongs to another group');
   if(!root)db.prepare("INSERT INTO group_resource_ownership VALUES('music_profiles',?,?)").run(entry.profileId,entry.groupId);
   if(!db.prepare("SELECT 1 FROM group_erasure_resources WHERE group_id=? AND request_id=? AND table_name='music_profiles' AND resource_id=?").get(entry.groupId,entry.requestId,entry.profileId))db.prepare("INSERT INTO group_erasure_resources VALUES(?,?,'music_profiles',?)").run(entry.groupId,entry.requestId,entry.profileId);
  }
  if(entry.target!=='music'){
   const account=db.prepare('SELECT user_id,signature,intent_digest FROM account_erasure_authorities WHERE request_id=?').get(entry.requestId) as {user_id:string;signature:string;intent_digest:string}|undefined;
   if(account){if(account.user_id!==entry.userId||account.signature!==entry.signature||account.intent_digest!==intentDigest)throw conflict();}
   else db.prepare('INSERT INTO account_erasure_authorities VALUES(?,?,?,?)').run(entry.requestId,entry.userId,entry.signature,intentDigest);
  }
  if(db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(entry.requestId)){verifyOriginalPersonalErasureApplied(db,entry);return;}
  if(db.prepare('SELECT 1 FROM privacy_receipts WHERE request_id=?').get(entry.requestId))throw conflict();
  applyOriginalPersonalErasure(db,requireGroupErasure(db,entry.groupId,entry.requestId,entry.signature),entry);
  verifyOriginalPersonalErasureApplied(db,entry);
 }).immediate();}
 function validateAcceptance(entry:GroupCurrentIntent){
  if(entry.version===7){
   assertOriginalPersonalErasureSource(db,entry);
   if(!db.prepare('SELECT 1 FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=?)').get(entry.userId,entry.userId))throw conflict();
   if(!db.prepare('SELECT 1 FROM groups WHERE id=?').get(entry.groupId))throw conflict();
   const other=db.prepare('SELECT intent_digest FROM account_erasure_authorities WHERE request_id=?').get(entry.requestId) as {intent_digest:string}|undefined;
   if(other&&other.intent_digest!==hash(JSON.stringify(entry)))throw conflict();
   if(entry.target!=='account'&&entry.profileId){
    const root=db.prepare("SELECT group_id FROM group_resource_ownership WHERE table_name='music_profiles' AND resource_id=?").get(entry.profileId) as {group_id:string}|undefined,current=db.prepare('SELECT user_id FROM music_profiles WHERE group_id=? AND id=? AND erased_at IS NULL').get(entry.groupId,entry.profileId) as {user_id:string|null}|undefined;
    if(root?.group_id!==entry.groupId||current?.user_id!==entry.userId)throw conflict();
   }
   return;
  }
  if(entry.version===6)assertOriginalAdminErasureSource(db,entry);
  if(entry.version===5&&!db.prepare('SELECT 1 FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=?)').get(entry.userId,entry.userId))throw conflict();
  for(const music of entry.version===5?entry.music:[entry]){
   const prior=db.prepare('SELECT intent_digest FROM group_erasure_authorities WHERE group_id=? AND request_id=?').get(music.groupId,music.requestId) as {intent_digest:string}|undefined;
   if(prior&&prior.intent_digest!==hash(JSON.stringify(music)))throw conflict();
   if(!db.prepare('SELECT 1 FROM groups WHERE id=?').get(music.groupId))throw conflict();
   for(const [table,ids] of [['music_profiles',[...music.profiles.map(p=>p.id),...music.authors]],['music_entries',music.entries],['music_shouts',music.shouts]] as const)for(const id of ids){
    const root=db.prepare('SELECT group_id FROM group_resource_ownership WHERE table_name=? AND resource_id=?').get(table,id) as {group_id:string}|undefined;
    if(root?.group_id!==music.groupId)throw Error('Erasure resource missing or belongs to another group');
   }
   if(music.audience==='owner')for(const profile of music.profiles){const current=db.prepare('SELECT user_id FROM music_profiles WHERE group_id=? AND id=? AND erased_at IS NULL').get(music.groupId,profile.id) as {user_id:string|null}|undefined;if(current?.user_id!==profile.userId)throw conflict();}
  }
 }
 function recover(){
  if(journalFailed)throw Error('Erasure journal durability failed; restart and verify the ledger');
  const entries=journal.read(),unique=new Map<string,string>();
  const record=(marker:string,entry:unknown)=>{const encoded=JSON.stringify(entry);if(unique.has(marker)&&unique.get(marker)!==encoded)throw Error('Conflicting erasure intents');unique.set(marker,encoded);};
  db.transaction(()=>{for(const entry of entries){
   if('version'in entry&&entry.version===7){record(entry.requestId,entry);applyPersonal(entry);continue;}
   if('version'in entry&&entry.version===6){record(entry.requestId,entry);applyOriginal(entry);continue;}
   if('version'in entry&&entry.version===5){record(accountErasureMarker(entry),entry);for(const music of entry.music)if(represented(music))record(groupErasureMarker(music),music);applyAccount(entry);continue;}
   if('version'in entry&&entry.version===4&&!represented(entry))continue;
   const marker='version'in entry&&entry.version===4?groupErasureMarker(entry):erasureRequestId(entry);record(marker,entry);
   if('version'in entry&&entry.version===4)apply(entry);else{
    // Unscoped source intents must be applied before the offline group migration.
    if(!db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(marker))throw Error('Unscoped erasure requires offline source reconciliation');
    if('version'in entry&&entry.version!==3){const receipt=db.prepare('SELECT signature,secret_hash FROM privacy_receipts WHERE request_id=?').get(marker) as {signature:string;secret_hash:string}|undefined;if(receipt?.signature!==entry.signature||receipt.secret_hash!==entry.secretHash)throw Error('Source erasure receipt differs');}
   }
  }const applied=db.prepare('SELECT request_id FROM erasure_applied').all() as {request_id:string}[];if(applied.length!==unique.size||applied.some(row=>!unique.has(row.request_id)))throw Error('Erasure ledger and applied markers differ');}).immediate();
  acceptedDigest=hash(JSON.stringify(entries));recoveryRequired=false;
 }
 recover();
 // Asset pruning follows database commit. Rollback/restore tools use in-memory copies.
 const prune=()=>{try{prunePrivateImages(db);}catch{throw blocked();}};
 prune();
 return {
  assertReadable(){if(recoveryRequired||journalFailed)throw blocked();try{journal.assertReadable?.();if(hash(JSON.stringify(journal.read()))!==acceptedDigest)throw blocked();}catch{throw blocked();}},
  guard(){try{journal.assertReadable?.();if(recoveryRequired||journalFailed||hash(JSON.stringify(journal.read()))!==acceptedDigest)recover();prune();}catch{throw blocked();}},
  accountReceipt(requestId:string,secret:string){const row=db.prepare("SELECT r.secret_hash,r.result_json FROM privacy_receipts r JOIN account_erasure_authorities a ON r.request_id='account:'||a.request_id AND r.signature=a.signature WHERE a.request_id=?").get(requestId) as {secret_hash:string;result_json:string}|undefined;
   if(!row||!timingSafeEqual(Buffer.from(hash(secret),'hex'),Buffer.from(row.secret_hash,'hex')))throw unavailable();const result=ErasureResult.parse(JSON.parse(row.result_json));if(result.requestId!==requestId||!['account','both'].includes(result.target))throw unavailable();return result;
  },
  receipt(groupId:string,requestId:string,secret:string,audience:'owner'|'admin'){
   const row=db.prepare('SELECT r.secret_hash,r.result_json,a.audience FROM group_erasure_results r JOIN group_erasure_authorities a ON a.group_id=r.group_id AND a.request_id=r.request_id WHERE r.group_id=? AND r.request_id=?').get(groupId,requestId) as {secret_hash:string;result_json:string;audience:string}|undefined;
   if(!row||row.audience!==audience||!timingSafeEqual(Buffer.from(hash(secret),'hex'),Buffer.from(row.secret_hash,'hex')))throw unavailable();const result=GroupMusicErasureResult.parse(JSON.parse(row.result_json));if(result.groupId!==groupId||result.requestId!==requestId)throw unavailable();return result;
  },
  submit(raw:GroupCurrentIntent){const entry=sealGroupErasureIntent(db,raw);const prior=(entry.version===5?db.prepare('SELECT intent_digest FROM account_erasure_authorities WHERE request_id=?').get(entry.requestId):db.prepare('SELECT intent_digest FROM group_erasure_authorities WHERE group_id=? AND request_id=?').get(entry.groupId,entry.requestId)) as {intent_digest:string}|undefined;if(prior){if(prior.intent_digest!==hash(JSON.stringify(entry)))throw conflict();return;}
   if(entry.lineageId!==groupErasureLineage(db))throw conflict();validateAcceptance(entry);recoveryRequired=true;try{journal.append(entry);}catch(error){journalFailed=true;throw error;}if(entry.version===5)applyAccount(entry);else if(entry.version===6)applyOriginal(entry);else if(entry.version===7)applyPersonal(entry);else apply(entry);
  },
 };
}
export type GroupMusicPrivacy=ReturnType<typeof createGroupMusicPrivacy>;
