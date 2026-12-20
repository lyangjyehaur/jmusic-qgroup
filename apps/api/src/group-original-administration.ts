import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {GroupAdmission} from './group-admission';
import type {DB} from '@qgroup/database';
import {GroupPolicy} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {Security} from './security';
import {createAdminSecurity,type AdminSecurity} from './admin-security';
import {withApiError} from './error-display';
import {originalGroupSource} from './group-original-source';
import {isOriginalGroupRequest} from './group-original-request';
import {createOriginalAdministrationBinding,originalAdministrationGroup} from './group-original-admin-binding';
import {registerAdminAuthentication,registerAdminDirectory} from './admin-users';
import {registerAdminOperations} from './admin-operations';
import {registerAdminBot} from './admin-bot';
import {registerOriginalBotDeliveries} from './group-original-bot-deliveries';
import {registerAppearance} from './appearance';
import {registerAdminPrivacy} from './admin-privacy';
import {registerPrivacySummary,registerPrivacyReceipt,registerPrivacyErasureSubmissions} from './privacy';
import {registerAdminMusicProfile} from './admin-music';
import {registerOriginalAdminMusic} from './group-original-admin-music';
import {registerAdminMusicErasurePreviews,registerAdminMusicErasureReceipt,registerAdminMusicErasureSubmissions} from './admin-music-erasure';
import {captureOriginalAdminMusicErasure} from './group-original-admin-erasure-intent';
import {captureOriginalPersonalErasure} from './group-original-personal-erasure-intent';
import {createGroupMusicPrivacy,type GroupMusicPrivacy} from './group-music-erasure';
import {originalErasureReceipt} from './group-original-erasure-receipt';
import type {ActivityBotDefaults} from './activity-bot';
import {synchronizeOriginalAdministratorRole} from '../../../packages/database/src/group-original-admin-role';
import {registerRegistrationSettings} from './registration-settings';
import {registerAdminMusicAccess} from './music-access';
import type {GroupPairedBackups} from './paired-backups';
import {registerAdminBackups} from './admin-backups';
import {originalBackupStorage} from './group-original-backups';
import {groupErasureJournal,type GroupErasureJournal} from './group-erasure-journal';
import type {LegacyHistoryConfig} from './legacy-music-history';
import type {z} from 'zod';
import {registerActivityAccess} from './activity-access';
import {registerActivityDraftResults,registerActivityDraftCommands} from './activity-drafts';
import {registerCreateIntents} from './create-intents';
import {registerActivityManagementResults,registerActivityManagementCommands} from './activity-management';
import {registerActivityLifecycleResults,registerActivityLifecycleCommands} from './activity-lifecycle';
import {registerActivityRegistrationResults,registerActivityRegistrationCommands} from './activity-registration';
import {registerActivityInvitationPreview} from './activity-invitations';
import {registerActivityClaimPreview} from './activity-claims';
import {registerActivityDelegationPreview} from './activity-delegation';
import {registerLegacyLocal} from './legacy-local';
import {registerLegacyRegistration} from './legacy-registration';
import {registerLegacyTimePoll} from './legacy-time-poll';
import {registerLegacyPollCreation} from './legacy-time-poll-create';
import {registerLegacyActivityCreation} from './legacy-activity-create';
import {registerLegacyActivityPatch} from './legacy-activity-patch';
import {registerLegacyInvitations} from './legacy-invitations';
import {registerLegacyParticipants} from './legacy-participants';
import {registerLegacyPersonal} from './legacy-personal';
import {registerLegacyFinance} from './legacy-finance';
import {registerLegacyDetailedSettlement} from './legacy-detailed-settlement';
import {registerTimePolls} from './time-polls';
import {registerLegacyRooms} from './legacy-rooms';
import {registerRoomPlans} from './settlements';
import {registerMusicShoutModeration} from './music-shouts';
import {createOriginalShoutModerationSource} from './group-original-shout-moderation';

/** The retained credential grants only the immutable original namespace.
 * It is never a platform role or a credential for an explicit group route. */
export function createOriginalGroupAdministration(db:DB,security:Security,origin:string,now:()=>Date,configured:()=>string=()=>'',backups:()=>GroupPairedBackups|undefined=()=>undefined){
 const source=originalGroupSource(db);if(!source)return;
 function target(request:FastifyRequest){
  if(!isOriginalGroupRequest(db,request,source!.groupId))throw Error('Original administration requires a bound request');
  const current=originalGroupSource(db);
  if(!current||current.sourceId!==source!.sourceId||current.groupId!==source!.groupId||current.sourceDigest!==source!.sourceDigest)throw Error('Original administration source changed');
  if(!db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(source!.groupId))throw withApiError(new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404));
 }
 const backedUp=new WeakSet<FastifyRequest>();
 const inner=createAdminSecurity(db,security,origin,now,configured,request=>{
  target(request);const storage=backups();if(!storage||backedUp.has(request))return;
  try{storage.capture();storage.prune();backedUp.add(request);}
  catch{throw withApiError(new DomainError('BACKUP_REQUIRED','操作尚未執行：無法完成配對備份，請維運人員檢查儲存空間、圖片與刪除紀錄',503));}
 },userId=>{
  // Preserve the original role version in its original scope/CSRF formula,
  // Current original membership and the retained administrator role must both
  // remain effective; revoking the original role must revoke this authority.
  return (db.prepare(`SELECT COALESCE(r.revision,0) AS revision FROM group_memberships m
   JOIN user_admin_roles r ON r.user_id=m.user_id WHERE m.group_id=? AND m.user_id=? AND m.status='active' AND m.role='admin' AND r.is_admin=1
   AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=m.user_id)`).get(source.groupId,userId) as {revision:number}|undefined)?.revision;
 });
 const admin:AdminSecurity={
  authority(request,write=false){target(request);return inner.authority(request,write);},
  preserve(request){target(request);inner.preserve(request);},
  login(request,reply,supplied){target(request);inner.login(request,reply,supplied);},
  logout(request,reply){target(request);return inner.logout(request,reply);},
  enabled:inner.enabled,
 };
 const binding=createOriginalAdministrationBinding(db,(request,field,enabled,actorRef)=>{
  admin.authority(request,true);
  const id=originalAdministrationGroup(db,binding,request);
  const row=db.prepare('SELECT policy_json,revision FROM group_settings WHERE group_id=?').get(id) as {policy_json:string;revision:number};
  const value=GroupPolicy.parse({...JSON.parse(row.policy_json),[field]:enabled}),stamp=now().toISOString();
  db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1,updated_at=? WHERE group_id=? AND revision=?').run(JSON.stringify(value),stamp,id,row.revision);
  db.prepare('INSERT INTO group_settings_history VALUES(?,?,?,?,?)').run(id,row.revision+1,JSON.stringify(value),actorRef,stamp);
 },(request,userId,isAdmin,actorRef)=>{
  admin.authority(request,true);
  const id=originalAdministrationGroup(db,binding,request),before=db.prepare("SELECT role,status,revision FROM group_memberships WHERE group_id=? AND user_id=? AND status='active'").get(id,userId) as {role:string;status:string;revision:number}|undefined;
  if(!before)throw withApiError(new DomainError('USER_NOT_FOUND','帳號不存在或已關閉',404));
  const stamp=now().toISOString(),role=isAdmin?'admin':'member',revision=before.revision+1;
  db.prepare('UPDATE group_memberships SET role=?,revision=?,updated_at=? WHERE group_id=? AND user_id=? AND revision=?').run(role,revision,stamp,id,userId,before.revision);
  db.prepare('INSERT INTO group_membership_history(group_id,user_id,revision,actor_ref,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)').run(id,userId,revision,actorRef,JSON.stringify(before),JSON.stringify({role,status:before.status,revision}),stamp);
  synchronizeOriginalAdministratorRole(db,id,userId,isAdmin,actorRef,stamp);
 },'verify');
 return {admin,source,binding};
}

export function registerOriginalAdministration(app:FastifyInstance,db:DB,security:Security,origin:string,now:()=>Date,configured:()=>string=()=>'',backups:()=>GroupPairedBackups|undefined=()=>undefined,botDefaults:ActivityBotDefaults={},journal:GroupErasureJournal=groupErasureJournal(db),legacy?:z.infer<typeof LegacyHistoryConfig>,privacy?:GroupMusicPrivacy,musicQQClient?:string,admission?:GroupAdmission){
 const original=createOriginalGroupAdministration(db,security,origin,now,configured,backups);if(!original)return;
 const erasure=privacy??createGroupMusicPrivacy(db,journal);
 registerMusicShoutModeration(app,db,original.admin,now,request=>createOriginalShoutModerationSource(db,original.binding,request,musicQQClient),original.binding.onRequest);
 registerLegacyLocal(app,db,security,original.binding);
 registerLegacyRegistration(app,db,security,now,botDefaults,original.binding);
 registerLegacyTimePoll(app,db,security,now,botDefaults,original.binding);
 registerLegacyPollCreation(app,db,security,now,botDefaults,original.binding);
 registerLegacyActivityCreation(app,db,security,now,botDefaults,original.binding);
 registerLegacyActivityPatch(app,db,security,now,botDefaults,original.binding);
 registerLegacyInvitations(app,db,security,now,botDefaults,original.binding);
 registerLegacyParticipants(app,db,security,now,botDefaults,original.binding);
 registerLegacyPersonal(app,db,security,now,botDefaults.enabled,undefined,original.binding);
 registerLegacyFinance(app,db,security,now,botDefaults,original.binding);
 registerLegacyDetailedSettlement(app,db,security,now,botDefaults,original.binding);
 registerTimePolls(app,db,security,now,botDefaults,original.binding);
 registerLegacyRooms(app,db,security,now,original.binding);
 registerRoomPlans(app,db,security,now,original.binding);
 registerActivityAccess(app,db,security,now,original.binding);
 registerActivityDraftResults(app,db,security,original.binding);
 registerActivityDraftCommands(app,db,security,now,botDefaults,original.binding);
 registerCreateIntents(app,db,security,original.binding);
 registerActivityManagementResults(app,db,security,original.binding);
 registerActivityManagementCommands(app,db,security,now,botDefaults,original.binding);
 registerActivityLifecycleResults(app,db,security,original.binding);
 registerActivityLifecycleCommands(app,db,security,now,botDefaults,original.binding);
 registerActivityRegistrationResults(app,db,security,original.binding);
 registerActivityRegistrationCommands(app,db,security,now,botDefaults,original.binding);
 registerActivityInvitationPreview(app,db,security,now,original.binding);
 registerActivityClaimPreview(app,db,security,now,original.binding);
 registerActivityDelegationPreview(app,db,security,now,original.binding);
 registerAdminAuthentication(app,db,original.admin,original.binding);
 registerAdminDirectory(app,db,original.admin,now,original.binding,admission);
 registerAdminOperations(app,db,original.admin,original.binding);
 registerAdminBot(app,db,original.admin,now,botDefaults,original.binding);
 registerOriginalBotDeliveries(app,db,security,original.admin,now,botDefaults,original.binding);
 registerRegistrationSettings(app,db,original.admin,now,original.binding);
 registerAdminMusicAccess(app,db,original.admin,now,original.binding);
 registerAppearance(app,db,original.admin,now,original.binding);
 registerPrivacySummary(app,db,security,original.binding);
 const receipt=(request:FastifyRequest,id:string,secret:string)=>originalErasureReceipt(db,original.binding,request,id,secret);
 registerPrivacyReceipt(app,receipt,original.binding);
 registerPrivacyErasureSubmissions(app,db,security,now,{guard:erasure.guard,receipt,submit:entry=>erasure.submit(captureOriginalPersonalErasure(db,original.binding,entry))},original.binding);
 registerAdminMusicErasureReceipt(app,original.admin,receipt,original.binding);
 registerAdminPrivacy(app,db,original.admin,now,original.binding);
 registerAdminMusicProfile(app,db,original.admin,original.binding);
 registerOriginalAdminMusic(app,db,original.admin,now,original.binding);
 registerAdminMusicErasurePreviews(app,db,original.admin,original.binding);
 registerAdminMusicErasureSubmissions(app,db,original.admin,now,{guard:erasure.guard,receipt,submit:entry=>erasure.submit(captureOriginalAdminMusicErasure(db,original.binding,entry))},original.binding);
 registerAdminBackups(app,db,original.admin,undefined,undefined,now,undefined,{binding:original.binding,storage:request=>originalBackupStorage(db,original.binding,request,journal,now,legacy)});
 return original.binding;
}
