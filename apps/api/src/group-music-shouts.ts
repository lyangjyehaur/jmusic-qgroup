import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB} from '@qgroup/database';
import {EmptyHttpQuery,MusicShoutsQuery,AdminMusicShoutsQuery,PublishMusicShout,PublishedMusicShout,DeleteMusicShout} from '@qgroup/contracts';
import {GroupPath,GroupIdentifier128Path,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import {groupMemberRead,groupMutation,requireContextAdmin} from './group-security';
import {groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {readGroupMusicResult,recordGroupMusicOperation} from './group-music-results';
import {requireGroupShoutProfile,groupMusicShouts,groupMusicShout,publishGroupMusicShout,adminGroupMusicShouts,adminGroupMusicShout,deleteGroupMusicShout,readGroupShoutModerationResult} from './group-music-shouts-data';
import type {Security} from './security';

export function registerGroupMusicShouts(app:FastifyInstance,db:DB,security:Security,now:()=>Date,clientId?:string){
 for(const history of [false,true])app.get('/api/v2/groups/:groupId/music/shouts'+(history?'/history':''),{...groupQueryReadOptions(db,security,'member',request=>GroupPath.parse(request.params)),exposeHeadRoute:false},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);requireGroupShoutProfile(db,context);const page=MusicShoutsQuery.parse(request.query);reply.header('Cache-Control','no-store');return groupMusicShouts(db,context,history,page.offset,page.limit,now(),clientId);
 });
 app.get('/api/v2/groups/:groupId/music/shouts/:id',{...groupQueryReadOptions(db,security,'member',request=>GroupPath.parse(request.params)),exposeHeadRoute:false},async(request,reply)=>{
  const {groupId,id}=GroupIdentifier128Path.parse(request.params);EmptyHttpQuery.parse(request.query);const {context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);reply.header('Cache-Control','no-store');return groupMusicShout(db,context,id,now(),clientId);
 });
 app.post('/api/v2/groups/:groupId/me/music/shouts',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),input=PublishMusicShout.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();reply.header('Cache-Control','no-store');return db.transaction(()=>{
   const result=groupMutation(db,security,request,reply,groupId,'POST me/music/shouts',input,context=>publishGroupMusicShout(db,context,input,time),time,()=>{},(context,result)=>{const prior=readGroupMusicResult(db,context,key);if(prior?.operation!=='shout'||prior.result.id!==PublishedMusicShout.parse(result).id)throw withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));});
   const {context}=groupMemberRead(db,security,request,groupId);db.prepare('INSERT INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?) ON CONFLICT(group_id,user_id,request_key) DO NOTHING').run(groupId,context.actorId,key,input.profileId);recordGroupMusicOperation(db,context,key,input.profileId,'shout',input.musicEpoch);return result;
  }).immediate();
 });
 app.get('/api/v2/groups/:groupId/admin/shouts',{exposeHeadRoute:false},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),{period,...page}=AdminMusicShoutsQuery.parse(request.query),{context}=groupMemberRead(db,security,request,groupId);reply.header('Cache-Control','no-store');return adminGroupMusicShouts(db,context,period==='history',page.offset,page.limit,now(),clientId);
 });
 app.get('/api/v2/groups/:groupId/admin/shouts/:id',{exposeHeadRoute:false},async(request,reply)=>{
  const {groupId,id}=GroupIdentifier128Path.parse(request.params);EmptyHttpQuery.parse(request.query);const {context}=groupMemberRead(db,security,request,groupId);reply.header('Cache-Control','no-store');return adminGroupMusicShout(db,context,id,now(),clientId);
 });
 app.post('/api/v2/groups/:groupId/admin/shouts/:id/delete',async(request,reply)=>{
  const {groupId,id}=GroupIdentifier128Path.parse(request.params),input=DeleteMusicShout.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();reply.header('Cache-Control','no-store');return db.transaction(()=>{let deletionId:number|undefined;
   const result=groupMutation(db,security,request,reply,groupId,'POST admin/shouts/'+id+'/delete',input,context=>{deletionId=deleteGroupMusicShout(db,context,id,input.revision,time);return {ok:true as const};},time,requireContextAdmin,context=>{if(!readGroupShoutModerationResult(db,context,key,id))throw withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));});
   const {context}=groupMemberRead(db,security,request,groupId);withGroupTransaction(db,context,()=>{requireContextAdmin(context);if(deletionId!==undefined)db.prepare('INSERT INTO group_shout_moderation_operations VALUES(?,?,?,?)').run(groupId,context.actorId,key,deletionId);},true);return result;
  }).immediate();
 });
 app.get('/api/v2/groups/:groupId/admin/shout-operation-results/:requestId',{exposeHeadRoute:false},async(request,reply)=>{
  const {groupId,requestId}=GroupRequestIdPath.parse(request.params);EmptyHttpQuery.parse(request.query);const {context}=groupMemberRead(db,security,request,groupId);reply.header('Cache-Control','no-store');const result=readGroupShoutModerationResult(db,context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};
 });
}
