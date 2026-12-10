import type {FastifyRequest} from 'fastify';
import {requireGroupAdmission,completeGroupAdmission,withGroupTransaction,readGroupPolicy,type DB,type GroupContext} from '@qgroup/database';
import {DomainError,groupPagePath,parseGroupPagePath} from '@qgroup/domain';
import {GroupRegistrationSession} from '@qgroup/contracts';
import {groupAuthorityScope,groupWriteScopeMatches,requireGroupReady} from './group-security';
import {withApiError} from './error-display';
import {type Device,type Security} from './security';
import {safeReturnTo} from './auth';

type Proof={group_revision:number;policy_revision:number;authority:string;authority_revision:number;actor_id:string;role:string};
type Admission=Proof&{attempt_id:string;group_id:string;token_hash:string;user_id:string|null;verified:number;target_user_id:string|null;target_authority:string|null;target_revision:number|null;target_role:string|null};
const changed=()=>withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));
const uid=(device:Device)=>device.kind==='member'?device.id:null;
const matches=(proof:Proof,context:GroupContext)=>proof.group_revision===context.groupRevision&&proof.policy_revision===context.policyRevision&&proof.authority===context.authority&&proof.authority_revision===context.authorityRevision&&proof.actor_id===context.actorId&&proof.role===context.role;

/** These proofs authorize only explicit registration in one group, never business reads. */
export function createGroupRegistration(db:DB,security:Security,now:()=>Date){
 const context=(device:Device,groupId:string)=>{requireGroupReady(db);return requireGroupAdmission(db,groupId,uid(device),'visitor:'+device.tokenHash);};
 const write=(request:FastifyRequest,groupId:string)=>{const device=security.write(request),c=context(device,groupId);if(!groupWriteScopeMatches(db,request,device.scope,c))throw changed();return {device,context:c};};
 const returnPath=(groupId:string,value:string)=>{const path=safeReturnTo(value),target=path==='/'?groupPagePath(groupId,'/activities'):path,parsed=parseGroupPagePath(new URL(target,'https://local.invalid').pathname);if(parsed?.groupId!==groupId)throw withApiError(new DomainError('INVALID_RETURN','返回地址不正確'));return target;};
 function session(request:FastifyRequest,groupId:string,qqEnabled:boolean){const device=security.scoped(request),c=context(device,groupId);return withGroupTransaction(db,c,()=>{
  const group=db.prepare('SELECT name FROM groups WHERE id=?').get(groupId) as {name:string},policy=readGroupPolicy(db,c);
  return GroupRegistrationSession.parse({groupId,groupName:group.name,scope:groupAuthorityScope(device.scope,c),member:c.authority==='member',qqEnabled,nameRegistrationEnabled:device.kind==='visitor'&&policy.policy.admission==='self_join'&&policy.policy.nameRegistrationAllowed,policyRevision:policy.revision});
 });}
 function begin(attemptId:string,device:Device,c:GroupContext){return withGroupTransaction(db,c,()=>{
  if(c.actorId!==(uid(device)??'visitor:'+device.tokenHash))throw changed();
  db.prepare('INSERT INTO group_login_admissions(attempt_id,group_id,token_hash,user_id,group_revision,policy_revision,authority,authority_revision,actor_id,role) VALUES(?,?,?,?,?,?,?,?,?,?)').run(attemptId,c.groupId,device.tokenHash,uid(device),c.groupRevision,c.policyRevision,c.authority,c.authorityRevision,c.actorId,c.role);
 },true);}
 function current(attemptId:string,device:Device){
  requireGroupReady(db);const row=db.prepare('SELECT * FROM group_login_admissions WHERE attempt_id=?').get(attemptId) as Admission|undefined;if(!row)return;
  if(row.token_hash!==device.tokenHash||row.user_id!==uid(device))throw changed();const c=context(device,row.group_id);if(!matches(row,c))throw changed();return {row,context:c};
 }
 function verify(attemptId:string,device:Device,targetUserId:string|null){const found=current(attemptId,device);if(!found)return;return withGroupTransaction(db,found.context,()=>{
  const target=targetUserId?requireGroupAdmission(db,found.row.group_id,targetUserId,''):null;
  if(target&&(target.groupRevision!==found.context.groupRevision||target.policyRevision!==found.context.policyRevision))throw changed();
  db.prepare('UPDATE group_login_admissions SET verified=1,target_user_id=?,target_authority=?,target_revision=?,target_role=? WHERE attempt_id=? AND verified=0').run(targetUserId,target?.authority??null,target?.authorityRevision??null,target?.role??null,attemptId);
 },true);}
 function complete(attemptId:string,device:Device,targetUserId:string,verifiedTargetUserId:string|null){const found=current(attemptId,device);if(!found)return;return withGroupTransaction(db,found.context,()=>{
  const row=found.row;if(!row.verified||row.target_user_id!==verifiedTargetUserId||row.target_user_id&&row.target_user_id!==targetUserId)throw changed();
  const target=requireGroupAdmission(db,row.group_id,targetUserId,'');
  if(target.groupRevision!==found.context.groupRevision||target.policyRevision!==found.context.policyRevision||row.target_user_id&&(row.target_authority!==target.authority||row.target_revision!==target.authorityRevision||row.target_role!==target.role))throw changed();
  return completeGroupAdmission(db,target,targetUserId,now());
 },true);}
 function named(device:Device,c:GroupContext,userId:string){return withGroupTransaction(db,c,()=>{
  const policy=readGroupPolicy(db,c).policy;if(device.kind!=='visitor'||c.authority!=='admission'||!policy.nameRegistrationAllowed||policy.admission!=='self_join')throw withApiError(new DomainError('REGISTRATION_CLOSED','名稱註冊尚未開放，請使用 QQ 登入',403));
  const target=requireGroupAdmission(db,c.groupId,userId,'');if(target.groupRevision!==c.groupRevision||target.policyRevision!==c.policyRevision)throw changed();return completeGroupAdmission(db,target,userId,now());
 },true);}
 return {context,write,returnPath,session,begin,verify,complete,named};
}
