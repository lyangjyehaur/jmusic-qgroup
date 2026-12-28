import {assertOfflineLegacyImage} from './offline-legacy-image';
import { withApiError } from './error-display';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { assertDatabaseUsable,assertUnscopedStorage,eraseLegacyProfile, detachLegacyAccount, removeMusicShout, type DB } from '@qgroup/database';
import { AdminMusicErasureResult, EraseData, ErasureProof, type ErasureResult } from '@qgroup/contracts';
import { z } from 'zod';
import { DomainError } from '@qgroup/domain';
import { getProfile } from './repositories';
import type { Security } from './security';
import { hash } from './security';
import { erasureJournal, erasureRequestId, type ErasureJournal, type ErasureIntent, type StoredIntent } from './erasure-journal';
import { prunePrivateImages } from './privacy-assets';
import { clearMusicClaims } from './music-claim-state';
import { retainMusicSelectionLocks } from './music-entry-locks';
import { invalidateMusicOwnership } from './music-ownership';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalPrivacySummary} from './group-original-privacy';

type Result = z.infer<typeof ErasureResult>;
export const sharedChecks: Readonly<Record<string, readonly string[]>> = {
  appearance_actions: ['actor_id'],
  music_catalog_actions: ['actor_id'],
  events: ['owner_id'], registrations: ['user_id'], roster_parties: ['manager_id'], attendees: ['user_id', 'manager_id'],
  event_audit: ['actor_id'], attendee_consents: ['actor_id'], event_roles: ['user_id'], management_invitations: ['recipient_id', 'initiator_id', 'accepted_by'],
  settlement_history: ['actor_id'], finance_reports: ['reporter_id'], finance_report_actions: ['actor_id'], finance_entries: ['actor_id'],
  attendee_claims: ['issuer_id', 'requester_id'], attendee_payment_origins: ['payer_user_id'], time_polls: ['owner_id'], time_poll_history: ['actor_id'],
  // New account/music audit may also contain historical names and ownership. Do not claim these were erased.
  account_audit: ['user_id'], admin_role_history: ['user_id'], music_profile_audit: ['actor_id'], music_contact_history: ['actor_id'], music_field_history: ['actor_id'], bot_outbox: ['recipient_user_id'],
};
export function sharedRecords(db: DB, userId: string) {
  const retained = Object.fromEntries(Object.entries(sharedChecks).flatMap(([table, columns]) => {
    const count = (db.prepare(`SELECT count(*) n FROM ${table} WHERE ${columns.map(column => `${column}=?`).join(' OR ')}`).get(...columns.map(() => userId)) as { n: number }).n;
    return count ? [[table, count]] : [];
  }));
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='activity_plans'").get()){
    const count=(db.prepare('SELECT count(*) n FROM activity_plans WHERE owner_id=?').get(userId) as {n:number}).n;
    if(count)retained.activity_plans=count;
  }
  const legacyHistory = (db.prepare("SELECT count(*) n FROM music_legacy_identity WHERE table_name='link_audit' AND (json_extract(payload_json,'$.before_user_id')=? OR json_extract(payload_json,'$.after_user_id')=? OR json_extract(payload_json,'$.actor')=?)").get(userId, userId, 'account:' + userId) as { n: number }).n;
  if (legacyHistory) retained.music_ownership_history = legacyHistory;
  const ownershipHistory = (db.prepare("SELECT count(*) n FROM music_ownership_history WHERE before_user_id=? OR after_user_id=? OR actor_ref=?").get(userId, userId, 'account:' + userId) as { n: number }).n;
  if (ownershipHistory) retained.music_ownership_history = (retained.music_ownership_history ?? 0) + ownershipHistory;
  const pinHistory = (db.prepare('SELECT count(*) n FROM music_pin_history WHERE user_id=? OR actor_ref=?').get(userId, 'account:' + userId) as { n: number }).n;
  if (pinHistory) retained.music_pin_history = pinHistory;
  return retained;
}
function activeWork(db: DB, userId: string) {
  const activeEvents = (db.prepare("SELECT count(*) n FROM events WHERE owner_id=? AND lifecycle NOT IN ('ended','cancelled') AND status!='deleted' AND archived_at IS NULL").get(userId) as { n: number }).n;
  const activePolls = (db.prepare("SELECT count(*) n FROM time_polls WHERE owner_id=? AND status IN ('open','closed')").get(userId) as { n: number }).n;
  return { activeEvents, activePolls };
}
export function replayMusicErasure(db: DB, profileId: string, userId: string | null, createdAt: string) {
  assertUnscopedStorage(db);
  const current = db.prepare('SELECT user_id FROM music_profiles WHERE id=?').get(profileId) as {user_id:string|null}|undefined;
  const owners = [...new Set([userId,current?.user_id].filter((id):id is string=>!!id&&!!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)))];
  retainMusicSelectionLocks(db,profileId);
  invalidateMusicOwnership(db,profileId,owners);
  // Keep an ID-only tombstone, including when replay precedes an older profile snapshot.
  db.prepare(`INSERT INTO music_profiles(id,user_id,revision,updated_at,erased_at) VALUES(?,NULL,0,?,?)
    ON CONFLICT(id) DO UPDATE SET user_id=NULL,erased_at=excluded.erased_at`).run(profileId, createdAt, createdAt);
  eraseLegacyProfile(db, profileId, createdAt);
  db.prepare('DELETE FROM music_claim_intents WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_profile_contacts WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_contact_history WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_ownership_history WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_pin_history WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_field_history WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_profile_fields WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_selections WHERE profile_id=?').run(profileId);
  db.prepare('DELETE FROM music_profile_audit WHERE profile_id=?').run(profileId);
  db.prepare(`UPDATE request_results SET response_status=410,response_json=? WHERE (user_id,request_key) IN
    (SELECT user_id,request_key FROM music_profile_receipts WHERE profile_id=?)`).run(JSON.stringify({ code: 'PROFILE_ERASED', message: '這份成分已刪除，原保存操作不會重建資料' }), profileId);
}
function closeAccount(db: DB, userId: string, requestId: string, createdAt: string): Result['status'] {
  if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(userId)) return 'completed';
  // Replayed closures must erase private repertoires even when the closure already exists.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_song_libraries'").get()) db.prepare('DELETE FROM personal_song_libraries WHERE user_id=?').run(userId);
  // Replayed closures also remove anime records restored from an older business snapshot.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='anime_entries'").get()) {
    for (const table of ['anime_preferences', 'anime_song_skills', 'anime_sharing']) db.prepare('DELETE FROM ' + table + ' WHERE user_id=?').run(userId);
    db.prepare('UPDATE anime_entries SET creator_id=NULL WHERE creator_id=?').run(userId);
  }
  const existing = db.prepare('SELECT status FROM privacy_requests WHERE user_id=?').get(userId) as { status: Result['status'] } | undefined;
  if (existing) return existing.status === 'completed' ? 'completed' : 'shared_review';
  const role = db.prepare('SELECT revision FROM user_admin_roles WHERE user_id=? AND is_admin=1').get(userId) as { revision: number } | undefined;
  if (role) {
    db.prepare('UPDATE user_admin_roles SET is_admin=0,revision=revision+1,updated_at=? WHERE user_id=?').run(createdAt, userId);
    db.prepare("INSERT INTO admin_role_history(user_id,actor_ref,before_value,after_value,revision,created_at) VALUES(?,'account_closure',1,0,?,?)").run(userId, role.revision + 1, createdAt);
  }
  db.prepare("UPDATE time_polls SET vote_revision=vote_revision+1 WHERE status IN ('open','closed') AND id IN (SELECT poll_id FROM time_poll_ballots WHERE user_id=?)").run(userId);
  db.prepare('DELETE FROM time_poll_votes WHERE user_id=?').run(userId);
  db.prepare('DELETE FROM time_poll_ballots WHERE user_id=?').run(userId);
  db.prepare(`DELETE FROM login_attempts WHERE provider='qq' AND EXISTS(SELECT 1 FROM external_identities x WHERE x.user_id=? AND x.provider='qq'
    AND x.client_id=login_attempts.app_id AND x.subject=login_attempts.openid)`).run(userId);
  const sessions = db.prepare('SELECT token_hash FROM browser_sessions WHERE user_id=?').all(userId) as { token_hash: string }[];
  for (const { token_hash: token } of sessions) {
    clearMusicClaims(db, token);
    for (const table of ['login_attempts', 'auth_requests', 'browser_accounts', 'browser_sessions', 'visitor_sessions']) db.prepare(`DELETE FROM ${table} WHERE token_hash=?`).run(token);
  }
  db.prepare('DELETE FROM browser_accounts WHERE user_id=?').run(userId);
  for (const table of ['external_profiles', 'external_identities', 'qq_accounts', 'qq_attempts', 'login_attempts', 'privacy_consents', 'user_payment_codes', 'notifications', 'request_results', 'device_links', 'admin_user_metadata']) db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(userId);
  db.exec(`DELETE FROM image_assets WHERE NOT EXISTS(SELECT 1 FROM user_payment_codes WHERE digest=image_assets.digest)
    AND NOT EXISTS(SELECT 1 FROM settlement_code_images WHERE digest=image_assets.digest)
    AND NOT EXISTS(SELECT 1 FROM settlement_receipt_images WHERE digest=image_assets.digest)`);
  db.prepare('DELETE FROM event_access WHERE user_id=?').run(userId);
  db.prepare('DELETE FROM music_claim_intents WHERE target_user_id=?').run(userId);
  db.prepare("UPDATE music_legacy_profiles SET ownership_source='closed_account' WHERE profile_id IN (SELECT id FROM music_profiles WHERE user_id=?)").run(userId);
  db.prepare('UPDATE music_profiles SET user_id=NULL WHERE user_id=?').run(userId);
  db.prepare("UPDATE users SET nickname='已注销用户',token_hash=? WHERE id=?").run(randomBytes(32).toString('hex'), userId);
  detachLegacyAccount(db, userId);
  const status = Object.keys(sharedRecords(db, userId)).length ? 'shared_review' : 'completed';
  db.prepare('INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES(?,?,?,?,?)').run(requestId, userId, status, createdAt, createdAt);
  return status;
}
export function createPrivacy(db: DB, journal: ErasureJournal = erasureJournal(db)) {
  assertDatabaseUsable(db);
  return createPrivacyState(db,journal);
}
/** Only apply an existing ledger to a disposable legacy memory image. This
 * never returns a service, submits intents, or alters the activation fence. */
export function replayOfflinePrivacy(db:DB,journal:ErasureJournal){
  assertOfflineLegacyImage(db);
  createPrivacyState(db,{read:()=>journal.read(),append(){throw Error('Offline privacy replay cannot submit new intents');}});
}
function createPrivacyState(db:DB,journal:ErasureJournal){
  let recoveryRequired = false;
  let journalFailed = false;
  function apply(entry: StoredIntent) {
    const legacy = 'user_id' in entry;
    const requestId = erasureRequestId(entry);
    if (db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(requestId)) {
      if (!legacy&&entry.version!==3) {
        const receipt = db.prepare('SELECT signature,secret_hash FROM privacy_receipts WHERE request_id=?').get(requestId) as { signature: string; secret_hash: string } | undefined;
        if (receipt?.signature !== entry.signature || receipt.secret_hash !== entry.secretHash) throw new Error('Conflicting erasure journal intent');
      }
      return;
    }
    if(!legacy&&entry.version===3){
      const mapping=db.prepare("SELECT target_id FROM migration_map WHERE source='music' AND entity_type='profile' AND source_id=?").get(entry.legacyKey) as {target_id:string}|undefined;
      const aliases=db.prepare("SELECT legacy_key AS key FROM music_legacy_profiles WHERE profile_id=? UNION SELECT source_id AS key FROM migration_map WHERE source='music' AND entity_type='profile' AND target_id=?").all(entry.profileId,entry.profileId) as {key:string}[];
      if(mapping&&mapping.target_id!==entry.profileId||aliases.some(row=>row.key!==entry.legacyKey))throw Error('Imported original music key binding differs');
      if(!mapping)db.prepare("INSERT INTO migration_map VALUES('music','profile',?,?,?,?,'erased')").run(entry.legacyKey,entry.profileId,entry.origin.recordSha256,hash(JSON.stringify(entry)));
      replayMusicErasure(db,entry.profileId,null,entry.createdAt);
      db.prepare('INSERT INTO music_legacy_erasures VALUES(?,?) ON CONFLICT(legacy_key) DO UPDATE SET erased_at_json=excluded.erased_at_json').run(entry.legacyKey,entry.originalErasedAtJson);
      db.prepare('INSERT INTO erasure_applied VALUES(?)').run(entry.markerId);return;
    }
    if (!legacy && entry.version === 2) {
      for (const profile of entry.profiles) replayMusicErasure(db,profile.id,profile.userId,entry.createdAt);
      if(entry.command==='reset_music'){
        // Match the effective service's administration.erase(reset=True), including unlinked history.
        for(const {id} of db.prepare('SELECT id FROM music_shouts').all() as {id:string}[])removeMusicShout(db,id,'deleted');
        db.prepare("UPDATE migration_map SET status='deleted' WHERE source='music' AND entity_type IN ('shouts','shoutHistory','trend')").run();
        db.prepare("DELETE FROM music_documents WHERE kind IN ('shouts','shoutHistory','trend','trend_sample')").run();
        db.prepare('DELETE FROM music_shout_authors').run();
      }
      if(entry.command==='reset_music')for(const id of entry.entries){
        db.prepare("DELETE FROM music_documents WHERE kind IN ('entry_source','entry_names','entry_lock') AND json_extract(payload_json,'$.entryId')=?").run(id);
        db.prepare('DELETE FROM music_selections WHERE entry_id=?').run(id);
        db.prepare('DELETE FROM music_entry_details WHERE entry_id=?').run(id);
        db.prepare('DELETE FROM music_entries WHERE id=?').run(id);
        db.prepare("UPDATE migration_map SET status='deleted' WHERE source='music' AND entity_type='entry' AND target_id=?").run(id);
      }
      const actorId=entry.actorRef.startsWith('account:')?entry.actorRef.slice(8):null;
      db.prepare('INSERT INTO music_catalog_actions(actor_id,actor_ref,command,entry_id,target_id,affected_profiles,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(actorId&&db.prepare('SELECT 1 FROM users WHERE id=?').get(actorId)?actorId:null,entry.actorRef,entry.command,entry.command==='delete_profile'?entry.profiles[0]!.id:'','',entry.profiles.length,entry.createdAt);
      const result=AdminMusicErasureResult.parse({requestId,target:'admin_music',command:entry.command,status:'completed',profiles:entry.profiles.length,entries:entry.entries.length});
      db.prepare('INSERT INTO privacy_receipts VALUES(?,?,?,?)').run(requestId,entry.secretHash,entry.signature,JSON.stringify(result));
      db.prepare('INSERT INTO erasure_applied VALUES(?)').run(requestId);return;
    }
    let status: Result['status'] = 'completed';
    if (!legacy && entry.kind !== 'account' && entry.profileId) replayMusicErasure(db, entry.profileId, entry.userId, entry.createdAt);
    if (legacy || entry.kind !== 'music') status = closeAccount(db, legacy ? entry.user_id : entry.userId, requestId, legacy ? entry.created_at : entry.createdAt);
    if (!legacy) {
      const result: Result = { requestId, target: entry.kind, status };
      db.prepare('INSERT INTO privacy_receipts VALUES(?,?,?,?)').run(requestId, entry.secretHash, entry.signature, JSON.stringify(result));
    }
    db.prepare('INSERT INTO erasure_applied VALUES(?)').run(requestId);
  }
  function recover() {
    if (journalFailed) throw new Error('Erasure journal durability failed; restart and verify the ledger');
    db.transaction(() => { for (const entry of journal.read()) apply(entry); }).immediate();
    prunePrivateImages(db);
    recoveryRequired = false;
  }
  recover(); // Fail closed before any routes are registered or sockets are opened.
  return {
    assertReadable() {
      // Partner reads must fail closed without replaying a pending erasure.
      if (journalFailed || recoveryRequired) throw withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED', '資料刪除仍待恢復，暫停操作；請稍後重試', 503));
      try { journal.assertReadable?.(); } catch { throw withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED', '資料刪除仍待恢復，暫停操作；請稍後重試', 503)); }
    },
    guard() {
      if (journalFailed || recoveryRequired) {
        try { recover(); } catch { throw withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED', '資料刪除仍待恢復，暫停操作；請稍後重試', 503)); }
      }
      try { journal.assertReadable?.(); } catch { throw withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED', '資料刪除仍待恢復，暫停操作；請稍後重試', 503)); }
    },
    receipt(requestId: string, secret: string): Result | z.infer<typeof AdminMusicErasureResult> {
      const row = db.prepare('SELECT secret_hash,result_json FROM privacy_receipts WHERE request_id=?').get(requestId) as { secret_hash: string; result_json: string } | undefined;
      const candidate = Buffer.from(hash(secret), 'hex');
      if (!row || !timingSafeEqual(candidate, Buffer.from(row.secret_hash, 'hex'))) throw withApiError(new DomainError('RECEIPT_NOT_FOUND', '尚未找到此操作的結果；請回原帳號確認後重試', 404));
      return JSON.parse(row.result_json) as Result | z.infer<typeof AdminMusicErasureResult>;
    },
    submit(entry: ErasureIntent) {
      const existing = db.prepare('SELECT signature,secret_hash FROM privacy_receipts WHERE request_id=?').get(entry.requestId) as { signature: string; secret_hash: string } | undefined;
      if (existing) {
        if (existing.signature !== entry.signature || existing.secret_hash !== entry.secretHash) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
        return;
      }
      recoveryRequired = true;
      try { journal.append(entry); } catch (error) { journalFailed = true; throw error; }
      apply(entry);
      // The outer write transaction must commit before clearing the recovery flag.
    },
  };
}
export type PrivacyService = ReturnType<typeof createPrivacy>;
export function registerPrivacySummary(app:FastifyInstance,db:DB,security:Security,original?:OriginalAdministrationBinding){
 const bound=original?{onRequest:original.onRequest}:{};
 app.get('/api/v2/me/privacy',bound,async request=>{const device=security.scopedMember(request);return original?originalPrivacySummary(db,original,request,device.id):{profile:getProfile(db,device.id),...activeWork(db,device.id)};});
}
export function registerPrivacy(app: FastifyInstance, db: DB, security: Security, now: () => Date, privacy: PrivacyService) {
  assertDatabaseUsable(db);
  registerPrivacySummary(app,db,security);
  registerPrivacyReceipt(app,(_request,id,secret)=>privacy.receipt(id,secret));
  registerPrivacyErasureSubmissions(app,db,security,now,{guard:privacy.guard,submit:privacy.submit,receipt:(_request,id,secret)=>privacy.receipt(id,secret)});
}
export function registerPrivacyErasureSubmissions(app:FastifyInstance,db:DB,security:Security,now:()=>Date,privacy:{guard:()=>void;submit:(entry:Extract<ErasureIntent,{version:1}>)=>void;receipt:ErasureReceiptReader},original?:OriginalAdministrationBinding){
  app.post('/api/v2/me/privacy/erase', { ...(original?{onRequest:original.onRequest}:{}),config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async request => {
    const input = EraseData.parse(request.body);
    db.transaction(() => {
      const device = security.memberWrite(request);
      const signature = hash('v2:privacy:' + device.id + ':' + JSON.stringify(input));
      const previous = db.prepare('SELECT signature FROM privacy_receipts WHERE request_id=?').get(input.requestId) as { signature: string } | undefined;
      if (previous) {
        if (previous.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
        return;
      }
      const summary=original?originalPrivacySummary(db,original,request,device.id):undefined;
      const profile = summary?summary.profile:getProfile(db, device.id);
      if ((profile?.id ?? null) !== input.profileId || (profile?.revision ?? 0) !== input.profileRevision) throw withApiError(new DomainError('PROFILE_CHANGED', '成分已變更，請重新讀取並核對刪除範圍', 409));
      if (input.target !== 'account' && !profile) throw withApiError(new DomainError('NO_PROFILE', '目前沒有可刪除的成分', 409));
      if (input.target !== 'music') {
        // Account closure retires the global identity, including work in other
        // groups. The original group profile/revision check stays above it.
        const active = activeWork(db, device.id);
        if (active.activePolls) throw withApiError(new DomainError('ACTIVE_POLLS', '請先定案或取消仍由你管理的時間投票，再關閉帳號', 409));
        if (active.activeEvents) throw withApiError(new DomainError('ACTIVE_EVENTS', '請先轉交、結束或取消仍由你管理的活動，再關閉帳號', 409));
      }
      privacy.submit({ version: 1, kind: input.target, userId: device.id, profileId: input.profileId, requestId: input.requestId, secretHash: hash(input.secret), signature, createdAt: now().toISOString() });
    }).immediate();
    privacy.guard(); // Finish committed image pruning before acknowledging completion.
    return privacy.receipt(request,input.requestId, input.secret);
  });
}
export type ErasureReceiptReader=(request:import('fastify').FastifyRequest,requestId:string,secret:string)=>ReturnType<PrivacyService['receipt']>;
export function registerPrivacyReceipt(app:FastifyInstance,receipt:ErasureReceiptReader,original?:OriginalAdministrationBinding){
 app.post('/api/v2/privacy/receipt',{...(original?{onRequest:original.onRequest}:{}),config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async request=>{
  // The body-only secret proves access even after login revocation.
  const proof=ErasureProof.parse(request.body),result=receipt(request,proof.requestId,proof.secret);
  if(result.target==='admin_music')throw withApiError(new DomainError('RECEIPT_NOT_FOUND','尚未找到此操作的結果',404));
  return result;
 });
}
