import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {AdminMusicProfile,AdminMusicProfiles,AdminMusicSearch,AdminMusicLinkPreview,PreviewMusicLink,SaveMusicLink,AdminMusicHistory,AdminMusicPinHistory,ResetMusicPin,MusicPinResultRequest,SignedCursorQuery,PositiveCursorQuery,EmptyHttpQuery} from '@qgroup/contracts';
import {GroupMusicProfilePath,GroupPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {hash,type Security} from './security';
import {withApiError} from './error-display';
import {groupMemberRead,groupMutation,requireContextAdmin} from './group-security';
import {groupMusicNameSQL,groupMusicNameJoins,groupMusicProfileActiveSQL} from './group-music-profile-data';
import {invalidateGroupMusicOwnership,invalidateGroupMusicClaimProofs,supersedeGroupMusicOwnership} from './group-music-ownership';

type Profile=z.infer<typeof AdminMusicProfile>;
type Row={id:string;name:string;legacyKey:string;contactQQ:string;hasPin:number;userId:string|null;nickname:string|null;revision:number;status:Profile['status']};
const projection=`SELECT p.id,${groupMusicNameSQL} AS name,COALESCE(l.legacy_key,'') AS legacyKey,COALESCE(c.contact_qq,'') AS contactQQ,
 CASE WHEN l.pin_hash!='' THEN 1 ELSE 0 END AS hasPin,p.user_id AS userId,u.nickname,p.revision,
 CASE WHEN p.user_id IS NULL THEN 'unlinked' WHEN l.ownership_source='oauth' THEN 'oauth'
 WHEN l.ownership_source IN('prelink','prelinked','admin_prelinked') THEN 'prelinked' ELSE 'account' END AS status
 FROM music_profiles p ${groupMusicNameJoins} LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id`;
const profileMissing=()=>withApiError(new DomainError('PROFILE_NOT_FOUND','成分不存在或已刪除',404));
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
function serialize(db:DB,context:GroupContext,row:Row):Profile{
 return AdminMusicProfile.parse({...row,hasPin:!!row.hasPin,owner:row.userId?{id:row.userId,nickname:row.nickname??'未設定稱呼'}:null,
  selections:db.prepare(`SELECT s.entry_id AS entryId,e.name,e.kind,s.level FROM music_selections s JOIN music_entries e ON e.group_id=s.group_id AND e.id=s.entry_id WHERE s.group_id=? AND s.profile_id=? ORDER BY s.position`).all(context.groupId,row.id)});
}
export function adminGroupMusicProfile(db:DB,context:GroupContext,id:string,includeRetired=false){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const row=db.prepare(projection+` WHERE p.group_id=? AND p.id=? AND ${includeRetired?'p.erased_at IS NULL':groupMusicProfileActiveSQL()}`).get(context.groupId,id) as Row|undefined;if(!row)throw profileMissing();return serialize(db,context,row);});
}
export function searchAdminGroupMusic(db:DB,context:GroupContext,input:z.infer<typeof AdminMusicSearch>){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);
  const sql='SELECT * FROM ('+projection+` WHERE p.group_id=? AND ${groupMusicProfileActiveSQL()} AND (?='' OR instr(lower(p.id),lower(?))>0 OR instr(lower(${groupMusicNameSQL}),lower(?))>0 OR instr(COALESCE(l.legacy_key,''),?)>0 OR instr(COALESCE(c.contact_qq,''),?)>0 OR instr(COALESCE(p.user_id,''),?)>0)) WHERE (?='all' OR status=?)`,values=[context.groupId,...Array(6).fill(input.search),input.status,input.status];
  const total=(db.prepare('SELECT count(*) n FROM ('+sql+')').get(...values) as {n:number}).n,rows=db.prepare(sql+' ORDER BY id LIMIT 20 OFFSET ?').all(...values,input.offset) as Row[];
  return AdminMusicProfiles.parse({profiles:rows.map(row=>serialize(db,context,row)),total,offset:input.offset,limit:20});
 });
}
export function previewAdminGroupMusicLink(db:DB,context:GroupContext,id:string,targetUserId:string|null){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const profile=adminGroupMusicProfile(db,context,id);
  // Platform account existence is insufficient: the target must already have this group's qualification.
  const target=targetUserId===null?null:db.prepare(`SELECT m.user_id AS id,p.nickname,m.revision AS membershipRevision,p.revision AS nicknameRevision
   FROM group_memberships m JOIN group_member_profiles p ON p.group_id=m.group_id AND p.user_id=m.user_id WHERE m.group_id=? AND m.user_id=? AND m.status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=m.user_id)`).get(context.groupId,targetUserId) as {id:string;nickname:string;membershipRevision:number;nicknameRevision:number}|undefined;
  if(target===undefined)throw withApiError(new DomainError('USER_NOT_FOUND','目標帳號不存在或已關閉',404));
  if(target&&db.prepare('SELECT 1 FROM music_profiles p WHERE p.group_id=? AND p.user_id=? AND p.id!=? AND p.erased_at IS NULL').get(context.groupId,target.id,id))throw withApiError(new DomainError('PROFILE_EXISTS','目標帳號已有另一份成分，請先核對並解除原關聯；不會覆蓋或合併',409));
  const epochs=[profile.owner?.id,target?.id].map(userId=>userId?(db.prepare('SELECT epoch FROM music_account_epochs WHERE group_id=? AND user_id=?').get(context.groupId,userId)??null):null);
  return AdminMusicLinkPreview.parse({profile,target,revision:hash(JSON.stringify([context.groupId,profile,target,epochs]))});
 });
}
export function saveAdminGroupMusicLink(db:DB,context:GroupContext,id:string,input:z.infer<typeof SaveMusicLink>,time:Date){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const before=previewAdminGroupMusicLink(db,context,id,input.targetUserId);
  if(input.revision!==before.revision)throw withApiError(new DomainError('MUSIC_LINK_CHANGED','成分、關聯或目標帳號已有變更，請重新預覽後核對',409));
  let historyId:number|null=null,revision=before.profile.revision;
  if((before.profile.owner?.id??null)!==input.targetUserId){const stamp=time.toISOString();revision++;
   db.prepare('UPDATE music_profiles SET user_id=?,revision=?,updated_at=? WHERE group_id=? AND id=?').run(input.targetUserId,revision,stamp,context.groupId,id);
   db.prepare('UPDATE music_legacy_profiles SET ownership_source=? WHERE group_id=? AND profile_id=?').run(input.targetUserId?'admin_prelinked':'admin_unlinked',context.groupId,id);
   invalidateGroupMusicOwnership(db,context,id,[before.profile.owner?.id??null,input.targetUserId]);
   if(before.profile.legacyKey)supersedeGroupMusicOwnership(db,context,before.profile.legacyKey);
   historyId=Number(db.prepare('INSERT INTO music_ownership_history(group_id,profile_id,revision,actor_ref,before_user_id,after_user_id,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(context.groupId,id,revision,'account:'+context.actorId,before.profile.owner?.id??null,input.targetUserId,input.reason,stamp).lastInsertRowid);
  }
  return {historyId,revision};
 },true);
}
export function resetAdminGroupMusicPin(db:DB,context:GroupContext,id:string,input:z.infer<typeof ResetMusicPin>,time:Date){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const before=adminGroupMusicProfile(db,context,id);
  if(!/^[0-9]{4,12}$/.test(before.legacyKey))throw withApiError(new DomainError('PIN_NOT_SUPPORTED','只有原數字 QQ 成分使用找回口令；此成分請用帳號登入或核對關聯',409));
  if(before.revision!==input.revision)throw withApiError(new DomainError('MUSIC_PIN_CHANGED','成分、口令或關聯已有變更，請核對目前資料後再重設',409));
  const stamp=time.toISOString(),revision=before.revision+1;
  db.prepare('UPDATE music_legacy_profiles SET pin_hash=? WHERE group_id=? AND profile_id=?').run(hash('jpm-pin|'+input.pin),context.groupId,id);
  db.prepare('UPDATE music_profiles SET revision=?,updated_at=? WHERE group_id=? AND id=?').run(revision,stamp,context.groupId,id);invalidateGroupMusicClaimProofs(db,context,id);
  const historyId=Number(db.prepare('INSERT INTO music_pin_history(group_id,profile_id,revision,user_id,actor_ref,reason,created_at) VALUES(?,?,?,?,?,?,?)').run(context.groupId,id,revision,before.owner?.id??null,'account:'+context.actorId,input.reason,stamp).lastInsertRowid);
  return {historyId,revision};
 },true);
}
export function groupMusicOwnershipHistory(db:DB,context:GroupContext,id:string,before:number){
 return withGroupTransaction(db,context,()=>{adminGroupMusicProfile(db,context,id);
  const rows=db.prepare(`SELECT * FROM (
   SELECT h.id,h.revision,h.before_user_id AS beforeUserId,h.after_user_id AS afterUserId,h.reason,h.created_at AS createdAt,
    CASE WHEN h.actor_ref LIKE 'account:%' THEN COALESCE(u.nickname,'帳號管理員') ELSE '救援憑證' END AS actor,'unified' AS source,NULL AS legacyId,NULL AS createdSeconds
   FROM music_ownership_history h LEFT JOIN group_member_profiles u ON u.group_id=h.group_id AND h.actor_ref='account:'||u.user_id WHERE h.group_id=? AND h.profile_id=?
   UNION ALL
   SELECT i.row_number-9007199254740991,NULL,NULLIF(json_extract(i.payload_json,'$.before_user_id'),''),NULLIF(json_extract(i.payload_json,'$.after_user_id'),''),'',json_extract(i.payload_json,'$.created'),
    CASE WHEN json_extract(i.payload_json,'$.actor') LIKE 'account:%' THEN COALESCE(u.nickname,'帳號管理員') ELSE '舊版管理員' END,'legacy',json_extract(i.payload_json,'$.id'),json_extract(i.payload_json,'$.created')
   FROM music_legacy_identity i JOIN music_legacy_profiles l ON l.group_id=i.group_id AND l.legacy_key=json_extract(i.payload_json,'$.qq') LEFT JOIN group_member_profiles u ON u.group_id=i.group_id AND json_extract(i.payload_json,'$.actor')='account:'||u.user_id
   WHERE i.group_id=? AND i.table_name='link_audit' AND l.profile_id=?) WHERE id<? ORDER BY id DESC LIMIT 51`).all(context.groupId,id,context.groupId,id,before) as {id:number;createdAt:number|string;source:string;createdSeconds:number|null;legacyId:number|null}[];
  const invalid=()=>withApiError(new DomainError('MUSIC_HISTORY_INVALID','原關聯歷史格式異常，請聯絡管理員核對來源；原資料保留',503));
  const history=rows.slice(0,50).map(row=>{if(row.source==='unified')return row;if(typeof row.createdSeconds!=='number'||!Number.isFinite(row.createdSeconds)||row.createdSeconds<0||row.createdSeconds>8640000000000||!Number.isSafeInteger(row.legacyId)||row.legacyId!<1)throw invalid();return {...row,createdAt:new Date(row.createdSeconds*1000).toISOString()};});
  const result=AdminMusicHistory.safeParse({history,nextCursor:rows.length>50?rows[49]!.id:null});if(!result.success)throw invalid();return result.data;
 });
}
export function groupMusicPinHistory(db:DB,context:GroupContext,id:string,before:number){
 return withGroupTransaction(db,context,()=>{adminGroupMusicProfile(db,context,id);const rows=db.prepare(`SELECT h.id,h.revision,h.reason,h.created_at AS createdAt,CASE WHEN h.actor_ref LIKE 'account:%' THEN COALESCE(u.nickname,'帳號管理員') ELSE '救援憑證' END AS actor
   FROM music_pin_history h LEFT JOIN group_member_profiles u ON u.group_id=h.group_id AND h.actor_ref='account:'||u.user_id WHERE h.group_id=? AND h.profile_id=? AND h.id<? ORDER BY h.id DESC LIMIT 51`).all(context.groupId,id,before) as {id:number}[];
  return AdminMusicPinHistory.parse({history:rows.slice(0,50),nextCursor:rows.length>50?rows[49]!.id:null});
 });
}
export function readGroupMusicAdminResult(db:DB,context:GroupContext,key:string,operation?:'link'|'pin',profileId?:string){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const row=db.prepare(`SELECT o.*,r.response_json,r.response_status FROM group_music_admin_operations o JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId,context.actorId,key) as {operation:'link'|'pin';profile_id:string;history_id:number|null;profile_revision:number;response_json:string;response_status:number}|undefined;
  if(!row)return undefined;if((operation&&row.operation!==operation)||(profileId&&row.profile_id!==profileId)||row.response_status!==200||row.response_json!=='{"ok":true}')throw conflict();
  if(row.history_id!==null){const table=row.operation==='link'?'music_ownership_history':'music_pin_history';if(!db.prepare('SELECT 1 FROM '+table+' WHERE group_id=? AND id=? AND profile_id=? AND revision=? AND actor_ref=?').get(context.groupId,row.history_id,row.profile_id,row.profile_revision,'account:'+context.actorId))throw conflict();}
  return {operation:row.operation,profileId:row.profile_id,result:{ok:true as const}};
 });
}
export function registerGroupAdminMusic(app:FastifyInstance,db:DB,security:Security,now:()=>Date){
 app.post('/api/v2/groups/:groupId/admin/music/search',async(request,reply)=>{security.memberWrite(request);const {groupId}=GroupPath.parse(request.params),input=AdminMusicSearch.parse(request.body);reply.header('Cache-Control','no-store');return searchAdminGroupMusic(db,groupMemberRead(db,security,request,groupId).context,input);});
 app.get('/api/v2/groups/:groupId/admin/music/:id',{exposeHeadRoute:false},async(request,reply)=>{const {groupId,id}=GroupMusicProfilePath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');return adminGroupMusicProfile(db,groupMemberRead(db,security,request,groupId).context,id);});
 app.post('/api/v2/groups/:groupId/admin/music/:id/link-preview',async(request,reply)=>{security.memberWrite(request);const {groupId,id}=GroupMusicProfilePath.parse(request.params),input=PreviewMusicLink.parse(request.body);reply.header('Cache-Control','no-store');return previewAdminGroupMusicLink(db,groupMemberRead(db,security,request,groupId).context,id,input.targetUserId);});
 app.post('/api/v2/groups/:groupId/admin/music/:id/link',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId,id}=GroupMusicProfilePath.parse(request.params),input=SaveMusicLink.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();reply.header('Cache-Control','no-store');return db.transaction(()=>{let saved:ReturnType<typeof saveAdminGroupMusicLink>|undefined;
   const result=groupMutation(db,security,request,reply,groupId,'POST admin/music/'+id+'/link',input,context=>{saved=saveAdminGroupMusicLink(db,context,id,input,time);return {ok:true as const};},time,requireContextAdmin,context=>{if(!readGroupMusicAdminResult(db,context,key,'link',id))throw conflict();});
   if(saved){const {context}=groupMemberRead(db,security,request,groupId);withGroupTransaction(db,context,()=>db.prepare('INSERT INTO group_music_admin_operations VALUES(?,?,?,?,?,?,?)').run(groupId,context.actorId,key,'link',id,saved!.historyId,saved!.revision),true);}return result;
  }).immediate();
 });
 app.post('/api/v2/groups/:groupId/admin/music/:id/pin',{config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId,id}=GroupMusicProfilePath.parse(request.params),input=ResetMusicPin.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();reply.header('Cache-Control','no-store');return db.transaction(()=>{let saved:ReturnType<typeof resetAdminGroupMusicPin>|undefined;
   const signedInput={...input,pin:security.privateSignature(JSON.stringify([groupId,id,input]))};
   const result=groupMutation(db,security,request,reply,groupId,'POST admin/music/'+id+'/pin',signedInput,context=>{saved=resetAdminGroupMusicPin(db,context,id,input,time);return {ok:true as const};},time,requireContextAdmin,context=>{if(!readGroupMusicAdminResult(db,context,key,'pin',id))throw conflict();});
   if(saved){const {context}=groupMemberRead(db,security,request,groupId);withGroupTransaction(db,context,()=>db.prepare('INSERT INTO group_music_admin_operations VALUES(?,?,?,?,?,?,?)').run(groupId,context.actorId,key,'pin',id,saved!.historyId,saved!.revision),true);}return result;
  }).immediate();
 });
 app.post('/api/v2/groups/:groupId/admin/music/:id/pin-result',async(request,reply)=>{security.memberWrite(request);const {groupId,id}=GroupMusicProfilePath.parse(request.params),input=MusicPinResultRequest.parse(request.body);reply.header('Cache-Control','no-store');return {status:readGroupMusicAdminResult(db,groupMemberRead(db,security,request,groupId).context,input.requestId,'pin',id)?'completed' as const:'not_found' as const};});
 app.get('/api/v2/groups/:groupId/admin/music/:id/history',{exposeHeadRoute:false},async(request,reply)=>{const {groupId,id}=GroupMusicProfilePath.parse(request.params),{before}=SignedCursorQuery.parse(request.query);reply.header('Cache-Control','no-store');return groupMusicOwnershipHistory(db,groupMemberRead(db,security,request,groupId).context,id,before);});
 app.get('/api/v2/groups/:groupId/admin/music/:id/pin-history',{exposeHeadRoute:false},async(request,reply)=>{const {groupId,id}=GroupMusicProfilePath.parse(request.params),{before}=PositiveCursorQuery.parse(request.query);reply.header('Cache-Control','no-store');return groupMusicPinHistory(db,groupMemberRead(db,security,request,groupId).context,id,before);});
 app.get('/api/v2/groups/:groupId/admin/music-operation-results/:requestId',{exposeHeadRoute:false},async(request,reply)=>{const {groupId,requestId}=GroupRequestIdPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');const result=readGroupMusicAdminResult(db,groupMemberRead(db,security,request,groupId).context,requestId);return result?{state:'completed' as const,...result}:{state:'not_found' as const};});
}
