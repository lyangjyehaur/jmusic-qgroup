import {createHash} from 'node:crypto';
import type {DB} from './index';

type Intent={id:string;current_token_hash:string;target_user_id:string|null;profile_id:string;profile_revision:number;pin_proof:string;music_epoch:number|null;stage:string};
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');

/** One-time schema 19 handoff. Never creates or refreshes a runtime authority. */
export function retainOriginalMusicClaimAuthorities(db:DB,groupId:string,time:Date){
 if(!db.prepare("SELECT 1 FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2' AND b.group_id=?").get(groupId))throw Error('Missing original claim source');
 const rows=db.prepare('SELECT * FROM music_claim_intents WHERE group_id=? ORDER BY rowid').all(groupId) as (Intent&{expires_at:string})[];
 let retained=0;
 for(const row of rows){
  if(!/^[a-f0-9]{64}$/.test(row.current_token_hash))continue;
  const account=db.prepare('SELECT s.user_id FROM browser_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').get(row.current_token_hash) as {user_id:string}|undefined;
  if(account?account.user_id!==row.target_user_id:row.target_user_id!==null||!db.prepare('SELECT 1 FROM visitor_sessions WHERE token_hash=? AND expires_at>?').get(row.current_token_hash,time.toISOString()))continue;
  const profile=db.prepare(`SELECT p.user_id,p.revision,l.pin_hash FROM music_profiles p JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id
   WHERE p.group_id=? AND p.id=? AND p.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM music_documents d WHERE d.group_id=p.group_id AND d.kind='profile_retirement' AND json_extract(d.payload_json,'$.profileId')=p.id)`).get(groupId,row.profile_id) as {user_id:string|null;revision:number;pin_hash:string}|undefined;
  if(!profile)continue;
  if(row.stage==='completed'){
   if(!account||profile.user_id!==account.user_id||!db.prepare(`SELECT 1 FROM music_profile_audit WHERE group_id=? AND profile_id=? AND actor_id=? AND revision=?
    AND json_extract(before_json,'$.action')='legacy_claim' AND json_extract(before_json,'$.userId') IS NULL AND json_extract(after_json,'$.action')='legacy_claim' AND json_extract(after_json,'$.userId')=?`).get(groupId,row.profile_id,account.user_id,row.profile_revision+1,account.user_id))continue;
  }else{
   if(!['pending','authorized'].includes(row.stage)||row.expires_at<=time.toISOString()||profile.user_id||profile.revision!==row.profile_revision||!/^[a-f0-9]{64}$/.test(profile.pin_hash)||hash('music-claim-pin:'+profile.pin_hash)!==row.pin_proof)continue;
   if(account){
    const epoch=(db.prepare('SELECT epoch FROM music_account_epochs WHERE group_id=? AND user_id=?').get(groupId,account.user_id) as {epoch:number}|undefined)?.epoch??0;
    if(epoch!==row.music_epoch||db.prepare('SELECT 1 FROM music_profiles WHERE group_id=? AND user_id=? AND erased_at IS NULL').get(groupId,account.user_id))continue;
   }
  }
  const member=account?db.prepare("SELECT role,revision FROM group_memberships WHERE group_id=? AND user_id=? AND status='active'").get(groupId,account.user_id) as {role:string;revision:number}|undefined:undefined;
  if(account&&!member)continue;
  db.prepare('INSERT INTO group_music_claim_authorities VALUES(?,?,1,1,?,?,?,?)').run(groupId,row.id,member?'member':'admission',member?.revision??1,account?.user_id??'visitor:'+row.current_token_hash,member?.role??'reader');
  retained++;
 }
 return {examined:rows.length,retained};
}
