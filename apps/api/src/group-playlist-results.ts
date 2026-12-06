import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {PlaylistResult,PlaylistCommand} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {authorizePlaylistCommand,type PlaylistCommandAuthority} from './playlist-model';
import {groupPlaylistStore} from './group-playlist-context';
import {requireGroupActivityAccess,groupEventScopes} from './group-activities-repository';
type Command=z.infer<typeof PlaylistCommand>;
type Link={event_id:string;command:Command['command'];song_id:string|null;attendee_id:string|null;source_event_id:string|null};
const invalid=()=>withApiError(new DomainError('CREATE_INTENT_CONFLICT','原歌單結果無法辨識，請保留原稿',409));
export function authorizeGroupPlaylistCommand(db:DB,context:GroupContext,id:string,input:PlaylistCommandAuthority,committed=false){
 return withGroupTransaction(db,context,()=>{if(!['member','resource'].includes(context.authority))throw invalid();requireGroupActivityAccess(db,context,id);
  return authorizePlaylistCommand(groupPlaylistStore(db,context,id),input,context.actorId,groupEventScopes(db,context,id).has('schedule'),committed);
 });
}
function linkedCommand(row:Link):PlaylistCommandAuthority{
 if(['edit','decide','remove','move'].includes(row.command)){if(!row.song_id)throw invalid();return {command:row.command as 'edit'|'decide'|'remove'|'move',songId:row.song_id};}
 if(row.command==='reply'){if(!row.song_id||!row.attendee_id)throw invalid();return {command:'reply',songId:row.song_id,attendeeId:row.attendee_id};}
 if(row.command==='copy'){if(!row.source_event_id)throw invalid();return {command:'copy',sourceEventId:row.source_event_id};}
 return {command:row.command as 'settings'|'add'|'import'};
}
export function recordGroupPlaylistOperation(db:DB,context:GroupContext,key:string,result:z.infer<typeof PlaylistResult>,input:Command){
 return withGroupTransaction(db,context,()=>{PlaylistResult.parse(result);authorizeGroupPlaylistCommand(db,context,result.id,input,true);
  if('songId' in input&&input.songId!==result.songId)throw invalid();
  if(result.songId&&!groupPlaylistStore(db,context,result.id).target(result.songId))throw invalid();
  const row:Link={event_id:result.id,command:input.command,song_id:result.songId,attendee_id:'attendeeId' in input?input.attendeeId:null,source_event_id:'sourceEventId' in input?input.sourceEventId:null};
  const old=db.prepare('SELECT event_id,command,song_id,attendee_id,source_event_id FROM group_playlist_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as Link|undefined;
  if(old){if(Object.keys(row).some(k=>old[k as keyof Link]!==row[k as keyof Link]))throw invalid();return;}
  db.prepare('INSERT INTO group_playlist_operations VALUES(?,?,?,?,?,?,?,?)').run(context.groupId,context.actorId,key,row.event_id,row.command,row.song_id,row.attendee_id,row.source_event_id);
 },true);
}
export function readGroupPlaylistResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{if(!['member','resource'].includes(context.authority))throw invalid();
  const row=db.prepare('SELECT o.event_id,o.command,o.song_id,o.attendee_id,o.source_event_id,r.response_json FROM group_playlist_operations o JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?').get(context.groupId,context.actorId,key) as Link&{response_json:string}|undefined;
  if(!row)return undefined;const result=PlaylistResult.parse(JSON.parse(row.response_json));if(result.id!==row.event_id||result.songId!==row.song_id)throw invalid();
  authorizeGroupPlaylistCommand(db,context,row.event_id,linkedCommand(row),true);if(result.songId&&!groupPlaylistStore(db,context,row.event_id).target(result.songId))throw invalid();return result;
 });
}
