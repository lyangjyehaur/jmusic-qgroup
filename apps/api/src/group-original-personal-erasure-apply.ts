import {randomBytes} from 'node:crypto';
import {requireAccountClosureGroup,withGroupTransaction,eraseActivityPlanAccount,hasActivityPlans,type DB,type GroupContext} from '@qgroup/database';
import {ErasureResult} from '@qgroup/contracts';
import {sharedRecords} from './privacy';
import {replayOriginalMusicErasure} from './group-original-admin-erasure-apply';
import {assertOriginalPersonalErasureSource,type OriginalPersonalIntent} from './group-original-personal-erasure-intent';
import {retainOriginalPrivacyRequest} from '../../../packages/database/src/group-original-privacy-source';
import {originalErasureReceiptDigest} from '../../../packages/database/src/group-original-erasure-receipt-source';
import {hash} from './security';

function groups(db:DB,entry:OriginalPersonalIntent,run:(groupId:string)=>void){
 for(const {id} of db.prepare('SELECT id FROM groups ORDER BY id').all() as {id:string}[]){
  const context=requireAccountClosureGroup(db,id,entry.requestId,entry.signature);
  withGroupTransaction(db,context,()=>run(id),true);
 }
}
function markIdentity(db:DB,groupId:string,status:string,predicate:string,values:string[]){
 db.prepare(`UPDATE migration_map SET status=? WHERE source='music-identity' AND EXISTS(
  SELECT 1 FROM music_legacy_identity i JOIN group_music_identity_sources x ON x.group_id=i.group_id AND x.table_name=i.table_name AND x.row_number=i.row_number
  WHERE i.group_id=? AND i.table_name=migration_map.entity_type AND CAST(i.row_number AS TEXT)=migration_map.source_id
  AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest AND (${predicate}))`).run(status,groupId,...values);
}
function deleteIdentity(db:DB,groupId:string,predicate:string,values:string[]){
 markIdentity(db,groupId,'erased',predicate,values);
 db.prepare('DELETE FROM music_legacy_identity WHERE group_id=? AND ('+predicate.replaceAll('i.','')+')').run(groupId,...values);
}
/** Match original detachLegacyAccount SQL/order; map writes require the
 * captured identity/profile provenance of the affected group. */
function detachOriginalAccount(db:DB,groupId:string,userId:string,originalGroupId:string){
 const keys=db.prepare("SELECT DISTINCT json_extract(payload_json,'$.qq') AS legacy_key FROM music_legacy_identity WHERE group_id=? AND table_name IN ('links','prelinks') AND json_extract(payload_json,'$.user_id')=?").all(groupId,userId) as {legacy_key:string}[];
 for(const {legacy_key:key} of keys){
  // Preserve the original group's byte-for-byte detach semantics. A key in
  // another group may have been reassigned since this account's prelink.
  const peerOwner=groupId!==originalGroupId&&(db.prepare(`SELECT 1 FROM music_legacy_profiles l JOIN music_profiles p ON p.group_id=l.group_id AND p.id=l.profile_id
   WHERE l.group_id=? AND l.legacy_key=? AND p.user_id IS NOT NULL AND p.user_id!=?`).get(groupId,key,userId)||db.prepare(`SELECT 1 FROM music_legacy_identity
   WHERE group_id=? AND table_name IN ('links','prelinks','link_overrides') AND json_extract(payload_json,'$.qq')=?
   AND json_extract(payload_json,'$.user_id') IS NOT NULL AND json_extract(payload_json,'$.user_id') NOT IN ('',?)`).get(groupId,key,userId));
  if(peerOwner){
   deleteIdentity(db,groupId,"i.table_name IN ('links','prelinks') AND json_extract(i.payload_json,'$.qq')=? AND json_extract(i.payload_json,'$.user_id')=?",[key,userId]);
   continue;
  }
  deleteIdentity(db,groupId,"i.table_name IN ('links','prelinks','sessions','entry_intents') AND json_extract(i.payload_json,'$.qq')=?",[key]);
  db.prepare("UPDATE migration_map SET status='erasure_redacted' WHERE source='music' AND entity_type='profile' AND source_id=? AND status!='erased' AND EXISTS(SELECT 1 FROM group_music_profile_sources x WHERE x.group_id=? AND x.legacy_key=migration_map.source_id AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)").run(key,groupId);
  db.prepare("UPDATE music_legacy_profiles SET ownership_source='closed_account' WHERE group_id=? AND legacy_key=?").run(groupId,key);
 }
 deleteIdentity(db,groupId,"i.table_name='entry_intents' AND json_extract(i.payload_json,'$.target_user_id')=?",[userId]);
 markIdentity(db,groupId,'erasure_redacted',"i.table_name='native_profiles' AND json_extract(json_extract(i.payload_json,'$.payload'),'$.boardUserId')=?",[userId]);
 db.prepare(`UPDATE music_legacy_identity SET payload_json=json_set(payload_json,'$.payload',json_set(json_extract(payload_json,'$.payload'),'$.boardUserId','')||'')
  WHERE group_id=? AND table_name='native_profiles' AND json_extract(json_extract(payload_json,'$.payload'),'$.boardUserId')=?`).run(groupId,userId);
 db.prepare(`UPDATE migration_map SET status='erasure_redacted' WHERE source='music' AND entity_type='profile' AND status!='erased'
  AND source_id IN(SELECT json_extract(payload_json,'$.legacyKey') FROM music_documents WHERE group_id=? AND kind='profile_source' AND json_extract(payload_json,'$.member.boardUserId')=?)
  AND EXISTS(SELECT 1 FROM group_music_profile_sources x WHERE x.group_id=? AND x.legacy_key=migration_map.source_id AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)`).run(groupId,userId,groupId);
 db.prepare("UPDATE music_documents SET payload_json=json_set(payload_json,'$.member.boardUserId','') WHERE group_id=? AND kind='profile_source' AND json_extract(payload_json,'$.member.boardUserId')=?").run(groupId,userId);
}
function closeOriginalAccount(db:DB,entry:OriginalPersonalIntent):'completed'|'shared_review'{
 const userId=entry.userId,createdAt=entry.createdAt;
 eraseActivityPlanAccount(db,userId,createdAt);
 if(!db.prepare('SELECT 1 FROM users WHERE id=?').get(userId))return 'completed';
 db.prepare('DELETE FROM personal_song_libraries WHERE user_id=?').run(userId);
 groups(db,entry,groupId=>{
  for(const table of ['anime_preferences','anime_song_skills','anime_sharing'])db.prepare('DELETE FROM '+table+' WHERE group_id=? AND user_id=?').run(groupId,userId);
  db.prepare('UPDATE anime_entries SET creator_id=NULL WHERE group_id=? AND creator_id=?').run(groupId,userId);
 });
 const existing=db.prepare('SELECT status FROM privacy_requests WHERE user_id=?').get(userId) as {status:string}|undefined;
 if(existing)return existing.status==='completed'?'completed':'shared_review';
 const role=db.prepare('SELECT revision FROM user_admin_roles WHERE user_id=? AND is_admin=1').get(userId) as {revision:number}|undefined;
 if(role){
  db.prepare('UPDATE user_admin_roles SET is_admin=0,revision=revision+1,updated_at=? WHERE user_id=?').run(createdAt,userId);
  const context=requireAccountClosureGroup(db,entry.groupId,entry.requestId,entry.signature);
  withGroupTransaction(db,context,()=>db.prepare("INSERT INTO admin_role_history(group_id,user_id,actor_ref,before_value,after_value,revision,created_at) VALUES(?,?,'account_closure',1,0,?,?)").run(entry.groupId,userId,role.revision+1,createdAt),true);
 }
 groups(db,entry,groupId=>{
  db.prepare("UPDATE time_polls SET vote_revision=vote_revision+1 WHERE group_id=? AND status IN ('open','closed') AND id IN(SELECT poll_id FROM time_poll_ballots WHERE group_id=? AND user_id=?)").run(groupId,groupId,userId);
  for(const table of ['time_poll_votes','time_poll_ballots'])db.prepare('DELETE FROM '+table+' WHERE group_id=? AND user_id=?').run(groupId,userId);
 });
 db.prepare(`DELETE FROM login_attempts WHERE provider='qq' AND EXISTS(SELECT 1 FROM external_identities x WHERE x.user_id=? AND x.provider='qq' AND x.client_id=login_attempts.app_id AND x.subject=login_attempts.openid)`).run(userId);
 for(const {token_hash:token} of db.prepare('SELECT token_hash FROM browser_sessions WHERE user_id=?').all(userId) as {token_hash:string}[]){
  groups(db,entry,groupId=>db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND current_token_hash=? AND id!=?').run(groupId,token,''));
  for(const table of ['login_attempts','auth_requests','browser_accounts','browser_sessions','visitor_sessions'])db.prepare('DELETE FROM '+table+' WHERE token_hash=?').run(token);
 }
 db.prepare('DELETE FROM browser_accounts WHERE user_id=?').run(userId);
 for(const table of ['external_profiles','external_identities','qq_accounts','qq_attempts','login_attempts','privacy_consents','user_payment_codes','notifications','request_results','device_links','admin_user_metadata']){
  if(table==='notifications'||table==='admin_user_metadata')groups(db,entry,groupId=>db.prepare('DELETE FROM '+table+' WHERE group_id=? AND user_id=?').run(groupId,userId));
  else db.prepare('DELETE FROM '+table+' WHERE user_id=?').run(userId);
 }
 db.exec(`DELETE FROM image_assets WHERE NOT EXISTS(SELECT 1 FROM user_payment_codes WHERE digest=image_assets.digest) AND NOT EXISTS(SELECT 1 FROM settlement_code_images WHERE digest=image_assets.digest) AND NOT EXISTS(SELECT 1 FROM settlement_receipt_images WHERE digest=image_assets.digest)`);
 groups(db,entry,groupId=>{
  db.prepare('DELETE FROM event_access WHERE group_id=? AND user_id=?').run(groupId,userId);
  db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND target_user_id=?').run(groupId,userId);
  db.prepare("UPDATE music_legacy_profiles SET ownership_source='closed_account' WHERE group_id=? AND profile_id IN(SELECT id FROM music_profiles WHERE group_id=? AND user_id=?)").run(groupId,groupId,userId);
  db.prepare('UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND user_id=?').run(groupId,userId);
 });
 db.prepare("UPDATE users SET nickname='已注销用户',token_hash=? WHERE id=?").run(randomBytes(32).toString('hex'),userId);
 groups(db,entry,groupId=>detachOriginalAccount(db,groupId,userId,entry.groupId));
 const status=Object.keys(sharedRecords(db,userId)).length?'shared_review':'completed';
 db.prepare('INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES(?,?,?,?,?)').run(entry.requestId,userId,status,createdAt,createdAt);
 retainOriginalPrivacyRequest(db,entry.requestId);
 // Schema triggers retire memberships/platform roles; new private onboarding
 // data has no original-table projection and cannot keep a closed identity.
 for(const table of ['group_onboarding_progress','unified_privacy_receipts','unified_privacy_consents'])db.prepare('DELETE FROM '+table+' WHERE user_id=?').run(userId);
 groups(db,entry,groupId=>db.prepare('UPDATE group_request_results SET response_status=410,response_json=? WHERE group_id=? AND user_id=?').run(JSON.stringify({code:'ACCOUNT_CLOSED',message:'帳號已註銷，原操作不會重新執行'}),groupId,userId));
 return status;
}
/** Invoked only after the complete original intent has durable scoped and
 * (for account targets) global account-closure authority. */
export function applyOriginalPersonalErasure(db:DB,context:GroupContext,entry:OriginalPersonalIntent){
 const source=assertOriginalPersonalErasureSource(db,entry);
 if(context.authority!=='erasure'||context.groupId!==entry.groupId||context.receiptId!==entry.requestId)throw Error('Original personal erasure authority differs');
 if(entry.target!=='account'&&entry.profileId)withGroupTransaction(db,context,()=>replayOriginalMusicErasure(db,entry,{id:entry.profileId!,userId:entry.userId}),true);
 const status=entry.target==='music'?'completed':closeOriginalAccount(db,entry);
 const result=ErasureResult.parse({requestId:entry.requestId,target:entry.target,status});
 const row={request_id:entry.requestId,secret_hash:entry.secretHash,signature:entry.signature,result_json:JSON.stringify(result)};
 db.prepare('INSERT INTO privacy_receipts VALUES(?,?,?,?)').run(row.request_id,row.secret_hash,row.signature,row.result_json);
 db.prepare('INSERT INTO erasure_applied VALUES(?)').run(entry.requestId);
 const digest=originalErasureReceiptDigest(source,row);
 db.prepare('INSERT INTO group_original_erasure_receipt_sources VALUES(?,?,?,?)').run(entry.requestId,entry.sourceId,entry.groupId,digest);
 if(!db.prepare('SELECT 1 FROM group_original_erasure_receipt_sources WHERE request_id=? AND identity_digest=?').get(entry.requestId,digest))throw Error('Original personal receipt source was not preserved');
}

/** Replayed completion never rotates credentials or adds a second closure.
 * Verification is equally strict for current and explicitly blocked images. */
export function verifyOriginalPersonalErasureApplied(db:DB,entry:OriginalPersonalIntent){
 const source=assertOriginalPersonalErasureSource(db,entry),authority=db.prepare('SELECT intent_digest,signature,actor_ref,audience FROM group_erasure_authorities WHERE group_id=? AND request_id=?').get(entry.groupId,entry.requestId) as {intent_digest:string;signature:string;actor_ref:string;audience:string}|undefined;
 if(authority?.intent_digest!==hash(JSON.stringify(entry))||authority.signature!==entry.signature||authority.actor_ref!=='account:'+entry.userId||authority.audience!=='owner')throw Error('Original personal authority differs');
 const resources=(db.prepare('SELECT table_name,resource_id FROM group_erasure_resources WHERE group_id=? AND request_id=?').all(entry.groupId,entry.requestId) as {table_name:string;resource_id:string}[]).map(r=>r.table_name+':'+r.resource_id).sort();
 const wanted=entry.target!=='account'&&entry.profileId?['music_profiles:'+entry.profileId]:[];
 if(JSON.stringify(resources)!==JSON.stringify(wanted))throw Error('Original personal resource evidence differs');
 const row=db.prepare('SELECT request_id,signature,secret_hash,result_json FROM privacy_receipts WHERE request_id=?').get(entry.requestId) as {request_id:string;signature:string;secret_hash:string;result_json:string}|undefined;
 if(!row||row.signature!==entry.signature||row.secret_hash!==entry.secretHash||!db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(entry.requestId))throw Error('Original personal receipt differs');
 const result=ErasureResult.strict().parse(JSON.parse(row.result_json));
 if(result.requestId!==entry.requestId||result.target!==entry.target||entry.target==='music'&&result.status!=='completed')throw Error('Original personal result differs');
 const proof=db.prepare('SELECT identity_digest FROM group_original_erasure_receipt_sources WHERE request_id=? AND group_id=? AND source_id=?').get(entry.requestId,entry.groupId,entry.sourceId) as {identity_digest:string}|undefined;
 if(proof?.identity_digest!==originalErasureReceiptDigest(source,row))throw Error('Original personal receipt source differs');
 if(entry.target!=='account'&&entry.profileId){
  if(!db.prepare('SELECT 1 FROM music_profiles WHERE group_id=? AND id=? AND erased_at IS NOT NULL AND user_id IS NULL').get(entry.groupId,entry.profileId))throw Error('Original personal profile tombstone is missing');
  for(const table of ['music_legacy_profiles','music_profile_fields','music_profile_contacts','music_selections','music_shouts','music_shout_authors'])if(db.prepare('SELECT 1 FROM '+table+' WHERE group_id=? AND profile_id=?').get(entry.groupId,entry.profileId))throw Error('Original personal profile data was restored');
 }
 if(entry.target!=='music'){
  const account=db.prepare('SELECT user_id,signature,intent_digest FROM account_erasure_authorities WHERE request_id=?').get(entry.requestId) as {user_id:string;signature:string;intent_digest:string}|undefined;
  if(account?.user_id!==entry.userId||account.signature!==entry.signature||account.intent_digest!==hash(JSON.stringify(entry)))throw Error('Original account authority differs');
  const user=db.prepare('SELECT nickname FROM users WHERE id=?').get(entry.userId) as {nickname:string}|undefined,closure=db.prepare('SELECT status FROM privacy_requests WHERE user_id=?').get(entry.userId) as {status:string}|undefined;
  if(user&&(user.nickname!=='已注销用户'||closure?.status!==result.status)||!user&&result.status!=='completed')throw Error('Original account closure differs');
  for(const table of ['browser_sessions','browser_accounts','external_identities','external_profiles','qq_accounts','qq_attempts','login_attempts','privacy_consents','user_payment_codes','notifications','request_results','device_links','admin_user_metadata','unified_privacy_consents','unified_privacy_receipts','group_member_profiles','group_member_profile_history','group_onboarding_progress','personal_song_libraries','anime_preferences','anime_song_skills','anime_sharing','time_poll_votes','time_poll_ballots','event_access'])if(db.prepare('SELECT 1 FROM '+table+' WHERE user_id=? LIMIT 1').get(entry.userId))throw Error('Original closed-account private data was restored');
  if(db.prepare("SELECT 1 FROM group_memberships WHERE user_id=? AND status!='left'").get(entry.userId)||db.prepare('SELECT 1 FROM music_profiles WHERE user_id=?').get(entry.userId))throw Error('Original closed-account qualification was restored');
  if(db.prepare('SELECT 1 FROM platform_roles WHERE user_id=? AND active=1').get(entry.userId)||db.prepare('SELECT 1 FROM user_admin_roles WHERE user_id=? AND is_admin=1').get(entry.userId))throw Error('Original closed-account role was restored');
  if(hasActivityPlans(db)){
   for(const table of ['activity_plan_answers','activity_plan_notices'])if(db.prepare('SELECT 1 FROM '+table+' WHERE user_id=? LIMIT 1').get(entry.userId))throw Error('Original closed-account survey data was restored');
   if(db.prepare('SELECT 1 FROM activity_plans WHERE owner_id=? AND closed_at IS NULL AND event_id IS NULL').get(entry.userId))throw Error('Original closed-account survey was reopened');
  }
 }
 return result;
}
