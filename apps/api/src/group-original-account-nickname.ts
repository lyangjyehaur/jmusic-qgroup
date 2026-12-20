import { optionalEffect } from './optional-effect';
import {z} from 'zod';
import {AccountProfile,SaveNickname} from '@qgroup/contracts';
import {readGroupAccountProfile,updateGroupNickname,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {DomainError,musicNameKey} from '@qgroup/domain';
import {withApiError} from './error-display';
import {accountProfile} from './account-nickname';
import {normalizeMusicFields} from './music-fields';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {ownGroupMusicFields,groupMusicNameSQL,groupMusicNameJoins,groupMusicProfileActiveSQL} from './group-music-profile-data';
import {groupActivityPeopleSnapshot} from './group-activity-arrangements';
import {readGroupEvent} from './group-activities-repository';
import {originalGroupSource} from './group-original-source';
import {checkGroupLegacyRequest} from './group-legacy-recovery';

type Result=z.infer<typeof AccountProfile>;
type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
function requireOriginal(db:DB,context:GroupContext){
 const source=originalGroupSource(db);if(!source||source.groupId!==context.groupId||context.authority!=='member')throw Error('Original nickname requires original membership');return source;
}
function result(db:DB,context:GroupContext):Result{return {nickname:readGroupAccountProfile(db,context).nickname,revision:accountProfile(db,context.actorId).revision};}

/** The original request key remains global. A frozen legacy digest or an exact
 * paired original/group receipt is required before returning its stored bytes. */
export function readOriginalNicknameReceipt(db:DB,context:GroupContext,origin:NonNullable<ReturnType<typeof originalGroupSource>>,key:string,signature:string,input:z.infer<typeof SaveNickname>){
 return withGroupTransaction(db,context,()=>{
  const source=requireOriginal(db,context);if(source.sourceId!==origin.sourceId||source.sourceDigest!==origin.sourceDigest)throw unavailable();
  const old=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(context.actorId,key) as Receipt|undefined;
  const saved=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as Receipt|undefined;
  if(old&&old.signature!==signature||saved&&saved.signature!==signature)throw conflict();
  if(!old){if(saved)throw unavailable();return undefined;}
  if(old.response_status!==200||saved&&JSON.stringify(saved)!==JSON.stringify(old))throw unavailable();
  const proof=db.prepare('SELECT 1 FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(context.groupId,source.sourceId,context.actorId,key);
  const scope=db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(context.actorId,key) as {scope_kind:string;group_id:string|null}|undefined;
  if(proof){
   // A frozen receipt starts unresolved and is paired once. Its global key may
   // never belong to an account operation or another group, even with a digest.
   if(!scope||saved&&(scope.scope_kind!=='group'||scope.group_id!==context.groupId)||!saved&&scope.scope_kind!=='unresolved')throw unavailable();
   checkGroupLegacyRequest(db,context,{namespace:'rebuild_v2',sourceId:source.sourceId,sourceDigest:source.sourceDigest,requestKey:key,method:'PUT',path:'/api/v2/me/profile',data:input});
  }else if(!saved||scope?.scope_kind!=='group'||scope.group_id!==context.groupId)throw unavailable();
  const raw:unknown=JSON.parse(old.response_json);if(!AccountProfile.strict().safeParse(raw).success)throw unavailable();
  if(!saved){
   db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(context.groupId,old.user_id,key,old.signature,old.response_json,old.response_status,old.created_at);
   const adopted=db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(context.groupId,context.actorId,key);
   if(adopted.changes!==1)throw unavailable();
  }
  return raw as Result;
 },true);
}
export function recordOriginalNicknameReceipt(db:DB,context:GroupContext,key:string,signature:string,value:Result,stamp:string){
 return withGroupTransaction(db,context,()=>{
  requireOriginal(db,context);const json=JSON.stringify(value);
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(context.actorId,key,signature,json,200,stamp);
  db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(context.groupId,context.actorId,key,signature,json,200,stamp);
  db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(context.actorId,key,context.groupId);
 },true);
}
function botHook(db:DB,context:GroupContext,eventId:string,enabledDefault:boolean){
 const row=db.prepare('SELECT config_json FROM bot_settings WHERE group_id=? AND id=1').get(context.groupId) as {config_json:string}|undefined;if(!row)return;
 const policy=z.object({enabled:z.boolean().optional()}).parse(JSON.parse(row.config_json));if(!(policy.enabled??enabledDefault))return;
 const event=readGroupEvent(db,context,eventId);
 if(event.visibility!=='public'||event.lifecycle==='draft'||event.status==='deleted'||!event.bot_enabled)
  db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE group_id=? AND event_id=? AND channel='group' AND status IN ('pending','sending')").run(context.groupId,eventId);
}
function rosterNickname(db:DB,context:GroupContext,nickname:string,now:()=>Date,enabledDefault:boolean,hookError:(details:{eventId:string},message:string)=>void,forceRevision=false){
 const before=result(db,context),stamp=now().toISOString();if(nickname===before.nickname&&!forceRevision)return before;
 // Manager-only events were not revisited by the original implementation.
 const affected=db.prepare("SELECT DISTINCT event_id FROM attendees WHERE group_id=? AND user_id=? AND status!='withdrawn' ORDER BY event_id").all(context.groupId,context.actorId) as {event_id:string}[];
 const snapshots=affected.map(event=>({id:event.event_id,before:groupActivityPeopleSnapshot(db,context,event.event_id)}));
 const profile=readGroupAccountProfile(db,context);updateGroupNickname(db,context,{nickname,revision:profile.revision},new Date(stamp));
 db.prepare('UPDATE users SET nickname=? WHERE id=?').run(nickname,context.actorId);
 for(const event of snapshots){
  const after=groupActivityPeopleSnapshot(db,context,event.id),changed=[...new Set([...event.before.keys(),...after.keys()])].sort().filter(id=>JSON.stringify(event.before.get(id))!==JSON.stringify(after.get(id)));if(!changed.length)continue;
  const prior={participants:changed.filter(id=>event.before.has(id)).map(id=>event.before.get(id))},current={participants:changed.filter(id=>after.has(id)).map(id=>after.get(id))};
  db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(context.groupId,event.id);
  const version=readGroupEvent(db,context,event.id).revision;
  db.prepare("INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,'nickname_changed',?,?,'',?)").run(context.groupId,event.id,version,context.actorId,before.nickname,JSON.stringify(prior),JSON.stringify(current),stamp);
  optionalEffect(db,()=>botHook(db,context,event.id,enabledDefault),()=>{hookError({eventId:event.id},'Nickname bot hook failed; account write preserved');});
 }
 db.prepare("INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,'nickname_changed',?,?)").run(context.actorId,JSON.stringify({before:before.nickname,after:nickname}),stamp);
 return result(db,context);
}
/** Retain original name synchronization and audit IDs while restricting every
 * roster, music and bot operation to the immutable original group. */
export function saveOriginalAccountNickname(db:DB,context:GroupContext,nickname:string,now:()=>Date,enabledDefault=false,hookError:(details:{eventId:string},message:string)=>void=()=>{}){
 return withGroupTransaction(db,context,()=>{
  requireOriginal(db,context);const profile=getGroupProfile(db,context);
  if(!profile)return rosterNickname(db,context,nickname,now,enabledDefault,hookError);
  const before=ownGroupMusicFields(db,context),next=normalizeMusicFields({...before,name:nickname,musicEpoch:groupMusicEpoch(db,context)},before);
  if(next.name!==before.name){
   const names=db.prepare(`SELECT ${groupMusicNameSQL} AS name FROM music_profiles p ${groupMusicNameJoins} WHERE p.group_id=? AND ${groupMusicProfileActiveSQL()} AND p.id!=?`).all(context.groupId,before.profileId) as {name:string}[];
   if(names.some(row=>musicNameKey(row.name)===musicNameKey(next.name)))throw withApiError(new DomainError('MUSIC_NAME_IN_USE','此成分稱呼已被使用，請更換；如為你的成分，請先找回',409));
  }
  const canSyncName=!!musicNameKey(next.name)&&Array.from(next.name).length<=24&&!/[\x00-\x1f\x7f]/.test(next.name),accountChanged=canSyncName&&result(db,context).nickname!==next.name;
  if(canSyncName)rosterNickname(db,context,next.name,now,enabledDefault,hookError,next.name!==before.name);
  const stamp=now().toISOString();
  if(accountChanged||next.name!==before.name||next.note!==before.note||next.gender!==before.gender||next.genderPublic!==before.genderPublic){
   next.noteAt=next.note!==before.note?next.note?now().getTime()/1000:0:before.noteAt;
   db.prepare('INSERT INTO music_profile_fields(group_id,profile_id,name,note,note_at,gender,gender_public,revision,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(group_id,profile_id) DO UPDATE SET name=excluded.name,note=excluded.note,note_at=excluded.note_at,gender=excluded.gender,gender_public=excluded.gender_public,revision=excluded.revision,updated_at=excluded.updated_at').run(context.groupId,before.profileId,next.name,next.note,next.noteAt,next.gender,Number(next.genderPublic),before.revision+1,stamp);
   db.prepare('UPDATE music_profiles SET revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(stamp,context.groupId,before.profileId);
   db.prepare('INSERT INTO music_field_history(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)').run(context.groupId,before.profileId,before.revision+1,context.actorId,JSON.stringify(before),JSON.stringify({profileId:before.profileId,...next,revision:before.revision+1}),stamp);
  }
  return result(db,context);
 },true);
}
