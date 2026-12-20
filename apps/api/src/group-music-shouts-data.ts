import {randomUUID} from 'node:crypto';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {MusicShout,MusicShouts,AdminMusicShouts,PublishedMusicShout,Ok} from '@qgroup/contracts';
import {DomainError,shoutTTL,shoutCooldown,shoutHistoryMax,shoutText} from '@qgroup/domain';
import {withApiError} from './error-display';
import {hash} from './security';
import {requireContextAdmin} from './group-security';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {groupMusicNameSQL,groupMusicNameJoins,groupMusicProfileActiveSQL} from './group-music-profile-data';
import {groupMusicAvatars} from './group-music-match-data';
import {withMusicAvatar} from './music-identity';
import {requireGroupActivityMusicAccess} from './group-operation-access';

type Row={group_id:string;id:string;profile_id:string|null;legacy_key:string;name:string;body:string;created_at:number;archived_at:number|null;ordinal:number};
const missing=()=>withApiError(new DomainError('SHOUT_NOT_FOUND','這則找搭子內容不存在或已移除',404));
const unblocked=`NOT EXISTS(SELECT 1 FROM music_profiles bp JOIN panel_blacklist mb ON mb.user_id=bp.user_id AND mb.blocked=1 WHERE bp.group_id=s.group_id AND bp.id=s.profile_id)`;
const current=`NOT EXISTS(SELECT 1 FROM music_profiles p WHERE p.group_id=s.group_id AND p.id=s.profile_id AND NOT (${groupMusicProfileActiveSQL()}))`;
export function requireGroupShoutProfile(db:DB,context:GroupContext){
 if(context.authority!=='member')throw missing();const profile=getGroupProfile(db,context);
 if(!profile)throw withApiError(new DomainError('MUSIC_PROFILE_REQUIRED','請先保存成分，再使用找搭子',403));return profile;
}
function ordinal(db:DB,context:GroupContext){return (db.prepare('SELECT COALESCE(max(ordinal),-1)+1 AS n FROM music_shouts WHERE group_id=?').get(context.groupId) as {n:number}).n;}
/** Retain only the immutable source association, never the deleted body or author. */
function remove(db:DB,context:GroupContext,id:string,status:'deleted'|'pruned'){
 db.prepare(`UPDATE migration_map SET status=? WHERE source='music' AND EXISTS(
  SELECT 1 FROM group_music_document_sources x JOIN music_documents d ON d.group_id=x.group_id AND d.kind=x.kind AND d.position=x.position
   JOIN music_shouts s ON s.group_id=d.group_id AND s.id=json_extract(d.payload_json,'$.id')
  WHERE x.group_id=? AND s.id=? AND x.resource_id=s.id AND d.kind IN ('shouts','shoutHistory')
   AND x.kind=migration_map.entity_type AND CAST(x.position AS TEXT)=migration_map.source_id
   AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)`).run(status,context.groupId,id);
 db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory') AND json_extract(payload_json,'$.id')=?").run(context.groupId,id);
 db.prepare('DELETE FROM music_shouts WHERE group_id=? AND id=?').run(context.groupId,id);
}
function archive(db:DB,context:GroupContext,time:number,replaceProfile?:string){
 const expired=db.prepare('SELECT id FROM music_shouts WHERE group_id=? AND archived_at IS NULL AND (created_at<=? OR profile_id=?) ORDER BY ordinal').all(context.groupId,time-shoutTTL,replaceProfile??null) as {id:string}[];
 for(const row of expired)db.prepare('UPDATE music_shouts SET archived_at=?,ordinal=? WHERE group_id=? AND id=?').run(Math.trunc(time),ordinal(db,context),context.groupId,row.id);
 // Preserve untouched source history, including its original ordering and size.
 if(expired.length)for(const row of db.prepare('SELECT id FROM music_shouts WHERE group_id=? AND archived_at IS NOT NULL ORDER BY created_at DESC,ordinal LIMIT -1 OFFSET ?').all(context.groupId,shoutHistoryMax) as {id:string}[])remove(db,context,row.id,'pruned');
}
function view(db:DB,context:GroupContext,row:Row,viewer:string,avatars:Map<string,string>){
 const author=row.profile_id?db.prepare(`SELECT p.id,${groupMusicNameSQL} AS name,COALESCE(c.contact_qq,'') AS contactQQ,COALESCE(c.source,'') AS contactSource
  FROM music_profiles p ${groupMusicNameJoins} LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id
  WHERE p.group_id=? AND p.id=? AND ${groupMusicProfileActiveSQL()}`).get(context.groupId,row.profile_id) as {id:string;name:string;contactQQ:string;contactSource:'legacy'|'self_reported'|''}|undefined:undefined;
 return MusicShout.parse({id:row.id,text:row.body,name:author?.name||row.name,author:author?withMusicAvatar(author,avatars):null,createdAt:Math.trunc(row.created_at),expiresAt:Math.trunc(row.created_at)+shoutTTL,archivedAt:row.archived_at===null?null:Math.trunc(row.archived_at),mine:!!viewer&&row.profile_id===viewer});
}
function listing(db:DB,context:GroupContext,viewer:string,history:boolean,offset:number,limit:number,time:number,clientId?:string,moderation=false){
 const period=history?'s.archived_at IS NOT NULL':`s.archived_at IS NULL AND ${current}`,where=period+(moderation?'':` AND ${unblocked}`),avatars=groupMusicAvatars(db,context,clientId);
 const myRow=db.prepare('SELECT * FROM music_shouts WHERE group_id=? AND profile_id=? AND archived_at IS NULL ORDER BY ordinal LIMIT 1').get(context.groupId,viewer) as Row|undefined;
 const rows=db.prepare('SELECT s.* FROM music_shouts s WHERE s.group_id=? AND '+where+' ORDER BY created_at DESC,ordinal LIMIT ? OFFSET ?').all(context.groupId,limit,offset) as Row[];
 const result=MusicShouts.parse({items:rows.map(row=>view(db,context,row,viewer,avatars)),total:(db.prepare('SELECT count(*) AS n FROM music_shouts s WHERE s.group_id=? AND '+where).get(context.groupId) as {n:number}).n,offset,limit,now:Math.trunc(time),mine:myRow?view(db,context,myRow,viewer,avatars):null,nextAllowedAt:myRow?Math.trunc(myRow.created_at+shoutCooldown):0});return {result,rows};
}
export function groupMusicShouts(db:DB,context:GroupContext,history:boolean,offset:number,limit:number,time:Date,clientId?:string){
 return withGroupTransaction(db,context,()=>{const profile=requireGroupShoutProfile(db,context);requireGroupActivityMusicAccess(db,context);const stamp=time.getTime()/1000;archive(db,context,stamp);return listing(db,context,profile.id,history,offset,limit,stamp,clientId).result;},true);
}
export function groupMusicShout(db:DB,context:GroupContext,id:string,time:Date,clientId?:string){
 return withGroupTransaction(db,context,()=>{const profile=requireGroupShoutProfile(db,context);requireGroupActivityMusicAccess(db,context);archive(db,context,time.getTime()/1000);
  const row=db.prepare(`SELECT s.* FROM music_shouts s WHERE s.group_id=? AND s.id=? AND ${unblocked} AND (s.archived_at IS NOT NULL OR ${current})`).get(context.groupId,id) as Row|undefined;if(!row)throw missing();return view(db,context,row,profile.id,groupMusicAvatars(db,context,clientId));},true);
}
export function publishGroupMusicShout(db:DB,context:GroupContext,input:{profileId:string;musicEpoch:number;text:string},time:Date){
 return withGroupTransaction(db,context,()=>{const profile=requireGroupShoutProfile(db,context);if(profile.id!==input.profileId||groupMusicEpoch(db,context)!==input.musicEpoch)throw withApiError(new DomainError('PROFILE_ERASED','成分已刪除、重建或移交，請核對目前成分',409));
  const text=shoutText(input.text),stamp=time.getTime()/1000,myRow=db.prepare('SELECT created_at FROM music_shouts WHERE group_id=? AND profile_id=? AND archived_at IS NULL ORDER BY ordinal LIMIT 1').get(context.groupId,profile.id) as {created_at:number}|undefined;
  if(myRow&&stamp<myRow.created_at+shoutCooldown)throw withApiError(new DomainError('SHOUT_COOLDOWN','24 小時內只能發布一則；請核對下次可發布時間',429));
  archive(db,context,stamp,profile.id);const id='s_'+randomUUID().replaceAll('-',''),name=(db.prepare(`SELECT ${groupMusicNameSQL} AS name FROM music_profiles p ${groupMusicNameJoins} WHERE p.group_id=? AND p.id=?`).get(context.groupId,profile.id) as {name:string}).name;
  db.prepare('INSERT INTO music_shouts(group_id,id,profile_id,legacy_key,name,body,created_at,archived_at,ordinal) VALUES(?,?,?,\'\',?,?,?,NULL,?)').run(context.groupId,id,profile.id,name,text,Math.trunc(stamp),ordinal(db,context));
  db.prepare('INSERT INTO music_shout_authors(group_id,profile_id,last_post_at) VALUES(?,?,?) ON CONFLICT(group_id,profile_id) DO UPDATE SET last_post_at=excluded.last_post_at').run(context.groupId,profile.id,Math.trunc(stamp));return PublishedMusicShout.parse({id});
 },true);
}
export function adminGroupMusicShouts(db:DB,context:GroupContext,history:boolean,offset:number,limit:number,time:Date,clientId?:string){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const stamp=time.getTime()/1000;archive(db,context,stamp);const {result,rows}=listing(db,context,'',history,offset,limit,stamp,clientId,true);return AdminMusicShouts.parse({...result,items:result.items.map((item,i)=>({...item,revision:hash(JSON.stringify(rows[i]))}))});},true);
}
export function adminGroupMusicShout(db:DB,context:GroupContext,id:string,time:Date,clientId?:string){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);archive(db,context,time.getTime()/1000);const row=db.prepare('SELECT * FROM music_shouts WHERE group_id=? AND id=?').get(context.groupId,id) as Row|undefined;if(!row)throw missing();return {...view(db,context,row,'',groupMusicAvatars(db,context,clientId)),revision:hash(JSON.stringify(row))};},true);
}
export function deleteGroupMusicShout(db:DB,context:GroupContext,id:string,revision:string,time:Date){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const row=db.prepare('SELECT * FROM music_shouts WHERE group_id=? AND id=?').get(context.groupId,id) as Row|undefined;if(!row)throw missing();
  if(hash(JSON.stringify(row))!==revision)throw withApiError(new DomainError('SHOUT_CHANGED','內容狀態已變更，請重新讀取後確認',409));remove(db,context,id,'deleted');
  return Number(db.prepare('INSERT INTO music_shout_deletions(group_id,shout_id,actor_ref,created_at) VALUES(?,?,?,?)').run(context.groupId,id,'account:'+context.actorId,time.toISOString()).lastInsertRowid);
 },true);
}
export function readGroupShoutModerationResult(db:DB,context:GroupContext,key:string,id?:string){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const row=db.prepare(`SELECT d.shout_id,d.actor_ref,r.response_json FROM group_shout_moderation_operations o
  JOIN music_shout_deletions d ON d.group_id=o.group_id AND d.id=o.deletion_id JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key
  WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId,context.actorId,key) as {shout_id:string;actor_ref:string;response_json:string}|undefined;
  if(!row)return undefined;if(row.actor_ref!=='account:'+context.actorId||id!==undefined&&row.shout_id!==id)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於其他內容',409));return Ok.strict().parse(JSON.parse(row.response_json));
 });
}
