import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,readGroupAccountProfile,type DB,type GroupContext} from '@qgroup/database';
import {SaveMusicFields,SaveMusicContact,MusicFields,MusicContact} from '@qgroup/contracts';
import {GroupPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError,musicNameKey} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import {normalizeMusicFields} from './music-fields';
import {groupMusicEpoch} from './group-music-repository';
import {groupMusicNameSQL,groupMusicNameJoins,groupMusicProfileActiveSQL,ownGroupMusicFields,ownGroupMusicContact} from './group-music-profile-data';
import {saveGroupRosterNickname} from './group-account-nickname';
import {groupMemberRead,groupMutation} from './group-security';
import {authorizeGroupMusicResult,recordGroupMusicOperation,readGroupMusicResult,type GroupMusicOperation} from './group-music-results';
import type {Security} from './security';
export function saveGroupMusicFields(db:DB,context:GroupContext,input:z.infer<typeof SaveMusicFields>,time:Date,enabledDefault=false,hookError:(id:string)=>void=()=>{}){
 return withGroupTransaction(db,context,()=>{const before=ownGroupMusicFields(db,context);if(input.profileId!==before.profileId||input.musicEpoch!==groupMusicEpoch(db,context))throw withApiError(new DomainError('PROFILE_ERASED','成分已刪除、重建或移交，請重新開啟目前成分',409));if(input.revision!==before.revision)throw withApiError(new DomainError('MUSIC_FIELDS_CHANGED','成分資料已變更；輸入仍保留，請核對目前資料後再保存',409));
  const next=normalizeMusicFields(input,before);if(next.name!==before.name){const names=db.prepare(`SELECT ${groupMusicNameSQL} AS name FROM music_profiles p ${groupMusicNameJoins} WHERE p.group_id=? AND ${groupMusicProfileActiveSQL()} AND p.id!=?`).all(context.groupId,before.profileId) as {name:string}[];if(names.some(row=>musicNameKey(row.name)===musicNameKey(next.name)))throw withApiError(new DomainError('MUSIC_NAME_IN_USE','此成分稱呼已被使用，請更換；如為你的成分，請先找回',409));}
  const canSyncName=!!musicNameKey(next.name)&&Array.from(next.name).length<=24&&!/[\x00-\x1f\x7f]/.test(next.name),accountChanged=canSyncName&&readGroupAccountProfile(db,context).nickname!==next.name;
  if(canSyncName)saveGroupRosterNickname(db,context,next.name,()=>time,enabledDefault,hookError,next.name!==before.name);
  const stamp=time.toISOString();if(accountChanged||next.name!==before.name||next.note!==before.note||next.gender!==before.gender||next.genderPublic!==before.genderPublic){next.noteAt=next.note!==before.note?next.note?time.getTime()/1000:0:before.noteAt;
   db.prepare('INSERT INTO music_profile_fields(group_id,profile_id,name,note,note_at,gender,gender_public,revision,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(group_id,profile_id) DO UPDATE SET name=excluded.name,note=excluded.note,note_at=excluded.note_at,gender=excluded.gender,gender_public=excluded.gender_public,revision=excluded.revision,updated_at=excluded.updated_at').run(context.groupId,before.profileId,next.name,next.note,next.noteAt,next.gender,Number(next.genderPublic),before.revision+1,stamp);
   db.prepare('UPDATE music_profiles SET revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(stamp,context.groupId,before.profileId);db.prepare('INSERT INTO music_field_history(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)').run(context.groupId,before.profileId,before.revision+1,context.actorId,JSON.stringify(before),JSON.stringify({profileId:before.profileId,...next,revision:before.revision+1}),stamp);
  }return ownGroupMusicFields(db,context);
 },true);
}
export function saveGroupMusicContact(db:DB,context:GroupContext,input:z.infer<typeof SaveMusicContact>,time:Date){
 return withGroupTransaction(db,context,()=>{const before=ownGroupMusicContact(db,context);if(input.profileId!==before.profileId||input.musicEpoch!==groupMusicEpoch(db,context))throw withApiError(new DomainError('PROFILE_ERASED','成分已刪除或重建，請重新開啟目前成分',409));if(input.revision!==before.revision)throw withApiError(new DomainError('CONTACT_CHANGED','聯絡 QQ 已變更；請核對目前資料後再保存',409));if(input.contactQQ!==before.contactQQ&&before.source==='legacy')throw withApiError(new DomainError('LEGACY_CONTACT_FIXED','此 QQ 僅由管理員更正',409));
  const duplicate=input.contactQQ&&db.prepare(`SELECT 1 FROM music_profile_contacts WHERE group_id=? AND contact_qq=? AND profile_id!=? UNION ALL SELECT 1 FROM music_legacy_identity i WHERE i.group_id=? AND i.table_name='profile_contacts' AND json_extract(i.payload_json,'$.number')=? AND NOT EXISTS(SELECT 1 FROM music_legacy_profiles l WHERE l.group_id=i.group_id AND l.legacy_key=json_extract(i.payload_json,'$.qq')) LIMIT 1`).get(context.groupId,input.contactQQ,before.profileId,context.groupId,input.contactQQ);if(duplicate)throw withApiError(new DomainError('CONTACT_IN_USE','此 QQ 已有成分資料，請找回原成分或聯絡管理員核對',409));
  const stamp=time.toISOString();if(input.contactQQ!==before.contactQQ){db.prepare("INSERT INTO music_profile_contacts(group_id,profile_id,contact_qq,source,revision,updated_at) VALUES(?,?,?,'self_reported',?,?) ON CONFLICT(group_id,profile_id) DO UPDATE SET contact_qq=excluded.contact_qq,revision=excluded.revision,updated_at=excluded.updated_at").run(context.groupId,before.profileId,input.contactQQ,before.revision+1,stamp);db.prepare('UPDATE music_legacy_profiles SET contact_qq=? WHERE group_id=? AND profile_id=?').run(input.contactQQ,context.groupId,before.profileId);db.prepare('UPDATE music_profiles SET revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(stamp,context.groupId,before.profileId);const after=ownGroupMusicContact(db,context);db.prepare('INSERT INTO music_contact_history(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)').run(context.groupId,before.profileId,after.revision,context.actorId,JSON.stringify(before),JSON.stringify(after),stamp);}
  return ownGroupMusicContact(db,context);
 },true);
}
export function registerGroupMusicFields(app:FastifyInstance,db:DB,security:Security,now:()=>Date,enabledDefault=false){
 app.get('/api/v2/groups/:groupId/me/music/fields',async request=>{const {groupId}=GroupPath.parse(request.params);return ownGroupMusicFields(db,groupMemberRead(db,security,request,groupId).context);});
 app.get('/api/v2/groups/:groupId/me/music/contact',async request=>{const {groupId}=GroupPath.parse(request.params);return ownGroupMusicContact(db,groupMemberRead(db,security,request,groupId).context);});
 app.put('/api/v2/groups/:groupId/me/music/fields',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),input=SaveMusicFields.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();return db.transaction(()=>{const result=groupMutation(db,security,request,reply,groupId,'PUT me/music/fields',input,context=>saveGroupMusicFields(db,context,input,time,enabledDefault,id=>request.log.error({eventId:id},'Nickname bot hook failed; group write preserved')),time,()=>{},(context,result)=>{MusicFields.parse(result);authorizeGroupMusicResult(db,context,result.profileId,input.musicEpoch);});const {context}=groupMemberRead(db,security,request,groupId);record(db,context,key,result.profileId,'fields',input.musicEpoch);return result;}).immediate();
 });
 app.put('/api/v2/groups/:groupId/me/music/contact',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),input=SaveMusicContact.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();return db.transaction(()=>{const result=groupMutation(db,security,request,reply,groupId,'PUT me/music/contact',input,context=>saveGroupMusicContact(db,context,input,time),time,()=>{},(context,result)=>{MusicContact.parse(result);authorizeGroupMusicResult(db,context,result.profileId,input.musicEpoch);});const {context}=groupMemberRead(db,security,request,groupId);record(db,context,key,result.profileId,'contact',input.musicEpoch);return result;}).immediate();
 });
 app.get('/api/v2/groups/:groupId/me/music/operation-results/:requestId',async request=>{const {groupId,requestId}=GroupRequestIdPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId),result=readGroupMusicResult(db,context,requestId);return result?{state:'completed' as const,...result}:{state:'not_found' as const};});
}
function record(db:DB,context:GroupContext,key:string,profileId:string,operation:GroupMusicOperation,epoch:number){
 db.prepare('INSERT INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?) ON CONFLICT(group_id,user_id,request_key) DO NOTHING').run(context.groupId,context.actorId,key,profileId);recordGroupMusicOperation(db,context,key,profileId,operation,epoch);
}
