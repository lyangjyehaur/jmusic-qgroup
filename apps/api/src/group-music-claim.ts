import {timingSafeEqual} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {GROUP_SCHEMA_VERSION,withGroupTransaction,requireGroupAdmission,completeGroupAdmission,type DB,type GroupContext} from '@qgroup/database';
import {StartMusicClaim,ConfirmMusicClaim,MusicClaimQuery,EmptyHttpQuery,type MusicClaimStatus} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import {groupPagePath,DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {hash,type Device,type Security} from './security';
import {groupAuthorityScope,groupWriteScopeMatches,requireGroupReady} from './group-security';
import {withApiError} from './error-display';
import {clientAddress} from './client-address';
import {groupMusicProfileActiveSQL} from './group-music-profile-data';
import {invalidateGroupMusicOwnership} from './group-music-ownership';
import {isOriginalSiteGroup} from './group-legacy-identity';
import {registerMusicClaims} from './music-claim';

type Intent={group_id:string;id:string;current_token_hash:string;target_user_id:string|null;profile_id:string;profile_revision:number;pin_proof:string;input_digest:string;music_epoch:number|null;stage:'pending'|'authorized'|'completed';attempt_id:string|null;app_id:string;subject:string;expires_at:string;created_at:string};
type Legacy={id:string;user_id:string|null;revision:number;name:string;legacy_key:string;pin_hash:string};
type Proof={group_revision:number;policy_revision:number;authority:string;authority_revision:number;actor_id:string;role:string};
const unavailable=()=>withApiError(new DomainError('CLAIM_UNAVAILABLE','找回請求已失效、成分已變更或已有關聯；請重新找回或聯絡管理員',409));
const uid=(device:Device)=>device.kind==='member'?device.id:null;
export function createGroupMusicClaims(db:DB,now:()=>Date,security:Security){
 const epoch=(groupId:string,userId:string)=>(db.prepare('SELECT epoch FROM music_account_epochs WHERE group_id=? AND user_id=?').get(groupId,userId) as {epoch:number}|undefined)?.epoch??0;
 const profile=(groupId:string,id:string)=>db.prepare(`SELECT p.id,p.user_id,p.revision,COALESCE(NULLIF(f.name,''),l.name) AS name,l.legacy_key,l.pin_hash FROM music_profiles p JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id WHERE p.group_id=? AND p.id=? AND ${groupMusicProfileActiveSQL()}`).get(groupId,id) as Legacy|undefined;
 const hasProfile=(groupId:string,userId:string)=>db.prepare('SELECT 1 FROM music_profiles p WHERE p.group_id=? AND p.user_id=? AND p.erased_at IS NULL').get(groupId,userId);
 const context=(device:Device,groupId:string)=>{requireGroupReady(db);return requireGroupAdmission(db,groupId,uid(device),'visitor:'+device.tokenHash);};
 function originalContext(device:Device){
  requireGroupReady(db);
  const source=db.prepare("SELECT b.group_id FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2'").get() as {group_id:string}|undefined;
  if(!source)throw unavailable();return context(device,source.group_id);
 }
 function saveProof(row:Intent,c:GroupContext){
  if(db.prepare('SELECT 1 FROM group_music_claim_authorities WHERE group_id=? AND claim_id=?').get(row.group_id,row.id))
   db.prepare('UPDATE group_music_claim_authorities SET group_revision=?,policy_revision=?,authority=?,authority_revision=?,actor_id=?,role=? WHERE group_id=? AND claim_id=?').run(c.groupRevision,c.policyRevision,c.authority,c.authorityRevision,c.actorId,c.role,row.group_id,row.id);
  else db.prepare('INSERT INTO group_music_claim_authorities VALUES(?,?,?,?,?,?,?,?)').run(row.group_id,row.id,c.groupRevision,c.policyRevision,c.authority,c.authorityRevision,c.actorId,c.role);
 }
 function checkProof(row:Intent,c:GroupContext){
  const proof=db.prepare('SELECT * FROM group_music_claim_authorities WHERE group_id=? AND claim_id=?').get(row.group_id,row.id) as Proof|undefined;
  const original=isOriginalSiteGroup(db,c);
  // Original recovery does not depend on the registration/catalog/music gate
  // switches. Current admission is still checked on every call; a policy
  // revision alone does not revoke a retained device-bound original proof.
  const authorityRevisionMatches=original&&proof?.authority==='admission'
   ?c.authority==='admission'&&proof.authority_revision===proof.policy_revision&&c.authorityRevision===c.policyRevision
   :proof?.authority_revision===c.authorityRevision;
  if(!proof||c.groupId!==row.group_id||proof.group_revision!==c.groupRevision||(!original&&proof.policy_revision!==c.policyRevision)||proof.authority!==c.authority||!authorityRevisionMatches||proof.actor_id!==c.actorId||proof.role!==c.role)throw unavailable();
 }
 function valid(row:Intent,c:GroupContext){
  checkProof(row,c);const p=profile(row.group_id,row.profile_id);
  if(row.expires_at<=now().toISOString()||!p||p.user_id||p.revision!==row.profile_revision||hash('music-claim-pin:'+p.pin_hash)!==row.pin_proof)throw unavailable();
  if(row.target_user_id&&(hasProfile(row.group_id,row.target_user_id)||epoch(row.group_id,row.target_user_id)!==row.music_epoch||db.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(row.target_user_id)))throw unavailable();
  return p;
 }
 function current(device:Device,groupId:string,id?:string){return db.prepare(`SELECT * FROM music_claim_intents WHERE group_id=? AND current_token_hash=? AND target_user_id IS ? ${id?'AND id=?':''} ORDER BY created_at DESC,rowid DESC LIMIT 1`).get(groupId,device.tokenHash,uid(device),...(id?[id]:[])) as Intent|undefined;}
 function clear(device:Device,c:GroupContext,exceptId=''){
  const groupId=c.groupId;
  // The original start replaces the claim, not an already begun account login.
  // Deleting the intent also deletes its proof; a late login cannot claim it.
  if(!isOriginalSiteGroup(db,c)){
   const rows=db.prepare('SELECT attempt_id FROM music_claim_intents WHERE group_id=? AND current_token_hash=? AND id!=?').all(groupId,device.tokenHash,exceptId) as {attempt_id:string|null}[];
   for(const row of rows)if(row.attempt_id)db.prepare("UPDATE login_attempts SET status='failed',union_id='' WHERE id=? AND status IN('pending','exchanging','verified')").run(row.attempt_id);
  }
  db.prepare('DELETE FROM music_claim_intents WHERE group_id=? AND current_token_hash=? AND id!=?').run(groupId,device.tokenHash,exceptId);
 }
 function charge(c:GroupContext,qq:string,ip:string){
  // Wrong PIN and later conflicts consume attempts independently of business rollback.
  return withGroupTransaction(db,c,()=>{const seconds=now().getTime()/1000,qqBucket='qq:'+hash(qq),ipBucket='ip:'+hash(ip);
   const original=isOriginalSiteGroup(db,c);
   db.prepare('DELETE FROM group_music_claim_attempts WHERE group_id=? AND created<?').run(c.groupId,seconds-3600);
   db.prepare(original?'DELETE FROM music_claim_attempts WHERE created<?':"DELETE FROM music_claim_attempts WHERE bucket LIKE 'ip:%' AND created<?").run(seconds-3600);
   const qqCount=(db.prepare('SELECT count(*) n FROM group_music_claim_attempts WHERE group_id=? AND bucket=? AND created>?').get(c.groupId,qqBucket,seconds-3600) as {n:number}).n,ipCount=(db.prepare('SELECT count(*) n FROM music_claim_attempts WHERE bucket=? AND created>?').get(ipBucket,seconds-900) as {n:number}).n;
   if(qqCount>=8||ipCount>=30)throw withApiError(new DomainError('PIN_RATE_LIMIT','找回嘗試過多，請稍後重試或聯絡管理員',429));
   db.prepare('INSERT INTO group_music_claim_attempts VALUES(?,?,?)').run(c.groupId,qqBucket,seconds);
   if(original)db.prepare('INSERT INTO music_claim_attempts VALUES(?,?)').run(qqBucket,seconds);
   db.prepare('INSERT INTO music_claim_attempts VALUES(?,?)').run(ipBucket,seconds);
  },true);
 }
 function status(device:Device,groupId:string,id?:string):z.infer<typeof MusicClaimStatus>{
  const c=context(device,groupId);return withGroupTransaction(db,c,()=>{const row=current(device,groupId,id);if(!row)return {status:'none'};
   let stage:Intent['stage']|'unavailable'=row.stage;const p=profile(groupId,row.profile_id),original=isOriginalSiteGroup(db,c);
   try{if(row.stage==='completed'){if(!original)checkProof(row,c);if(!p||p.user_id!==uid(device)||(!original&&epoch(groupId,uid(device)!)!==row.music_epoch))throw unavailable();}else valid(row,c);}catch{stage='unavailable';}
   // Original status belongs to this exact device and uses only this group's profile.
   // Displaying an expired original request never restores its mutation proof.
   const visible=original||stage!=='unavailable';
   return {status:stage,claimId:row.id,expiresAt:row.expires_at,profileId:visible?row.profile_id:'',name:visible?p?.name??'':'',legacyQQ:visible?p?.legacy_key??'':'',targetNickname:device.kind==='member'?(original?device.nickname:visible?(db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(groupId,device.id) as {nickname:string}|undefined)?.nickname??'':''):''};
  });
 }
 function start(device:Device,c:GroupContext,input:z.infer<typeof StartMusicClaim>){
  if(c.actorId!==(uid(device)??'visitor:'+device.tokenHash))throw unavailable();
  return withGroupTransaction(db,c,()=>{const groupId=c.groupId,original=isOriginalSiteGroup(db,c),signature=original?hash('music-claim:'+input.legacyQQ+':'+hash(input.pin)):security.privateSignature(JSON.stringify([groupId,input])),prior=db.prepare('SELECT * FROM music_claim_intents WHERE group_id=? AND id=?').get(groupId,input.requestId) as Intent|undefined;
   const root=db.prepare("SELECT group_id FROM group_resource_ownership WHERE table_name='music_claim_intents' AND resource_id=?").get(input.requestId) as {group_id:string}|undefined;
   if(root&&(root.group_id!==groupId||(!prior&&!original)))throw withApiError(new DomainError('REQUEST_CONFLICT','這個找回操作編號已用於另一份內容',409));
   if(prior){if(prior.current_token_hash!==device.tokenHash||prior.target_user_id!==uid(device)||prior.input_digest!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個找回操作編號已用於另一份內容',409));if(prior.stage!=='completed')valid(prior,c);return status(device,groupId,prior.id);}
   const legacy=db.prepare(`SELECT profile_id FROM music_legacy_profiles WHERE group_id=? AND legacy_key=?`).get(groupId,input.legacyQQ) as {profile_id:string}|undefined,p=legacy?profile(groupId,legacy.profile_id):undefined,expected=p?.pin_hash??'';
   if(!/^[a-f0-9]{64}$/.test(expected)||!timingSafeEqual(Buffer.from(hash('jpm-pin|'+input.pin),'hex'),Buffer.from(expected,'hex')))throw withApiError(new DomainError('PIN_INVALID','舊帳號或口令不正確；忘記口令請聯絡管理員',403));
   if(!p||p.user_id)throw withApiError(new DomainError('PROFILE_LINKED','此成分已關聯帳號，請使用對應帳號登入；無法登入請聯絡管理員',409));
   if(device.kind==='member'&&hasProfile(groupId,device.id))throw withApiError(new DomainError('PROFILE_EXISTS','目前帳號已有成分，請聯絡管理員核對；原資料不會覆蓋',409));
   clear(device,c);const stamp=now().toISOString();
   db.prepare("INSERT INTO music_claim_intents(group_id,id,current_token_hash,target_user_id,profile_id,profile_revision,pin_proof,input_digest,music_epoch,stage,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?)").run(groupId,input.requestId,device.tokenHash,uid(device),p.id,p.revision,hash('music-claim-pin:'+expected),signature,device.kind==='member'?epoch(groupId,device.id):null,new Date(now().getTime()+600000).toISOString(),stamp);
   saveProof(current(device,groupId,input.requestId)!,c);return status(device,groupId,input.requestId);
  },true);
 }
 function originalClaimGroup(device:Device,id:string){
  requireGroupReady(db);
  const row=db.prepare(`SELECT i.group_id FROM music_claim_intents i JOIN group_legacy_browser_sources b ON b.group_id=i.group_id AND b.namespace='rebuild_v2'
   JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id
   WHERE i.id=? AND i.current_token_hash=? AND i.target_user_id IS ?`).get(id,device.tokenHash,uid(device)) as {group_id:string}|undefined;
  if(!row)throw unavailable();return row.group_id;
 }
 function attach(device:Device,id:string,attemptId:string,mode:string,groupHint?:string){
  const groupId=groupHint??originalClaimGroup(device,id),c=context(device,groupId);return withGroupTransaction(db,c,()=>{const row=current(device,groupId,id);if(!row||row.stage==='completed')throw unavailable();valid(row,c);
   if(mode!==(device.kind==='member'?'bind':'login'))throw withApiError(new DomainError('CLAIM_AUTH_MODE','請授權目前帳號；找回過程不切換到其他帳號',409));
   db.prepare("UPDATE music_claim_intents SET stage='pending',attempt_id=?,app_id='',subject='' WHERE group_id=? AND id=?").run(attemptId,groupId,id);
  },true);
 }
 function returnPath(device:Device,id:string,groupHint?:string){const groupId=groupHint??originalClaimGroup(device,id),c=context(device,groupId);return withGroupTransaction(db,c,()=>{const row=current(device,groupId,id);if(!row)throw unavailable();valid(row,c);return groupHint?groupPagePath(groupId,'/me/music/recover'):'/me/music/recover';});}
 function forAttempt(device:Device,attemptId:string,userId:string){
  requireGroupReady(db);
  // OAuth is account-scoped; an attempt's unique intent locates its immutable group.
  const row=db.prepare('SELECT * FROM music_claim_intents WHERE current_token_hash=? AND attempt_id=?').get(device.tokenHash,attemptId) as Intent|undefined;if(!row)return;
  const c=context(device,row.group_id);return withGroupTransaction(db,c,()=>{valid(row,c);if((row.target_user_id&&row.target_user_id!==userId)||hasProfile(row.group_id,userId)||db.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(userId))throw unavailable();
   const target=requireGroupAdmission(db,row.group_id,userId,'');if(target.groupRevision!==c.groupRevision||target.policyRevision!==c.policyRevision)throw unavailable();return row;
  });
 }
 function authorize(input:{id:string},tokenHash:string,userId:string,appId:string,subject:string){
  requireGroupReady(db);
  const row=db.prepare('SELECT * FROM music_claim_intents WHERE id=?').get(input.id) as Intent|undefined;if(!row)throw unavailable();
  const c=requireGroupAdmission(db,row.group_id,userId,'');return withGroupTransaction(db,c,()=>{const device:Device=row.target_user_id?{kind:'member',id:row.target_user_id,nickname:'',scope:'',tokenHash:row.current_token_hash}:{kind:'visitor',scope:'',tokenHash:row.current_token_hash};valid(row,context(device,row.group_id));
   db.prepare("UPDATE music_claim_intents SET current_token_hash=?,target_user_id=?,music_epoch=?,stage='authorized',app_id=?,subject=? WHERE group_id=? AND id=?").run(tokenHash,userId,epoch(row.group_id,userId),appId,subject,row.group_id,row.id);saveProof(row,c);
  },true);
 }
 function finish(device:Extract<Device,{kind:'member'}>,c:GroupContext,id:string){
  return withGroupTransaction(db,c,()=>{const row=current(device,c.groupId,id);if(!row)throw unavailable();if(row.stage==='completed'){if(isOriginalSiteGroup(db,c))return status(device,c.groupId,id);checkProof(row,c);const result=status(device,c.groupId,id);if(result.status!=='completed')throw unavailable();return result;}
   const p=valid(row,c);if(row.stage!=='authorized'||!row.attempt_id||!db.prepare(`SELECT 1 FROM login_attempts a JOIN external_identities e ON e.provider='qq' AND e.client_id=a.app_id AND e.subject=a.openid WHERE a.id=? AND a.status='used' AND a.app_id=? AND a.openid=? AND e.user_id=?`).get(row.attempt_id,row.app_id,row.subject,device.id))throw withApiError(new DomainError('CLAIM_OAUTH_REQUIRED','請完成本次 QQ 授權，再確認關聯',409));
   const stamp=now().toISOString(),member=completeGroupAdmission(db,c,device.id,now());
   return withGroupTransaction(db,member,()=>{db.prepare('UPDATE music_profiles SET user_id=?,revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(device.id,stamp,c.groupId,p.id);db.prepare("UPDATE music_legacy_profiles SET ownership_source='oauth' WHERE group_id=? AND profile_id=?").run(c.groupId,p.id);invalidateGroupMusicOwnership(db,member,p.id,[device.id],row.id);
    db.prepare('INSERT INTO music_profile_audit(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)').run(c.groupId,p.id,p.revision+1,device.id,JSON.stringify({userId:null,action:'legacy_claim'}),JSON.stringify({userId:device.id,action:'legacy_claim'}),stamp);
    const original=isOriginalSiteGroup(db,member);
    db.prepare("INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,'music_claimed',?,?)").run(device.id,JSON.stringify(original?{profileId:p.id}:{groupId:c.groupId,profileId:p.id}),stamp);
    if(original)db.prepare("UPDATE music_claim_intents SET stage='completed',pin_proof='',input_digest='' WHERE group_id=? AND id=?").run(c.groupId,row.id);
    else db.prepare("UPDATE music_claim_intents SET stage='completed',pin_proof='',input_digest='',music_epoch=? WHERE group_id=? AND id=?").run(epoch(c.groupId,device.id),c.groupId,row.id);
    saveProof(row,member);return status(device,c.groupId,id);
   },true);
  },true);
 }
 function cancel(device:Device,c:GroupContext,id:string){return withGroupTransaction(db,c,()=>{if(c.actorId!==(uid(device)??'visitor:'+device.tokenHash))throw unavailable();const row=current(device,c.groupId,id);if(row?.stage==='completed')return status(device,c.groupId,id);if(row?.attempt_id)db.prepare("UPDATE login_attempts SET status='failed',union_id='' WHERE id=? AND status IN('pending','exchanging','verified')").run(row.attempt_id);db.prepare("DELETE FROM music_claim_intents WHERE group_id=? AND current_token_hash=? AND id=? AND stage!='completed'").run(c.groupId,device.tokenHash,id);return {status:'none' as const};},true);}
 function resolve(request:FastifyRequest,groupId:string,write=false){requireGroupReady(db);const device=write?security.write(request):security.scoped(request),c=context(device,groupId);if(write&&!groupWriteScopeMatches(db,request,device.scope,c))throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));return {device,context:c};}
 return {context,originalContext,resolve,charge,start,status,attach,returnPath,forAttempt,authorize,finish,cancel};
}
export function registerGroupMusicClaims(app:FastifyInstance,db:DB,security:Security,claims:ReturnType<typeof createGroupMusicClaims>){
 // Reuse only the original HTTP protocol. Every database operation still enters
 // the scoped service with current admission and the immutable source mapping.
 if((db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}).version===GROUP_SCHEMA_VERSION)registerMusicClaims(app,db,security,{
  charge:(qq,ip,device)=>claims.charge(claims.originalContext(device),qq,ip),
  status:(device,id)=>claims.status(device,claims.originalContext(device).groupId,id),
  start:(device,input)=>claims.start(device,claims.originalContext(device),input),
  finish:(device,id)=>claims.finish(device,claims.originalContext(device),id),
  cancel:(device,id)=>claims.cancel(device,claims.originalContext(device),id),
 });
 app.get('/api/v2/groups/:groupId/music/claim/session',{exposeHeadRoute:false},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');const {device,context}=claims.resolve(request,groupId);return {groupId,scope:groupAuthorityScope(device.scope,context)};});
 app.get('/api/v2/groups/:groupId/music/claim',{exposeHeadRoute:false},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),query=MusicClaimQuery.parse(request.query);reply.header('Cache-Control','no-store');return claims.status(security.scoped(request),groupId,query.requestId);});
 app.post('/api/v2/groups/:groupId/music/claim/start',{config:{rateLimit:{max:40,timeWindow:'1 minute'}}},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=StartMusicClaim.parse(request.body),resolved=claims.resolve(request,groupId,true);reply.header('Cache-Control','no-store');claims.charge(resolved.context,input.legacyQQ,clientAddress(request));return claims.start(resolved.device,resolved.context,input);});
 app.post('/api/v2/groups/:groupId/music/claim/finish',async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=ConfirmMusicClaim.parse(request.body);reply.header('Cache-Control','no-store');return db.transaction(()=>{security.memberWrite(request);const {device,context}=claims.resolve(request,groupId,true);if(device.kind!=='member')throw unavailable();return claims.finish(device,context,input.claimId);}).immediate();});
 app.post('/api/v2/groups/:groupId/music/claim/cancel',async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=ConfirmMusicClaim.parse(request.body);reply.header('Cache-Control','no-store');const {device,context}=claims.resolve(request,groupId,true);return claims.cancel(device,context,input.claimId);});
}
