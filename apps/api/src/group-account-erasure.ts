import {randomBytes} from 'node:crypto';
import {assertGroupSchema,requireAccountClosureGroup,withGroupTransaction,eraseActivityPlanAccount,hasActivityPlans,type DB,type GroupContext} from '@qgroup/database';
import {AccountPrivacySummary} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {hash} from './security';
import {withApiError} from './error-display';
import {invalidateGroupMusicOwnership} from './group-music-ownership';
import {sharedRecords} from './privacy';
import {accountErasureMarker,type AccountIntent} from './group-erasure-journal';
import {retainOriginalPrivacyRequest} from '../../../packages/database/src/group-original-privacy-source';

/** Own-account summaries expose only ownership identifiers and aggregate active work. */
export function accountPrivacyScope(db:DB,userId:string){
 assertGroupSchema(db);
 if(!db.prepare('SELECT 1 FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=?)').get(userId,userId))throw withApiError(new DomainError('LOGIN_REQUIRED','請先登入',401));
 const profiles=db.prepare('SELECT p.group_id AS groupId,p.id AS profileId,p.revision AS profileRevision,COALESCE(e.epoch,0) AS musicEpoch FROM music_profiles p LEFT JOIN music_account_epochs e ON e.group_id=p.group_id AND e.user_id=p.user_id WHERE p.user_id=? AND p.erased_at IS NULL ORDER BY p.group_id,p.id').all(userId);
 const activeEvents=(db.prepare("SELECT count(*) n FROM events WHERE owner_id=? AND lifecycle NOT IN ('ended','cancelled') AND status!='deleted' AND archived_at IS NULL").get(userId) as {n:number}).n;
 const activePolls=(db.prepare("SELECT count(*) n FROM time_polls WHERE owner_id=? AND status IN ('open','closed')").get(userId) as {n:number}).n;
 const ownTables=['group_memberships','group_member_profiles','external_identities','external_profiles','user_payment_codes','personal_song_libraries'];
 const plans=hasActivityPlans(db)?db.prepare('SELECT * FROM activity_plans WHERE owner_id=? ORDER BY group_id,id').all(userId):[];
 const revision=hash(JSON.stringify([userId,profiles,activeEvents,activePolls,...ownTables.map(table=>db.prepare('SELECT * FROM '+table+' WHERE user_id=? ORDER BY rowid').all(userId)),...(plans.length?[plans]:[])]));
 return AccountPrivacySummary.parse({revision,musicProfiles:profiles,activeEvents,activePolls});
}
function detachIdentity(db:DB,c:GroupContext){
 if(c.authority!=='account_erasure')throw Error('Own-account closure authority required');
 const rows=db.prepare(`SELECT i.table_name,i.row_number,i.payload_json,x.payload_digest,x.map_target_id,x.map_payload_digest FROM music_legacy_identity i
 LEFT JOIN group_music_identity_sources x ON x.group_id=i.group_id AND x.table_name=i.table_name AND x.row_number=i.row_number WHERE i.group_id=?`).all(c.groupId) as {table_name:string;row_number:number;payload_json:string;payload_digest:string|null;map_target_id:string|null;map_payload_digest:string|null}[];
 const ownKeys=new Set<string>();
 for(const row of rows){const raw=JSON.parse(row.payload_json);if(['links','prelinks','link_overrides'].includes(row.table_name)&&raw.user_id===c.actorId&&typeof raw.qq==='string')ownKeys.add(raw.qq);}
 for(const row of db.prepare('SELECT l.legacy_key FROM music_legacy_profiles l JOIN music_profiles p ON p.group_id=l.group_id AND p.id=l.profile_id WHERE p.group_id=? AND p.user_id=?').all(c.groupId,c.actorId) as {legacy_key:string}[])ownKeys.add(row.legacy_key);
 for(const row of rows){const raw=JSON.parse(row.payload_json),frozen=row.payload_digest===hash(row.payload_json);
  const mark=(status:string)=>{if(frozen)db.prepare("UPDATE migration_map SET status=? WHERE source='music-identity' AND entity_type=? AND source_id=? AND target_id=? AND payload_digest=?").run(status,row.table_name,String(row.row_number),row.map_target_id,row.map_payload_digest);};
  if(row.table_name==='native_profiles'){
   const payload=typeof raw.payload==='string'?JSON.parse(raw.payload):null;
   if(payload?.boardUserId===c.actorId){mark('erasure_redacted');payload.boardUserId='';raw.payload=JSON.stringify(payload);db.prepare('UPDATE music_legacy_identity SET payload_json=? WHERE group_id=? AND table_name=? AND row_number=?').run(JSON.stringify(raw),c.groupId,row.table_name,row.row_number);}continue;
  }
  let remove=['links','prelinks','link_overrides','entry_intents'].includes(row.table_name)&&(raw.user_id===c.actorId||raw.target_user_id===c.actorId);
  if(['sessions','entry_intents'].includes(row.table_name)&&ownKeys.has(raw.qq)){
   const owner=db.prepare('SELECT p.user_id FROM music_legacy_profiles l JOIN music_profiles p ON p.group_id=l.group_id AND p.id=l.profile_id WHERE l.group_id=? AND l.legacy_key=?').get(c.groupId,raw.qq) as {user_id:string|null}|undefined;
   if(owner?.user_id===c.actorId||frozen)remove=true;
  }
  if(remove){mark('erased');db.prepare('DELETE FROM music_legacy_identity WHERE group_id=? AND table_name=? AND row_number=?').run(c.groupId,row.table_name,row.row_number);}
 }
 const documents=db.prepare("SELECT d.position,d.payload_json,x.profile_id,x.map_target_id,x.map_payload_digest,x.legacy_key FROM music_documents d LEFT JOIN group_music_profile_sources x ON x.group_id=d.group_id AND x.profile_id=json_extract(d.payload_json,'$.profileId') WHERE d.group_id=? AND d.kind='profile_source' AND json_extract(d.payload_json,'$.member.boardUserId')=?").all(c.groupId,c.actorId) as {position:number;payload_json:string;profile_id:string|null;map_target_id:string|null;map_payload_digest:string|null;legacy_key:string|null}[];
 for(const row of documents){if(row.profile_id)db.prepare("UPDATE migration_map SET status='erasure_redacted' WHERE source='music' AND entity_type='profile' AND source_id=? AND target_id=? AND payload_digest=? AND status!='erased'").run(row.legacy_key,row.map_target_id,row.map_payload_digest);db.prepare("UPDATE music_documents SET payload_json=json_set(payload_json,'$.member.boardUserId','') WHERE group_id=? AND kind='profile_source' AND position=?").run(c.groupId,row.position);}
}
/** Runs only after a durable global intent has established body-free closure authority. */
export function closeGroupAccount(db:DB,entry:AccountIntent){
 assertGroupSchema(db);
 eraseActivityPlanAccount(db,entry.userId,entry.createdAt);
 const user=db.prepare('SELECT nickname FROM users WHERE id=?').get(entry.userId) as {nickname:string}|undefined;if(!user)db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(entry.userId,randomBytes(32).toString('hex'),'已注销用户',entry.createdAt);
 const groups=db.prepare('SELECT id FROM groups ORDER BY id').all() as {id:string}[];
 for(const group of groups){const context=requireAccountClosureGroup(db,group.id,entry.requestId,entry.signature);withGroupTransaction(db,context,()=>{
  const profiles=db.prepare('SELECT id FROM music_profiles WHERE group_id=? AND user_id=? AND erased_at IS NULL').all(group.id,entry.userId) as {id:string}[];
  for(const profile of profiles)invalidateGroupMusicOwnership(db,context,profile.id,[entry.userId]);
  detachIdentity(db,context);
  db.prepare("UPDATE music_legacy_profiles SET ownership_source='closed_account' WHERE group_id=? AND profile_id IN(SELECT id FROM music_profiles WHERE group_id=? AND user_id=?)").run(group.id,group.id,entry.userId);
  db.prepare('UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND user_id=?').run(group.id,entry.userId);
  db.prepare("UPDATE time_polls SET vote_revision=vote_revision+1 WHERE group_id=? AND status IN ('open','closed') AND id IN(SELECT poll_id FROM time_poll_ballots WHERE group_id=? AND user_id=?)").run(group.id,group.id,entry.userId);
  for(const table of ['time_poll_votes','time_poll_ballots','anime_preferences','anime_song_skills','anime_sharing','notifications','event_access','admin_user_metadata'])db.prepare('DELETE FROM '+table+' WHERE group_id=? AND user_id=?').run(group.id,entry.userId);
  db.prepare('UPDATE anime_entries SET creator_id=NULL WHERE group_id=? AND creator_id=?').run(group.id,entry.userId);
  db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND target_user_id=?').run(group.id,entry.userId);
  db.prepare('UPDATE group_request_results SET response_status=410,response_json=? WHERE group_id=? AND user_id=?').run(JSON.stringify({code:'ACCOUNT_CLOSED',message:'帳號已註銷，原操作不會重新執行'}),group.id,entry.userId);
 },true);}
 db.prepare('DELETE FROM personal_song_libraries WHERE user_id=?').run(entry.userId);
 db.prepare(`DELETE FROM login_attempts WHERE provider='qq' AND EXISTS(SELECT 1 FROM external_identities x WHERE x.user_id=? AND x.provider='qq'
  AND x.client_id=login_attempts.app_id AND x.subject=login_attempts.openid)`).run(entry.userId);
 for(const row of db.prepare('SELECT token_hash FROM browser_sessions WHERE user_id=?').all(entry.userId) as {token_hash:string}[]){
  db.prepare('DELETE FROM music_claim_intents WHERE current_token_hash=?').run(row.token_hash);
  for(const table of ['login_attempts','auth_requests','browser_accounts','browser_sessions','visitor_sessions'])db.prepare('DELETE FROM '+table+' WHERE token_hash=?').run(row.token_hash);
 }
 for(const table of ['browser_accounts','external_profiles','external_identities','qq_accounts','qq_attempts','login_attempts','privacy_consents','user_payment_codes','request_results','device_links'])db.prepare('DELETE FROM '+table+' WHERE user_id=?').run(entry.userId);
 db.exec(`DELETE FROM image_assets WHERE NOT EXISTS(SELECT 1 FROM user_payment_codes WHERE digest=image_assets.digest)
  AND NOT EXISTS(SELECT 1 FROM settlement_code_images WHERE digest=image_assets.digest) AND NOT EXISTS(SELECT 1 FROM settlement_receipt_images WHERE digest=image_assets.digest)`);
 db.prepare('UPDATE user_admin_roles SET is_admin=0,revision=revision+1,updated_at=? WHERE user_id=? AND is_admin=1').run(entry.createdAt,entry.userId);
 const existing=db.prepare('SELECT status FROM privacy_requests WHERE user_id=?').get(entry.userId) as {status:'completed'|'shared_review'}|undefined;
 if(!existing||user?.nickname!=='已注销用户')db.prepare("UPDATE users SET nickname='已注销用户',token_hash=? WHERE id=?").run(randomBytes(32).toString('hex'),entry.userId);
 const status=existing?.status??(Object.keys(sharedRecords(db,entry.userId)).length?'shared_review':'completed');
 if(!existing)db.prepare('INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES(?,?,?,?,?)').run(accountErasureMarker(entry),entry.userId,status,entry.createdAt,entry.createdAt);
 const request=db.prepare('SELECT id FROM privacy_requests WHERE user_id=?').get(entry.userId) as {id:string};retainOriginalPrivacyRequest(db,request.id);
 // Reconciliation can restore private records into an already closed account.
 db.prepare(`INSERT INTO group_membership_history(group_id,user_id,revision,actor_ref,before_json,after_json,created_at)
  SELECT group_id,user_id,revision+1,?,json_object('role',role,'status',status,'revision',revision),json_object('role',role,'status','left','revision',revision+1),?
  FROM group_memberships WHERE user_id=? AND status!='left'`).run('privacy:'+accountErasureMarker(entry),entry.createdAt,entry.userId);
 db.prepare("UPDATE group_memberships SET status='left',revision=revision+1,updated_at=? WHERE user_id=? AND status!='left'").run(entry.createdAt,entry.userId);
 for(const table of ['group_member_profile_history','group_member_profiles','group_onboarding_progress','unified_privacy_receipts','unified_privacy_consents'])db.prepare('DELETE FROM '+table+' WHERE user_id=?').run(entry.userId);
 db.prepare('UPDATE platform_roles SET active=0,revision=revision+1,updated_at=? WHERE user_id=? AND active=1').run(entry.createdAt,entry.userId);
 db.prepare('DELETE FROM activity_song_replies WHERE attendee_id IN(SELECT id FROM attendees WHERE user_id=? OR (user_id IS NULL AND manager_id=?))').run(entry.userId,entry.userId);
 db.prepare('UPDATE activity_songs SET submitted_by=NULL WHERE submitted_by=?').run(entry.userId);
 return status;
}
