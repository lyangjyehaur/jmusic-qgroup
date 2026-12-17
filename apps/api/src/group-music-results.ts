import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {Profile,MusicFields,MusicContact,MusicEntryResult,PublishedMusicShout} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
export type GroupMusicOperation='selection'|'fields'|'contact'|'entries'|'shout';
const invalid=()=>withApiError(new DomainError('PROFILE_REASSIGNED','成分關聯已變更，請核對目前成分；原操作不會重新保存',410));
export function authorizeGroupMusicResult(db:DB,context:GroupContext,profileId:string,epoch:number){
 return withGroupTransaction(db,context,()=>{if(context.authority!=='member'||getGroupProfile(db,context)?.id!==profileId||groupMusicEpoch(db,context)!==epoch)throw invalid();});
}
export function recordGroupMusicOperation(db:DB,context:GroupContext,key:string,profileId:string,operation:GroupMusicOperation,epoch:number){
 return withGroupTransaction(db,context,()=>{authorizeGroupMusicResult(db,context,profileId,epoch);
  const receipt=db.prepare('SELECT profile_id FROM music_profile_receipts WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {profile_id:string}|undefined;if(receipt?.profile_id!==profileId)throw invalid();
  const old=db.prepare('SELECT profile_id,operation,music_epoch FROM group_music_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {profile_id:string;operation:string;music_epoch:number}|undefined;
  if(old){if(old.profile_id!==profileId||old.operation!==operation||old.music_epoch!==epoch)throw invalid();return;}
  db.prepare('INSERT INTO group_music_operations VALUES(?,?,?,?,?,?)').run(context.groupId,context.actorId,key,profileId,operation,epoch);
 },true);
}
export function readGroupMusicResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{if(context.authority!=='member')throw invalid();const row=db.prepare('SELECT o.profile_id,o.operation,o.music_epoch,r.response_json FROM group_music_operations o JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?').get(context.groupId,context.actorId,key) as {profile_id:string;operation:GroupMusicOperation;music_epoch:number;response_json:string}|undefined;
  if(!row)return undefined;authorizeGroupMusicResult(db,context,row.profile_id,row.music_epoch);const raw=JSON.parse(row.response_json);
  if(row.operation==='entries')return {operation:row.operation,result:MusicEntryResult.parse(raw)};
  if(row.operation==='shout')return {operation:row.operation,result:PublishedMusicShout.parse(raw)};
  const result=row.operation==='selection'?Profile.unwrap().parse(raw):row.operation==='fields'?MusicFields.parse(raw):MusicContact.parse(raw),profileId='id' in result?result.id:result.profileId;if(profileId!==row.profile_id)throw invalid();return {operation:row.operation,result};
 });
}
