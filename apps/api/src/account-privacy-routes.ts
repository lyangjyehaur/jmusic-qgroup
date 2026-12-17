import type {FastifyInstance} from 'fastify';
import type {DB} from '@qgroup/database';
import {AccountErasureInput,EmptyHttpQuery,ErasureProof} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {accountPrivacyScope} from './group-account-erasure';
import {AccountErasureIntent,accountMusicRequestId,type AccountIntent} from './group-erasure-journal';
import {groupErasureLineage,type GroupMusicPrivacy} from './group-music-erasure';
import {hash,type Security} from './security';
import {withApiError} from './error-display';

export function registerAccountPrivacy(app:FastifyInstance,db:DB,security:Security,now:()=>Date,service:()=>GroupMusicPrivacy){
 app.get('/api/v2/account/privacy',{exposeHeadRoute:false},async(request,reply)=>{
  EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');service().guard();const actor=security.scopedMember(request);return db.transaction(()=>accountPrivacyScope(db,actor.id))();
 });
 app.post('/api/v2/account/privacy/erase',{config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(request,reply)=>{
  const input=AccountErasureInput.parse(request.body);reply.header('Cache-Control','no-store');const privacy=service();privacy.guard();
  db.transaction(()=>{
   const actor=security.memberWrite(request),signature=security.privateSignature(JSON.stringify(['account-erasure',actor.id,input]));
   const prior=db.prepare('SELECT user_id,signature FROM account_erasure_authorities WHERE request_id=?').get(input.requestId) as {user_id:string;signature:string}|undefined;
   if(prior){if(prior.user_id!==actor.id||prior.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));return;}
   const scope=accountPrivacyScope(db,actor.id);
   if(scope.revision!==input.revision)throw withApiError(new DomainError('PROFILE_CHANGED','帳號資料或群成分已變更，請重新核對註銷範圍',409));
   if(scope.activePolls)throw withApiError(new DomainError('ACTIVE_POLLS','請先定案或取消仍由你管理的時間投票，再關閉帳號',409));
   if(scope.activeEvents)throw withApiError(new DomainError('ACTIVE_EVENTS','請先轉交、結束或取消仍由你管理的活動，再關閉帳號',409));
   const createdAt=now().toISOString(),lineageId=groupErasureLineage(db),secretHash=hash(input.secret);
   const music:AccountIntent['music']=input.target==='both'?scope.musicProfiles.map(profile=>({version:4,kind:'group_music',lineageId,groupId:profile.groupId,actorRef:'account:'+actor.id,audience:'owner',command:'delete_profile',profiles:[{id:profile.profileId,userId:actor.id}],entries:[],shouts:[],authors:[],documents:[],requestId:accountMusicRequestId(input.requestId,profile.groupId),createdAt,secretHash,signature:security.privateSignature(JSON.stringify(['account-music-erasure',signature,profile.groupId,profile.profileId]))})):[];
   privacy.submit(AccountErasureIntent.parse({version:5,kind:'account',lineageId,userId:actor.id,target:input.target,music,requestId:input.requestId,createdAt,secretHash,signature}));
  }).immediate();privacy.guard();return privacy.accountReceipt(input.requestId,input.secret);
 });
 app.post('/api/v2/account/privacy/receipt',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const proof=ErasureProof.parse(request.body);reply.header('Cache-Control','no-store');const privacy=service();privacy.assertReadable();return privacy.accountReceipt(proof.requestId,proof.secret);
 });
}
