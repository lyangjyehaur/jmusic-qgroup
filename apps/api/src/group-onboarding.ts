import type {FastifyInstance} from 'fastify';
import {readGroupPolicy,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {Onboarding,OnboardingCommand,StoredOnboarding,MusicAccess} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import {getGroupProfile,groupMusicEpoch,createGroupBlankProfile} from './group-music-repository';
import {ownGroupMusicFields,ownGroupMusicContact} from './group-music-profile-data';
import {saveGroupMusicFields,saveGroupMusicContact} from './group-music-fields';
import {requireGroupActivityMusicAccess} from './group-operation-access';
import {groupMemberRead,groupMutation} from './group-security';
import type {Security} from './security';

type State=z.infer<typeof Onboarding>;
export function groupOnboardingState(db:DB,context:GroupContext):State {
 return withGroupTransaction(db,context,()=>{
  const musicEpoch=groupMusicEpoch(db,context),profile=getGroupProfile(db,context);
  const fields=profile?ownGroupMusicFields(db,context):null,contact=profile?ownGroupMusicContact(db,context):null;
  const row=db.prepare('SELECT id,details_json,profile_id,music_epoch FROM group_onboarding_progress WHERE group_id=? AND user_id=? ORDER BY id DESC LIMIT 1').get(context.groupId,context.actorId) as {id:number;details_json:string;profile_id:string|null;music_epoch:number}|undefined;
  const stored=row?StoredOnboarding.parse(JSON.parse(row.details_json)):null;
  if(stored&&(stored.profileId!==row!.profile_id||stored.musicEpoch!==row!.music_epoch))throw Error('Onboarding progress identity differs');
  const current=stored?.musicEpoch===musicEpoch&&stored.profileId===(profile?.id??null)?stored:null;
  const hasSelections=!!profile?.selections.length,basicsDone=current?.basicsDone??!!(fields&&fields.revision>0);
  return Onboarding.parse({revision:row?.id??0,musicEpoch,profile,fields,contact,basicsDone,
   status:current?.status==='in_progress'?'in_progress':hasSelections?'completed':current?.status??'new',
   step:current?.step??(hasSelections?'complete':!profile?'identity':basicsDone?'main':'basics'),
   reminder:current?.reminder??'enabled',reminderAfter:current?.reminderAfter??null});
 });
}
export function groupMusicAccess(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{const policy=readGroupPolicy(db,context);return MusicAccess.parse({enabled:policy.policy.musicAccessRequired,revision:policy.revision,ready:!!getGroupProfile(db,context)?.selections.length});});
}
export function saveGroupOnboarding(db:DB,context:GroupContext,input:z.infer<typeof OnboardingCommand>,time:Date,enabledDefault=false,hookError:(id:string)=>void=()=>{}) {
 return withGroupTransaction(db,context,()=>{
  const before=groupOnboardingState(db,context);
  if(input.musicEpoch!==before.musicEpoch)throw withApiError(new DomainError('PROFILE_ERASED','成分已刪除、重建或移交，請重新開啟引導',409));
  if(input.revision!==before.revision)throw withApiError(new DomainError('ONBOARDING_CHANGED','引導進度已更新；輸入仍保留，請核對目前進度',409));
  const next={...before};
  if(input.command==='start'){
   next.reminder='enabled';next.reminderAfter=null;
   if(before.status==='completed')next.step='complete';else{next.status='in_progress';next.step=before.status==='skipped'?!before.profile?'identity':before.basicsDone?'main':'basics':before.step;}
  }else if(input.command==='basics'){
   if((before.profile?.id??null)!==input.profileId)throw withApiError(new DomainError('PROFILE_ERASED','目前成分已改變，請核對後再保存',409));
   if(!before.profile&&(input.fieldsRevision||input.contactRevision))throw withApiError(new DomainError('ONBOARDING_CHANGED','成分資料版本不符，請重新核對',409));
   // The normal group profile creator preserves pending recovery, name and
   // ownership rules. Creation, fields, contact and progress commit together.
   const profileId=before.profile?.id??createGroupBlankProfile(db,context,time.toISOString());
   const fields=ownGroupMusicFields(db,context);
   saveGroupMusicFields(db,context,{profileId,musicEpoch:input.musicEpoch,revision:input.fieldsRevision,name:input.name,note:fields.note,gender:input.gender,genderPublic:input.genderPublic},time,enabledDefault,hookError);
   saveGroupMusicContact(db,context,{profileId,musicEpoch:input.musicEpoch,revision:input.contactRevision,contactQQ:input.contactQQ},time);
   next.basicsDone=true;next.status='in_progress';next.step='main';
  }else if(input.command==='progress'){
   if(input.step==='complete'||input.step==='anime')requireGroupActivityMusicAccess(db,context);
   next.step=input.step;next.status=input.step==='complete'||input.step==='anime'?before.profile?.selections.length?'completed':'skipped':'in_progress';
  }else if(input.command==='finish'){
   requireGroupActivityMusicAccess(db,context);next.status=before.profile?.selections.length?'completed':'skipped';next.step='complete';
  }else{next.reminder=input.reminder;next.reminderAfter=input.reminder==='snoozed'?new Date(time.getTime()+7*86400000).toISOString():null;}
  const profile=getGroupProfile(db,context),details=StoredOnboarding.parse({version:1,profileId:profile?.id??null,musicEpoch:before.musicEpoch,basicsDone:next.basicsDone,status:next.status,step:next.step,reminder:next.reminder,reminderAfter:next.reminderAfter});
  const id=(db.prepare('SELECT COALESCE((SELECT last_id FROM group_onboarding_sequence WHERE group_id=?),0)+1 AS id').get(context.groupId) as {id:number}).id;
  db.prepare('INSERT INTO group_onboarding_progress VALUES(?,?,?,?,?,?,?,NULL,NULL)').run(context.groupId,context.actorId,id,profile?.id??null,before.musicEpoch,JSON.stringify(details),time.toISOString());
  return groupOnboardingState(db,context);
 },true);
}
export function registerGroupOnboarding(app:FastifyInstance,db:DB,security:Security,now:()=>Date,enabledDefault=false){
 app.get('/api/v2/groups/:groupId/me/onboarding',async(request,reply)=>{const {groupId}=GroupPath.parse(request.params);reply.header('Cache-Control','no-store');return groupOnboardingState(db,groupMemberRead(db,security,request,groupId).context);});
 app.get('/api/v2/groups/:groupId/music-access',async(request,reply)=>{const {groupId}=GroupPath.parse(request.params);reply.header('Cache-Control','no-store');return groupMusicAccess(db,groupMemberRead(db,security,request,groupId).context);});
 app.post('/api/v2/groups/:groupId/me/onboarding',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),input=OnboardingCommand.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']);reply.header('Cache-Control','no-store');
  return db.transaction(()=>{
   const result=groupMutation(db,security,request,reply,groupId,'POST me/onboarding',input,context=>saveGroupOnboarding(db,context,input,now(),enabledDefault,id=>request.log.error({eventId:id},'Nickname bot hook failed; group write preserved')),now(),context=>{
    if(groupMusicEpoch(db,context)!==input.musicEpoch)throw withApiError(new DomainError('PROFILE_ERASED','成分已刪除、重建或移交，請重新開啟引導',409));
   },(context,raw)=>{const result=Onboarding.parse(raw);if((getGroupProfile(db,context)?.id??null)!==(result.profile?.id??null))throw withApiError(new DomainError('PROFILE_ERASED','成分已刪除、重建或移交，請重新開啟引導',409));});
   if(result.profile)db.prepare('INSERT INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?) ON CONFLICT(group_id,user_id,request_key) DO NOTHING').run(groupId,groupMemberRead(db,security,request,groupId).user.id,key,result.profile.id);
   return result;
  }).immediate();
 });
}
