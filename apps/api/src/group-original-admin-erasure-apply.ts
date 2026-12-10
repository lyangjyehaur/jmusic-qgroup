import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {AdminMusicErasureResult} from '@qgroup/contracts';
import {originalErasureReceiptDigest} from '../../../packages/database/src/group-original-erasure-receipt-source';
import {assertOriginalAdminErasureSource,type OriginalAdminMusicIntent} from './group-original-admin-erasure-intent';

/** Global source-map mutations require the frozen original mapping identity. */
type OriginalMusicScope=Pick<OriginalAdminMusicIntent,'groupId'|'sourceId'|'createdAt'>;
function markDocuments(db:DB,entry:OriginalMusicScope,status:string,predicate:string,values:string[]){
 db.prepare(`UPDATE migration_map SET status=? WHERE source='music' AND EXISTS(
  SELECT 1 FROM music_documents d JOIN group_original_music_map_sources x ON x.group_id=d.group_id AND x.entity_type=d.kind AND x.source_row_id=CAST(d.position AS TEXT)
  WHERE d.group_id=? AND x.source_id=? AND d.kind IN ('shouts','shoutHistory','trend') AND (${predicate})
  AND d.kind=migration_map.entity_type AND CAST(d.position AS TEXT)=migration_map.source_id AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)`)
  .run(status,entry.groupId,entry.sourceId,...values);
}
function eraseIdentity(db:DB,groupId:string,key:string){
 db.prepare(`UPDATE migration_map SET status='erased' WHERE source='music-identity' AND EXISTS(
  SELECT 1 FROM music_legacy_identity i JOIN group_music_identity_sources x ON x.group_id=i.group_id AND x.table_name=i.table_name AND x.row_number=i.row_number
  WHERE i.group_id=? AND json_extract(i.payload_json,'$.qq')=? AND i.table_name=migration_map.entity_type AND CAST(i.row_number AS TEXT)=migration_map.source_id
  AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)`).run(groupId,key);
 db.prepare("DELETE FROM music_legacy_identity WHERE group_id=? AND json_extract(payload_json,'$.qq')=?").run(groupId,key);
}
function invalidateClaims(db:DB,groupId:string,predicate:string,value:string){
 const claims=db.prepare('SELECT attempt_id FROM music_claim_intents WHERE group_id=? AND '+predicate+'=?').all(groupId,value) as {attempt_id:string|null}[];
 for(const claim of claims)if(claim.attempt_id)db.prepare("UPDATE login_attempts SET status='failed',union_id='' WHERE id=? AND status IN ('pending','exchanging','verified')").run(claim.attempt_id);
 db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND '+predicate+'=?').run(groupId,value);
}
export function replayOriginalMusicErasure(db:DB,entry:OriginalMusicScope,profile:{id:string;userId:string|null}){
 const groupId=entry.groupId,current=db.prepare('SELECT user_id FROM music_profiles WHERE group_id=? AND id=?').get(groupId,profile.id) as {user_id:string|null}|undefined;
 const owners=[...new Set([profile.userId,current?.user_id].filter((id):id is string=>!!id&&!!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)))];
 // Original V2 materializes only this profile's current selections, in their
 // original order. Whole-group/audit backfills would change lock positions.
 const locks=db.prepare(`SELECT s.entry_id AS id FROM music_selections s JOIN music_entry_details d ON d.group_id=s.group_id AND d.entry_id=s.entry_id
  LEFT JOIN music_legacy_profiles l ON l.group_id=s.group_id AND l.profile_id=s.profile_id WHERE s.group_id=? AND s.profile_id=?
  AND d.created_by NOT IN ('','admin') AND d.created_by<>s.profile_id AND d.created_by<>COALESCE(l.legacy_key,'')`).all(groupId,profile.id) as {id:string}[];
 for(const lock of locks){if(db.prepare("SELECT 1 FROM music_documents WHERE group_id=? AND kind='entry_lock' AND json_extract(payload_json,'$.entryId')=?").get(groupId,lock.id))continue;
  const position=((db.prepare("SELECT max(position) n FROM music_documents WHERE group_id=? AND kind='entry_lock'").get(groupId) as {n:number|null}).n??-1)+1;
  db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'entry_lock',?,?)").run(groupId,position,JSON.stringify({entryId:lock.id}));
 }
 invalidateClaims(db,groupId,'profile_id',profile.id);
 for(const userId of owners){db.prepare('INSERT INTO music_account_epochs(group_id,user_id,epoch) VALUES(?,?,1) ON CONFLICT(group_id,user_id) DO UPDATE SET epoch=epoch+1').run(groupId,userId);invalidateClaims(db,groupId,'target_user_id',userId);}
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at,erased_at) VALUES(?,?,NULL,0,?,?) ON CONFLICT(group_id,id) DO UPDATE SET user_id=NULL,erased_at=excluded.erased_at').run(groupId,profile.id,entry.createdAt,entry.createdAt);
 const keys=(db.prepare(`SELECT legacy_key FROM music_legacy_profiles WHERE group_id=? AND profile_id=? UNION SELECT source_id AS legacy_key FROM migration_map WHERE source='music' AND entity_type='profile' AND target_id=?
  AND EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name='music_profiles' AND resource_id=migration_map.target_id AND group_id=?)`).all(groupId,profile.id,profile.id,groupId) as {legacy_key:string}[]).map(row=>row.legacy_key);
 db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('profile_source','profile_retirement') AND json_extract(payload_json,'$.profileId')=?").run(groupId,profile.id);
 for(const creator of [profile.id,...keys]){
  db.prepare("UPDATE music_documents SET payload_json=json_set(payload_json,'$.entry.createdBy','') WHERE group_id=? AND kind='entry_source' AND json_extract(payload_json,'$.entry.createdBy')=?").run(groupId,creator);
  db.prepare("UPDATE migration_map SET status='erasure_redacted' WHERE source='music' AND entity_type='entry' AND target_id IN(SELECT entry_id FROM music_entry_details WHERE group_id=? AND created_by=?) AND EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name='music_entries' AND resource_id=migration_map.target_id AND group_id=?)").run(groupId,creator,groupId);
  db.prepare("UPDATE music_entry_details SET created_by='' WHERE group_id=? AND created_by=?").run(groupId,creator);
 }
 db.prepare('DELETE FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').run(groupId,profile.id);
 for(const key of keys){
  // The original group owns this profile ID permanently. A recycled key on
  // another live profile is outside the accepted profile's erasure authority.
  if(db.prepare('SELECT 1 FROM music_legacy_profiles WHERE group_id=? AND legacy_key=?').get(groupId,key))continue;
  db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind='profile_source' AND json_extract(payload_json,'$.legacyKey')=?").run(groupId,key);
  db.prepare("UPDATE migration_map SET status='erased' WHERE source='music' AND entity_type='profile' AND source_id=? AND EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name='music_profiles' AND resource_id=migration_map.target_id AND group_id=?)").run(key,groupId);
  eraseIdentity(db,groupId,key);markDocuments(db,entry,'erased',"json_extract(d.payload_json,'$.qq')=?",[key]);
  db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory') AND json_extract(payload_json,'$.qq')=?").run(groupId,key);
  db.prepare('INSERT INTO music_legacy_erasures(group_id,legacy_key,erased_at_json) VALUES(?,?,?) ON CONFLICT(group_id,legacy_key) DO UPDATE SET erased_at_json=excluded.erased_at_json').run(groupId,key,JSON.stringify(entry.createdAt));
 }
 for(const table of ['music_claim_intents','music_profile_contacts','music_contact_history','music_ownership_history','music_pin_history','music_field_history','music_profile_fields','music_selections','music_profile_audit'])db.prepare('DELETE FROM '+table+' WHERE group_id=? AND profile_id=?').run(groupId,profile.id);
 db.prepare('DELETE FROM group_onboarding_progress WHERE group_id=? AND profile_id=?').run(groupId,profile.id);
 const erased=JSON.stringify({code:'PROFILE_ERASED',message:'這份成分已刪除，原保存操作不會重建資料'});
 db.prepare(`UPDATE request_results SET response_status=410,response_json=? WHERE (user_id,request_key) IN(
  SELECT r.user_id,r.request_key FROM music_profile_receipts r WHERE r.group_id=? AND r.profile_id=? AND (
   EXISTS(SELECT 1 FROM group_legacy_request_sources x WHERE x.group_id=r.group_id AND x.source_id=? AND x.user_id=r.user_id AND x.request_key=r.request_key)
   OR EXISTS(SELECT 1 FROM group_request_result_scopes x WHERE x.user_id=r.user_id AND x.request_key=r.request_key AND x.scope_kind='group' AND x.group_id=r.group_id)))`).run(erased,groupId,profile.id,entry.sourceId);
 db.prepare('UPDATE group_request_results SET response_status=410,response_json=? WHERE group_id=? AND (user_id,request_key) IN(SELECT user_id,request_key FROM music_profile_receipts WHERE group_id=? AND profile_id=?)').run(erased,groupId,groupId,profile.id);
}
/** Called only after a signed original scope has gained durable authority. */
export function applyOriginalAdminMusicErasure(db:DB,context:GroupContext,entry:OriginalAdminMusicIntent){
 return withGroupTransaction(db,context,()=>{
  const source=assertOriginalAdminErasureSource(db,entry);if(context.authority!=='erasure'||context.groupId!==entry.groupId||context.receiptId!==entry.requestId)throw Error('Original erasure authority differs');
  for(const profile of entry.profiles)replayOriginalMusicErasure(db,entry,profile);
  if(entry.command==='reset_music'){
   for(const id of entry.shouts){markDocuments(db,entry,'deleted',"json_extract(d.payload_json,'$.id')=?",[id]);db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory') AND json_extract(payload_json,'$.id')=?").run(entry.groupId,id);db.prepare('DELETE FROM music_shouts WHERE group_id=? AND id=?').run(entry.groupId,id);}
   db.prepare("UPDATE migration_map SET status='deleted' WHERE source='music' AND entity_type IN ('shouts','shoutHistory','trend') AND EXISTS(SELECT 1 FROM group_original_music_map_sources x WHERE x.group_id=? AND x.source_id=? AND x.entity_type=migration_map.entity_type AND x.source_row_id=migration_map.source_id AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)").run(entry.groupId,entry.sourceId);
   for(const document of entry.documents)db.prepare('DELETE FROM music_documents WHERE group_id=? AND kind=? AND position=?').run(entry.groupId,document.kind,document.position);
   for(const id of entry.authors)db.prepare('DELETE FROM music_shout_authors WHERE group_id=? AND profile_id=?').run(entry.groupId,id);
   for(const id of entry.entries){
    db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('entry_source','entry_names','entry_lock') AND json_extract(payload_json,'$.entryId')=?").run(entry.groupId,id);
    db.prepare('DELETE FROM music_selections WHERE group_id=? AND entry_id=?').run(entry.groupId,id);
    db.prepare('DELETE FROM music_entry_details WHERE group_id=? AND entry_id=?').run(entry.groupId,id);
    db.prepare('UPDATE anime_songs SET music_entry_id=NULL WHERE group_id=? AND music_entry_id=?').run(entry.groupId,id);
    db.prepare('DELETE FROM music_entries WHERE group_id=? AND id=?').run(entry.groupId,id);
    db.prepare("UPDATE migration_map SET status='deleted' WHERE source='music' AND entity_type='entry' AND target_id=? AND EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name='music_entries' AND resource_id=migration_map.target_id AND group_id=?)").run(id,entry.groupId);
   }
  }
  const actorId=entry.actorRef.startsWith('account:')?entry.actorRef.slice(8):null;
  db.prepare('INSERT INTO music_catalog_actions(group_id,actor_id,actor_ref,command,entry_id,target_id,affected_profiles,created_at) VALUES(?,?,?,?,?,?,?,?)').run(entry.groupId,actorId&&db.prepare('SELECT 1 FROM users WHERE id=?').get(actorId)?actorId:null,entry.actorRef,entry.command,entry.command==='delete_profile'?entry.profiles[0]!.id:'','',entry.profiles.length,entry.createdAt);
  const result=AdminMusicErasureResult.parse({requestId:entry.requestId,target:'admin_music',command:entry.command,status:'completed',profiles:entry.profiles.length,entries:entry.entries.length});
  const row={request_id:entry.requestId,secret_hash:entry.secretHash,signature:entry.signature,result_json:JSON.stringify(result)};
  db.prepare('INSERT INTO privacy_receipts VALUES(?,?,?,?)').run(row.request_id,row.secret_hash,row.signature,row.result_json);
  db.prepare('INSERT INTO erasure_applied VALUES(?)').run(entry.requestId);
  const digest=originalErasureReceiptDigest(source,row);
  db.prepare('INSERT INTO group_original_erasure_receipt_sources VALUES(?,?,?,?)').run(entry.requestId,entry.sourceId,entry.groupId,digest);
  if(!db.prepare('SELECT 1 FROM group_original_erasure_receipt_sources WHERE request_id=? AND identity_digest=?').get(entry.requestId,digest))throw Error('Original erasure receipt source was not preserved');
 },true);
}
