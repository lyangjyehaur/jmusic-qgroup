import {requireGroupAdmission,requireGroupMember,completeGroupAdmission,readGroupPolicy,readGroupAccountProfile,withGroupTransaction,recordOriginalLogin,originalLoginIdentity,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {MusicAccess} from '@qgroup/contracts';
import type {Device} from './security';
import {originalGroupSource} from './group-original-source';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {withApiError} from './error-display';

const uid=(device:Device)=>device.kind==='member'?device.id:null;
const invalid=()=>withApiError(new DomainError('AUTH_EXPIRED','QQ 授權結果已失效或使用，請重新登入',409));

/** Original account URLs have one immutable destination; caller paths/headers never select it. */
export function createOriginalGroupAuth(db:DB,now:()=>Date){
 const source=originalGroupSource(db);
 function context(device:Device){if(!source)return;return requireGroupAdmission(db,source.groupId,uid(device),'visitor:'+device.tokenHash);}
 function metadata(device:Device){
  if(!source)return;
  let c;try{c=context(device)!;}catch(error){if(error instanceof DomainError&&error.code==='GROUP_NOT_FOUND')return;throw error;}
  return withGroupTransaction(db,c,()=>{
   const policy=readGroupPolicy(db,c).policy;
   const history=db.prepare("SELECT id FROM admin_audit WHERE group_id=? AND action='music_access_required' ORDER BY id DESC LIMIT 1").get(source.groupId) as {id:number}|undefined;
   const member=device.kind==='member'&&c.authority==='member';
   if(device.kind==='member'&&!member&&db.prepare("SELECT 1 FROM group_memberships m JOIN groups g ON g.id=m.group_id WHERE m.user_id=? AND m.group_id<>? AND m.status='active' AND g.status='active'").get(device.id,source.groupId))return;
   return {nameRegistrationEnabled:policy.nameRegistrationAllowed,
    musicAccess:MusicAccess.parse({enabled:policy.musicAccessRequired,revision:history?.id??0,ready:member&&!!getGroupProfile(db,c)?.selections.length}),
    ...member?{nickname:readGroupAccountProfile(db,c).nickname,administrator:c.role==='admin',musicEpoch:groupMusicEpoch(db,c)}:{}};
  });
 }
 function begin(attemptId:string,device:Device){const c=context(device);if(!c)return;return withGroupTransaction(db,c,()=>recordOriginalLogin(db,attemptId,c.groupId),true);}
 function attempt(attemptId:string,device:Device){
  if(!source)return;
  const proof=db.prepare('SELECT source_id,group_id,identity_digest FROM group_original_login_sources WHERE attempt_id=?').get(attemptId) as {source_id:string;group_id:string;identity_digest:string}|undefined;
  if(!proof)return;
  const row=db.prepare('SELECT * FROM login_attempts WHERE id=?').get(attemptId) as Parameters<typeof originalLoginIdentity>[0]|undefined;
  if(proof.source_id!==source.sourceId||proof.group_id!==source.groupId||!row||row.token_hash!==device.tokenHash||row.user_id!==uid(device)||originalLoginIdentity(row)!==proof.identity_digest)throw invalid();
  return proof;
 }
 function complete(attemptId:string,device:Device,userId:string){
  const proof=attempt(attemptId,device);if(!proof)return;
  // Recheck current admission and account closure, without expiring a valid OAuth proof
  // merely because a separate music/name/appearance setting changed.
  const c=requireGroupAdmission(db,proof.group_id,userId,'');return completeGroupAdmission(db,c,userId,now());
 }
 function nickname(userId:string){
  if(!source)return;
  let c;try{c=requireGroupMember(db,source.groupId,userId);}catch(error){if(error instanceof DomainError&&error.code==='GROUP_NOT_FOUND')return;throw error;}
  return readGroupAccountProfile(db,c).nickname;
 }
 return {source,context,metadata,begin,attempt,complete,nickname};
}
