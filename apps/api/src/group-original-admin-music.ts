import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {AdminMusicHistory,AdminMusicSearch,PreviewMusicLink,SaveMusicLink,ResetMusicPin,MusicPinResultRequest,SignedCursorQuery,PositiveCursorQuery} from '@qgroup/contracts';
import {MusicProfilePath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import type {AdminSecurity} from './admin-security';
import {hash} from './security';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalAdminMusicProfile} from './group-original-privacy';
import {groupMusicProfileActiveSQL} from './group-music-profile-data';

/** The retained original credential and receipt namespace must not be replaced
 * by an explicit group's administrator context. Every business row remains scoped. */
export function registerOriginalAdminMusic(app:FastifyInstance,db:DB,admin:AdminSecurity,now:()=>Date,binding:OriginalAdministrationBinding){
 const bound={onRequest:binding.onRequest},group=(request:FastifyRequest)=>originalAdministrationGroup(db,binding,request);
 const profile=(request:FastifyRequest,id:string)=>originalAdminMusicProfile(db,binding,request,id);
 const id=(request:FastifyRequest)=>MusicProfilePath.parse(request.params).id;
 function preview(request:FastifyRequest,profileId:string,targetUserId:string|null){
  const groupId=group(request),music=profile(request,profileId);
  const target=targetUserId===null?null:db.prepare(`SELECT u.id,u.nickname FROM users u JOIN group_memberships m ON m.user_id=u.id
   WHERE m.group_id=? AND m.status='active' AND u.id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=u.id)`).get(groupId,targetUserId) as {id:string;nickname:string}|undefined;
  if(target===undefined)throw withApiError(new DomainError('USER_NOT_FOUND','目標帳號不存在或已關閉',404));
  if(target){const existing=db.prepare(`SELECT p.id FROM music_profiles p WHERE p.group_id=? AND p.user_id=? AND ${groupMusicProfileActiveSQL()}`).get(groupId,target.id) as {id:string}|undefined;
   if(existing&&existing.id!==music.id)throw withApiError(new DomainError('PROFILE_EXISTS','目標帳號已有另一份成分，請先核對並解除原關聯；不會覆蓋或合併',409));}
  const epochs=[music.owner?.id,target?.id].map(userId=>userId?(db.prepare('SELECT epoch FROM music_account_epochs WHERE group_id=? AND user_id=?').get(groupId,userId)??null):null);
  return {profile:music,target:target??null,revision:hash(JSON.stringify({music,target,epochs}))};
 }
 function retireIdentity(groupId:string,legacyKey:string,tables:readonly string[],status:string){
  const slots=tables.map(()=>'?').join(',');
  db.prepare(`UPDATE migration_map SET status=? WHERE source='music-identity' AND EXISTS(
   SELECT 1 FROM music_legacy_identity i JOIN group_music_identity_sources x ON x.group_id=i.group_id AND x.table_name=i.table_name AND x.row_number=i.row_number
   WHERE i.group_id=? AND i.table_name IN (${slots}) AND json_extract(i.payload_json,'$.qq')=?
   AND i.table_name=migration_map.entity_type AND CAST(i.row_number AS TEXT)=migration_map.source_id
   AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)`).run(status,groupId,...tables,legacyKey);
  db.prepare(`DELETE FROM music_legacy_identity WHERE group_id=? AND table_name IN (${slots}) AND json_extract(payload_json,'$.qq')=?`).run(groupId,...tables,legacyKey);
 }
 function retireClaims(groupId:string,profileId:string){
  const pending=db.prepare('SELECT attempt_id FROM music_claim_intents WHERE group_id=? AND profile_id=? AND id!=?').all(groupId,profileId,'') as {attempt_id:string|null}[];
  for(const row of pending)if(row.attempt_id)db.prepare("UPDATE login_attempts SET status='failed',union_id='' WHERE id=? AND status IN('pending','exchanging','verified')").run(row.attempt_id);
  db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND profile_id=? AND id!=?').run(groupId,profileId,'');
  const legacy=db.prepare('SELECT legacy_key FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(groupId,profileId) as {legacy_key:string}|undefined;
  if(legacy)retireIdentity(groupId,legacy.legacy_key,['sessions','entry_intents'],'erased');
 }
 function retireOwnership(groupId:string,profileId:string,userIds:(string|null)[]){
  retireClaims(groupId,profileId);
  for(const userId of new Set(userIds.filter((value):value is string=>!!value))){
   db.prepare('INSERT INTO music_account_epochs VALUES(?,?,1) ON CONFLICT(group_id,user_id) DO UPDATE SET epoch=epoch+1').run(groupId,userId);
   const pending=db.prepare('SELECT attempt_id FROM music_claim_intents WHERE group_id=? AND target_user_id=? AND id!=?').all(groupId,userId,'') as {attempt_id:string|null}[];
   for(const row of pending)if(row.attempt_id)db.prepare("UPDATE login_attempts SET status='failed',union_id='' WHERE id=? AND status IN('pending','exchanging','verified')").run(row.attempt_id);
   db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND target_user_id=? AND id!=?').run(groupId,userId,'');
  }
  db.prepare(`UPDATE group_request_results SET response_status=410,response_json=? WHERE group_id=? AND (user_id,request_key) IN
   (SELECT user_id,request_key FROM music_profile_receipts WHERE group_id=? AND profile_id=?)`).run(JSON.stringify({code:'PROFILE_REASSIGNED',message:'成分關聯已變更，請核對目前成分；原操作不會重新保存'}),groupId,groupId,profileId);
 }
 app.post('/api/v2/admin/music/search',bound,async request=>{
  admin.authority(request,true);const input=AdminMusicSearch.parse(request.body),groupId=group(request);
  const name="COALESCE(NULLIF(f.name,''),NULLIF(l.name,''),u.nickname,'未命名成分')";
  const rows=db.prepare(`SELECT p.id,CASE WHEN p.user_id IS NULL THEN 'unlinked' WHEN l.ownership_source='oauth' THEN 'oauth'
   WHEN l.ownership_source IN ('prelink','prelinked','admin_prelinked') THEN 'prelinked' ELSE 'account' END AS status
   FROM music_profiles p LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id
   LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN users u ON u.id=p.user_id
   LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND ${groupMusicProfileActiveSQL()}
   AND (?='' OR instr(lower(p.id),lower(?))>0 OR instr(lower(${name}),lower(?))>0 OR instr(COALESCE(l.legacy_key,''),?)>0
   OR instr(COALESCE(c.contact_qq,''),?)>0 OR instr(COALESCE(p.user_id,''),?)>0) ORDER BY p.id`).all(groupId,...Array(6).fill(input.search)) as {id:string;status:string}[];
  const selected=rows.filter(row=>input.status==='all'||row.status===input.status);
  return {profiles:selected.slice(input.offset,input.offset+20).map(row=>profile(request,row.id)),total:selected.length,offset:input.offset,limit:20};
 });
 app.post('/api/v2/admin/music/:id/link-preview',bound,async request=>db.transaction(()=>{
  admin.authority(request,true);return preview(request,id(request),PreviewMusicLink.parse(request.body).targetUserId);
 }).deferred());
 app.post('/api/v2/admin/music/:id/link',bound,async request=>db.transaction(()=>{
  const access=admin.authority(request,true),profileId=id(request),input=SaveMusicLink.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']);
  const signature=hash('v2:admin:music-link:'+profileId+':'+JSON.stringify(input)),prior=db.prepare('SELECT signature FROM auth_requests WHERE token_hash=? AND request_key=?').get(access.receiptScope,key) as {signature:string}|undefined;
  if(prior){if(prior.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於其他內容',409));return {ok:true};}
  const before=preview(request,profileId,input.targetUserId);
  if(input.revision!==before.revision)throw withApiError(new DomainError('MUSIC_LINK_CHANGED','成分、關聯或目標帳號已有變更，請重新預覽後核對',409));
  admin.preserve(request);const groupId=group(request);
  if((before.profile.owner?.id??null)!==input.targetUserId){const stamp=now().toISOString();
   db.prepare('UPDATE music_profiles SET user_id=?,revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(input.targetUserId,stamp,groupId,profileId);
   db.prepare('UPDATE music_legacy_profiles SET ownership_source=? WHERE group_id=? AND profile_id=?').run(input.targetUserId?'admin_prelinked':'admin_unlinked',groupId,profileId);
   retireOwnership(groupId,profileId,[before.profile.owner?.id??null,input.targetUserId]);
   if(before.profile.legacyKey)retireIdentity(groupId,before.profile.legacyKey,['links','prelinks','link_overrides'],'ownership_superseded');
   db.prepare('INSERT INTO music_ownership_history(group_id,profile_id,revision,actor_ref,before_user_id,after_user_id,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(groupId,profileId,before.profile.revision+1,access.actorRef,before.profile.owner?.id??null,input.targetUserId,input.reason,stamp);
  }
  db.prepare('INSERT INTO auth_requests VALUES(?,?,?,?,?)').run(access.receiptScope,key,signature,'{"ok":true}',now().toISOString());return {ok:true};
 }).immediate());
 app.get('/api/v2/admin/music/:id/history',bound,async request=>{
  admin.authority(request);const profileId=id(request);profile(request,profileId);const {before}=SignedCursorQuery.parse(request.query),groupId=group(request);
  const rows=db.prepare(`SELECT * FROM(
   SELECT h.id,h.revision,h.before_user_id AS beforeUserId,h.after_user_id AS afterUserId,h.reason,h.created_at AS createdAt,
   CASE WHEN h.actor_ref LIKE 'account:%' THEN COALESCE(u.nickname,'帳號管理員') ELSE '救援憑證' END AS actor,'unified' AS source,NULL AS legacyId,NULL AS createdSeconds
   FROM music_ownership_history h LEFT JOIN users u ON h.actor_ref='account:'||u.id WHERE h.group_id=? AND h.profile_id=?
   UNION ALL SELECT i.row_number-9007199254740991,NULL,NULLIF(json_extract(i.payload_json,'$.before_user_id'),''),NULLIF(json_extract(i.payload_json,'$.after_user_id'),''),'',json_extract(i.payload_json,'$.created'),
   CASE WHEN json_extract(i.payload_json,'$.actor') LIKE 'account:%' THEN COALESCE(u.nickname,'帳號管理員') ELSE '舊版管理員' END,'legacy',json_extract(i.payload_json,'$.id'),json_extract(i.payload_json,'$.created')
   FROM music_legacy_identity i JOIN music_legacy_profiles l ON l.group_id=i.group_id AND l.legacy_key=json_extract(i.payload_json,'$.qq') LEFT JOIN users u ON json_extract(i.payload_json,'$.actor')='account:'||u.id
   WHERE i.group_id=? AND i.table_name='link_audit' AND l.profile_id=?) WHERE id<? ORDER BY id DESC LIMIT 51`).all(groupId,profileId,groupId,profileId,before) as {id:number;source:string;createdAt:string|number;createdSeconds:number|null;legacyId:number|null}[];
  const invalid=()=>withApiError(new DomainError('MUSIC_HISTORY_INVALID','原關聯歷史格式異常，請聯絡管理員核對來源；原資料保留',503));
  const history=rows.slice(0,50).map(row=>{if(row.source==='unified')return row;if(typeof row.createdSeconds!=='number'||!Number.isFinite(row.createdSeconds)||row.createdSeconds<0||row.createdSeconds>8640000000000||!Number.isSafeInteger(row.legacyId)||row.legacyId!<1)throw invalid();return {...row,createdAt:new Date(row.createdSeconds*1000).toISOString()};});
  const result=AdminMusicHistory.safeParse({history,nextCursor:rows.length>50?rows[49]!.id:null});if(!result.success)throw invalid();return result.data;
 });
 app.post('/api/v2/admin/music/:id/pin',{...bound,config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async request=>db.transaction(()=>{
  const access=admin.authority(request,true),profileId=id(request),input=ResetMusicPin.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']);
  const signature=hash('v2:POST:/admin/music/'+profileId+'/pin:'+JSON.stringify(input)),prior=db.prepare('SELECT signature FROM auth_requests WHERE token_hash=? AND request_key=?').get(access.receiptScope,key) as {signature:string}|undefined;
  if(prior){if(prior.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於其他內容',409));return {ok:true};}
  const before=profile(request,profileId);
  if(!/^[0-9]{4,12}$/.test(before.legacyKey))throw withApiError(new DomainError('PIN_NOT_SUPPORTED','只有原數字 QQ 成分使用找回口令；此成分請用帳號登入或核對關聯',409));
  if(before.revision!==input.revision)throw withApiError(new DomainError('MUSIC_PIN_CHANGED','成分、口令或關聯已有變更，請核對目前資料後再重設',409));
  admin.preserve(request);const groupId=group(request),stamp=now().toISOString();
  db.prepare('UPDATE music_legacy_profiles SET pin_hash=? WHERE group_id=? AND profile_id=?').run(hash('jpm-pin|'+input.pin),groupId,profileId);
  db.prepare('UPDATE music_profiles SET revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(stamp,groupId,profileId);retireClaims(groupId,profileId);
  db.prepare('INSERT INTO music_pin_history(group_id,profile_id,revision,user_id,actor_ref,reason,created_at) VALUES(?,?,?,?,?,?,?)').run(groupId,profileId,before.revision+1,before.owner?.id??null,access.actorRef,input.reason,stamp);
  db.prepare('INSERT INTO auth_requests VALUES(?,?,?,?,?)').run(access.receiptScope,key,signature,JSON.stringify({ok:true,operation:'music_pin_reset',profileId}),stamp);return {ok:true};
 }).immediate());
 app.post('/api/v2/admin/music/:id/pin-result',bound,async request=>{
  const access=admin.authority(request,true),profileId=id(request),input=MusicPinResultRequest.parse(request.body),prior=db.prepare('SELECT response_json FROM auth_requests WHERE token_hash=? AND request_key=?').get(access.receiptScope,input.requestId) as {response_json:string}|undefined;
  if(!prior)return {status:'not_found'};const result=JSON.parse(prior.response_json) as {operation?:string;profileId?:string};
  if(result.operation!=='music_pin_reset'||result.profileId!==profileId)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於其他內容',409));return {status:'completed'};
 });
 app.get('/api/v2/admin/music/:id/pin-history',bound,async request=>{
  admin.authority(request);const profileId=id(request);profile(request,profileId);const {before}=PositiveCursorQuery.parse(request.query);
  const rows=db.prepare(`SELECT h.id,h.revision,h.reason,h.created_at AS createdAt,CASE WHEN h.actor_ref LIKE 'account:%' THEN COALESCE(u.nickname,'帳號管理員') ELSE '救援憑證' END AS actor
   FROM music_pin_history h LEFT JOIN users u ON h.actor_ref='account:'||u.id WHERE h.group_id=? AND h.profile_id=? AND h.id<? ORDER BY h.id DESC LIMIT 51`).all(group(request),profileId,before) as {id:number}[];
  return {history:rows.slice(0,50),nextCursor:rows.length>50?rows[49]!.id:null};
 });
}
