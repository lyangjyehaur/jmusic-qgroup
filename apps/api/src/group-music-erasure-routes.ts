import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {AdminMusicErasureInput,AdminMusicErasurePreview,GroupMusicErasureInput,GroupMusicPrivacySummary,EmptyHttpQuery,ErasureProof} from '@qgroup/contracts';
import {GroupPath,GroupMusicProfilePath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {createGroupMusicPrivacy,groupErasureLineage,type GroupMusicPrivacy} from './group-music-erasure';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {adminGroupMusicProfile} from './group-admin-music';
import {groupMemberRead,groupMemberWrite,requireContextAdmin,requireGroupReady} from './group-security';
import {withApiError} from './error-display';
import {hash,type Security} from './security';
import {registerAccountPrivacy} from './account-privacy-routes';
import {checkpointGroupAdministration} from './group-checkpoint';

const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
export function groupMusicErasureScope(db:DB,c:GroupContext,id?:string){return withGroupTransaction(db,c,()=>{
 requireContextAdmin(c);const profile=id?adminGroupMusicProfile(db,c,id,true):null;
 const profiles=db.prepare('SELECT id,user_id AS userId FROM music_profiles WHERE group_id=? AND erased_at IS NULL'+(id?' AND id=?':'')+' ORDER BY id').all(c.groupId,...id?[id]:[]) as {id:string;userId:string|null}[];
 const entries=id?[]:(db.prepare('SELECT id FROM music_entries WHERE group_id=? ORDER BY id').all(c.groupId) as {id:string}[]).map(row=>row.id);
 const tables=['music_profiles','music_legacy_profiles','music_profile_fields','music_profile_contacts','music_selections','music_entry_details','music_entry_creations','music_claim_intents','music_legacy_identity','music_shouts','music_shout_authors','music_entries','music_documents'];
 const revision=hash(JSON.stringify([c.groupId,id??null,...tables.map(table=>db.prepare('SELECT * FROM '+table+' WHERE group_id=? ORDER BY rowid').all(c.groupId))]));
 const count=(table:string)=>(db.prepare('SELECT count(*) n FROM '+table+' WHERE group_id=?'+(id?' AND profile_id=?':'')).get(c.groupId,...id?[id]:[]) as {n:number}).n;
 const historyRecords=id?0:(db.prepare("SELECT (SELECT count(*) FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory','trend','trend_sample'))+(SELECT count(*) FROM music_shout_authors WHERE group_id=?) n").get(c.groupId,c.groupId) as {n:number}).n;
 const preview=AdminMusicErasurePreview.parse({command:id?'delete_profile':'reset_music',revision,profile:profile?{id:profile.id,name:profile.name,contactQQ:profile.contactQQ,ownerName:profile.owner?.nickname,ownerId:profile.owner?.id??null}:null,profiles:profiles.length,entries:id?(db.prepare('SELECT count(*) n FROM music_entry_details WHERE group_id=? AND (created_by=? OR created_by=?)').get(c.groupId,id,profile!.legacyKey||id) as {n:number}).n:entries.length,selections:count('music_selections'),shouts:count('music_shouts'),historyRecords});
 const shouts=id?[]:(db.prepare('SELECT id FROM music_shouts WHERE group_id=? ORDER BY id').all(c.groupId) as {id:string}[]).map(row=>row.id),authors=id?[]:(db.prepare('SELECT profile_id FROM music_shout_authors WHERE group_id=? ORDER BY profile_id').all(c.groupId) as {profile_id:string}[]).map(row=>row.profile_id);
 const documents=id?[]:(db.prepare("SELECT kind,position,payload_json FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory','trend','trend_sample') ORDER BY kind,position").all(c.groupId) as {kind:'shouts'|'shoutHistory'|'trend'|'trend_sample';position:number;payload_json:string}[]).map(({kind,position,payload_json})=>({kind,position,digest:hash(payload_json)}));
 return {preview,profiles,entries,shouts,authors,documents};
});}
export function registerGroupMusicErasure(app:FastifyInstance,db:DB,security:Security,now:()=>Date,provided?:GroupMusicPrivacy){
 let instance=provided;const service=()=>{requireGroupReady(db);return instance??=createGroupMusicPrivacy(db);};
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get())app.addHook('preHandler',async()=>service().guard());
 registerAccountPrivacy(app,db,security,now,service);
 const prior=(groupId:string,key:string,signature:string,actor:string,audience:string)=>{const row=db.prepare('SELECT signature,actor_ref,audience FROM group_erasure_authorities WHERE group_id=? AND request_id=?').get(groupId,key) as {signature:string;actor_ref:string;audience:string}|undefined;if(row&&(row.signature!==signature||row.actor_ref!==actor||row.audience!==audience))throw conflict();return !!row;};
 app.get('/api/v2/groups/:groupId/me/privacy',{exposeHeadRoute:false},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');service().guard();const {context}=groupMemberRead(db,security,request,groupId);return withGroupTransaction(db,context,()=>GroupMusicPrivacySummary.parse({groupId,profile:getGroupProfile(db,context),musicEpoch:groupMusicEpoch(db,context)}));});
 app.post('/api/v2/groups/:groupId/me/privacy/erase',{config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),input=GroupMusicErasureInput.parse(request.body);reply.header('Cache-Control','no-store');const privacy=service();privacy.guard();
  const {context}=groupMemberWrite(db,security,request,groupId);withGroupTransaction(db,context,()=>{
   const actorRef='account:'+context.actorId,signature=security.privateSignature(JSON.stringify(['group-music-erasure',groupId,actorRef,input]));if(prior(groupId,input.requestId,signature,actorRef,'owner'))return;
   const profile=getGroupProfile(db,context);if(!profile||profile.id!==input.profileId||profile.revision!==input.profileRevision||groupMusicEpoch(db,context)!==input.musicEpoch)throw withApiError(new DomainError('PROFILE_CHANGED','成分已變更，請重新讀取並核對刪除範圍',409));
   privacy.submit({version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId,actorRef,audience:'owner',command:'delete_profile',profiles:[{id:profile.id,userId:context.actorId}],entries:[],shouts:[],authors:[],documents:[],requestId:input.requestId,secretHash:hash(input.secret),signature,createdAt:now().toISOString()});
  },true);privacy.guard();return privacy.receipt(groupId,input.requestId,input.secret,'owner');
 });
 app.post('/api/v2/groups/:groupId/privacy/receipt',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=ErasureProof.parse(request.body);reply.header('Cache-Control','no-store');const privacy=service();privacy.assertReadable();return privacy.receipt(groupId,input.requestId,input.secret,'owner');});
 for(const reset of [false,true]){
  const path=reset?'/api/v2/groups/:groupId/admin/music-reset':'/api/v2/groups/:groupId/admin/music/:id/erase';
  app.get(path,{exposeHeadRoute:false},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),id=reset?undefined:GroupMusicProfilePath.parse(request.params).id;EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');service().guard();return groupMusicErasureScope(db,groupMemberRead(db,security,request,groupId).context,id).preview;});
  app.post(path,{config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(request,reply)=>{
   const {groupId}=GroupPath.parse(request.params),id=reset?undefined:GroupMusicProfilePath.parse(request.params).id,input=AdminMusicErasureInput.parse(request.body);reply.header('Cache-Control','no-store');const privacy=service();privacy.guard();const {context}=groupMemberWrite(db,security,request,groupId);
   withGroupTransaction(db,context,()=>{requireContextAdmin(context);if(input.confirm!==(reset?'RESET':'DELETE'))throw withApiError(new DomainError('ERASURE_CONFIRM','請輸入正確的刪除確認字詞'));const actorRef='account:'+context.actorId,signature=security.privateSignature(JSON.stringify(['group-admin-music-erasure',groupId,actorRef,id??null,input]));if(prior(groupId,input.requestId,signature,actorRef,'admin'))return;
    const scope=groupMusicErasureScope(db,context,id);if(scope.preview.revision!==input.revision)throw withApiError(new DomainError('MUSIC_ERASURE_CHANGED','成分、詞庫或相關資料已有變更，請重新核對刪除範圍',409));if(!scope.profiles.length&&!scope.entries.length&&!scope.preview.shouts&&!scope.preview.historyRecords)throw withApiError(new DomainError('NO_MUSIC_DATA','目前沒有可重置的成分、詞條、找搭子或歷史紀錄',409));
    const time=now();checkpointGroupAdministration(db,context,time);
    privacy.submit({version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId,actorRef,audience:'admin',command:reset?'reset_music':'delete_profile',profiles:scope.profiles,entries:scope.entries,shouts:scope.shouts,authors:scope.authors,documents:scope.documents,requestId:input.requestId,secretHash:hash(input.secret),signature,createdAt:time.toISOString()});
   },true);privacy.guard();return privacy.receipt(groupId,input.requestId,input.secret,'admin');
  });
 }
 app.post('/api/v2/groups/:groupId/admin/music-erasure/receipt',async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=ErasureProof.parse(request.body);reply.header('Cache-Control','no-store');const privacy=service();privacy.assertReadable();requireContextAdmin(groupMemberWrite(db,security,request,groupId).context);return privacy.receipt(groupId,input.requestId,input.secret,'admin');});
}
