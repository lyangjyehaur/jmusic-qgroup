import type {DB,GroupContext} from '@qgroup/database';
import {withGroupTransaction} from '@qgroup/database';
import {hash} from './security';
import {requireContextAdmin} from './group-security';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';

function requireProfileAuthority(db:DB,context:GroupContext,profileId:string){
 if(context.authority==='erasure'&&db.prepare("SELECT 1 FROM group_erasure_resources WHERE group_id=? AND request_id=? AND table_name='music_profiles' AND resource_id=?").get(context.groupId,context.receiptId,profileId))return;
 const row=db.prepare('SELECT user_id FROM music_profiles WHERE group_id=? AND id=?').get(context.groupId,profileId) as {user_id:string|null}|undefined;
 if(context.authority==='account_erasure'&&row?.user_id===context.actorId)return;
 if(context.authority!=='member'||!row||(context.role!=='admin'&&row.user_id!==context.actorId))throw withApiError(new DomainError('PROFILE_NOT_FOUND','成分不存在或已刪除',404));
}

/** Only this source row can update its platform migration map. A recreated row has no proof. */
export function removeGroupMusicIdentity(db:DB,context:GroupContext,tables:readonly string[],legacyKey:string,status='erased',erasedProfileId?:string){
 return withGroupTransaction(db,context,()=>{
  const profile=db.prepare('SELECT profile_id FROM music_legacy_profiles WHERE group_id=? AND legacy_key=?').get(context.groupId,legacyKey) as {profile_id:string}|undefined;
  const recovering=context.authority==='erasure'&&erasedProfileId&&db.prepare('SELECT 1 FROM group_music_profile_sources WHERE group_id=? AND profile_id=? AND legacy_key=?').get(context.groupId,erasedProfileId,legacyKey);
  if(!profile&&!recovering||erasedProfileId&&profile&&profile.profile_id!==erasedProfileId&&!recovering)throw withApiError(new DomainError('PROFILE_NOT_FOUND','成分不存在或已刪除',404));
  requireProfileAuthority(db,context,recovering?erasedProfileId!:profile!.profile_id);
  const rows=db.prepare(`SELECT i.table_name,i.row_number,i.payload_json,x.payload_digest,x.map_target_id,x.map_payload_digest
   FROM music_legacy_identity i LEFT JOIN group_music_identity_sources x ON x.group_id=i.group_id AND x.table_name=i.table_name AND x.row_number=i.row_number
   WHERE i.group_id=? AND json_extract(i.payload_json,'$.qq')=?`).all(context.groupId,legacyKey) as {table_name:string;row_number:number;payload_json:string;payload_digest:string|null;map_target_id:string|null;map_payload_digest:string|null}[];
  for(const row of rows){if(!tables.includes(row.table_name))continue;
   // A recycled QQ key grants no authority over newer identity rows.
   if(recovering&&(!profile||profile.profile_id!==erasedProfileId)&&row.payload_digest!==hash(row.payload_json))continue;
   if(row.payload_digest===hash(row.payload_json))db.prepare(`UPDATE migration_map SET status=? WHERE source='music-identity' AND entity_type=? AND source_id=? AND target_id=? AND payload_digest=?`)
    .run(status,row.table_name,String(row.row_number),row.map_target_id,row.map_payload_digest);
   db.prepare('DELETE FROM music_legacy_identity WHERE group_id=? AND table_name=? AND row_number=?').run(context.groupId,row.table_name,row.row_number);
  }
 },true);
}
export function invalidateGroupMusicClaimProofs(db:DB,context:GroupContext,profileId:string,exceptClaimId=''){
 return withGroupTransaction(db,context,()=>{
  requireProfileAuthority(db,context,profileId);
  const pending=db.prepare('SELECT attempt_id FROM music_claim_intents WHERE group_id=? AND profile_id=? AND id!=?').all(context.groupId,profileId,exceptClaimId) as {attempt_id:string|null}[];
  for(const row of pending)if(row.attempt_id)db.prepare("UPDATE login_attempts SET status='failed',union_id='' WHERE id=? AND status IN('pending','exchanging','verified')").run(row.attempt_id);
  db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND profile_id=? AND id!=?').run(context.groupId,profileId,exceptClaimId);
  const legacy=db.prepare('SELECT legacy_key FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(context.groupId,profileId) as {legacy_key:string}|undefined;
  if(legacy)removeGroupMusicIdentity(db,context,['sessions','entry_intents'],legacy.legacy_key);
 },true);
}
/** Runs with the ownership write; changing group B never retires group A proofs or responses. */
export function invalidateGroupMusicOwnership(db:DB,context:GroupContext,profileId:string,userIds:readonly(string|null)[],exceptClaimId=''){
 return withGroupTransaction(db,context,()=>{
  requireProfileAuthority(db,context,profileId);
  if(context.authority!=='erasure'&&context.role!=='admin'&&userIds.some(id=>id!==null&&id!==context.actorId))throw withApiError(new DomainError('PROFILE_NOT_FOUND','成分不存在或已刪除',404));
  invalidateGroupMusicClaimProofs(db,context,profileId,exceptClaimId);
  for(const userId of new Set(userIds.filter((id):id is string=>!!id))){
   db.prepare('INSERT INTO music_account_epochs(group_id,user_id,epoch) VALUES(?,?,1) ON CONFLICT(group_id,user_id) DO UPDATE SET epoch=epoch+1').run(context.groupId,userId);
   const pending=db.prepare('SELECT attempt_id FROM music_claim_intents WHERE group_id=? AND target_user_id=? AND id!=?').all(context.groupId,userId,exceptClaimId) as {attempt_id:string|null}[];
   for(const row of pending)if(row.attempt_id)db.prepare("UPDATE login_attempts SET status='failed',union_id='' WHERE id=? AND status IN('pending','exchanging','verified')").run(row.attempt_id);
   db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND target_user_id=? AND id!=?').run(context.groupId,userId,exceptClaimId);
  }
  db.prepare(`UPDATE group_request_results SET response_status=410,response_json=? WHERE group_id=? AND (user_id,request_key) IN
   (SELECT user_id,request_key FROM music_profile_receipts WHERE group_id=? AND profile_id=?)`)
   .run(JSON.stringify({code:'PROFILE_REASSIGNED',message:'成分關聯已變更，請核對目前成分；原操作不會重新保存'}),context.groupId,context.groupId,profileId);
 },true);
}

export function supersedeGroupMusicOwnership(db:DB,context:GroupContext,legacyKey:string){
 requireContextAdmin(context);removeGroupMusicIdentity(db,context,['links','prelinks','link_overrides'],legacyKey,'ownership_superseded');
}
