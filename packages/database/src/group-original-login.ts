import {createHash} from 'node:crypto';
import type {DB} from './index';
import {PRIVACY_VERSION} from '@qgroup/contracts';

type Attempt={id:string;token_hash:string;user_id:string|null;provider:string;app_id:string;mode:string;expires_at:string;created_at:string;return_path:string;privacy_version:string};
export function originalLoginIdentity(attempt:Attempt){
 return createHash('sha256').update(JSON.stringify([attempt.id,attempt.token_hash,attempt.user_id,attempt.provider,attempt.app_id,attempt.mode,attempt.expires_at,attempt.created_at,attempt.return_path,attempt.privacy_version])).digest('hex');
}
/** Called only by offline migration or the original QQ start transaction. */
export function recordOriginalLogin(db:DB,attemptId:string,groupId:string){
 const source=db.prepare("SELECT b.source_id FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2' AND b.group_id=?").get(groupId) as {source_id:string}|undefined;
 const attempt=db.prepare("SELECT * FROM login_attempts WHERE id=? AND provider='qq'").get(attemptId) as Attempt|undefined;
 if(!source||!attempt)throw Error('Missing original login source');
 db.prepare('INSERT INTO group_original_login_sources VALUES(?,?,?,?)').run(attemptId,source.source_id,groupId,originalLoginIdentity(attempt));
}
/** Preserve only valid device-bound attempts from the fixed single-group source. */
export function retainOriginalLogins(db:DB,groupId:string,time:Date){
 const rows=db.prepare("SELECT * FROM login_attempts WHERE provider='qq' AND status IN ('pending','verified') AND expires_at>? ORDER BY rowid").all(time.toISOString()) as Attempt[];
 let retained=0;
 for(const row of rows){
  if(!/^[a-f0-9]{64}$/.test(row.id)||!/^[a-f0-9]{64}$/.test(row.token_hash)||!['login','bind'].includes(row.mode)||row.privacy_version!==PRIVACY_VERSION)continue;
  const account=db.prepare('SELECT s.user_id FROM browser_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').get(row.token_hash) as {user_id:string}|undefined;
  if(account?account.user_id!==row.user_id:row.user_id!==null||!db.prepare('SELECT 1 FROM visitor_sessions WHERE token_hash=? AND expires_at>?').get(row.token_hash,time.toISOString()))continue;
  if(row.mode==='bind'&&!account)continue;
  recordOriginalLogin(db,row.id,groupId);retained++;
 }
 return {examined:rows.length,retained};
}
