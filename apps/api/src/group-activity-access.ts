import {groupEventScopes} from './group-activities-repository';
import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,transitionActivityAuthority,type DB} from '@qgroup/database';
import {AcceptActivityAccess,ActivityAccessResult,EmptyHttpQuery} from '@qgroup/contracts';
import {GroupActivityPath,GroupActivityTokenPath} from '@qgroup/contracts/http-paths';
import {groupPagePath,DomainError} from '@qgroup/domain';
import {z} from 'zod';
import type {Security} from './security';
import {withApiError} from './error-display';
import {groupActivityRead,groupMemberRead,groupRequestScope,groupMutation,groupAuthorityScope} from './group-security';
import {groupTokenRead,groupTokenWrite,groupTokenEvent} from './group-activity-token-context';
import {requireGroupActivityAccess,readGroupEvent} from './group-activities-repository';
import {recordGroupAuthorityOperation,replayGroupAuthorityMutation} from './group-activity-authority-results';
import {legacyStamp,requireEventRevision,storedArrangement} from './activity-arrangements';
import {groupActivityReadOptions,requireGroupOperationAccess} from './group-operation-access';
export function registerGroupActivityAccess(app:FastifyInstance,db:DB,security:Security,now:()=>Date){
 const limited={config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
 app.get('/api/v2/groups/:groupId/activities/:id/access/:token',limited,async(request,reply)=>{
  const {groupId,id,token}=GroupActivityTokenPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');const {context,user}=groupTokenRead(db,security,request,groupId,id,token,'access_accept',now);
  return withGroupTransaction(db,context,()=>{const event=groupTokenEvent(db,context,'access_accept');return {id,title:event.title,revision:event.revision,scope:user?groupAuthorityScope(user.scope,context):null};});
 });
 app.post('/api/v2/groups/:groupId/activities/:id/access/:token/accept',limited,async(request,reply)=>{
  const {groupId,id,token}=GroupActivityTokenPath.parse(request.params),input=AcceptActivityAccess.parse(request.body);reply.header('Cache-Control','no-store');
  return db.transaction(()=>{const operation=JSON.stringify(['access',id,token]),prior=replayGroupAuthorityMutation(db,security,request,groupId,id,'access','accept',operation,input);
   if(prior)return ActivityAccessResult.parse({id:prior.id,granted:true});
   const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']);
   const result=groupMutation(db,security,request,reply,groupId,operation,input,context=>{
    const event=groupTokenEvent(db,context,'access_accept');requireEventRevision(event,input.revision);
    return transitionActivityAuthority(db,context,()=>{db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,id,context.actorId,legacyStamp(time));},()=>({id,granted:true as const}));
   },time,()=>{},()=>{},()=>groupTokenWrite(db,security,request,groupId,id,token,'access_accept',now));
   const {context}=groupActivityRead(db,security,request,groupId,id);
   recordGroupAuthorityOperation(db,context,key,{id,revision:requireGroupActivityAccess(db,context,id).revision},'access','accept',null,groupRequestScope(db,request,security.scopedMember(request).scope,context));
   return ActivityAccessResult.parse(result);
  }).immediate();
 });
 app.get('/api/v2/groups/:groupId/activities/:id/share',groupActivityReadOptions,async(request,reply)=>{
  const {groupId,id}=GroupActivityPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');const {context}=groupActivityRead(db,security,request,groupId,id);
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const event=requireGroupActivityAccess(db,context,id);if(event.lifecycle==='draft')throw withApiError(new DomainError('NOT_FOUND','草稿尚未公開',404));let path='/activities/'+encodeURIComponent(id);
   if(event.visibility==='invitation'){if(!groupEventScopes(db,context,id).has('owner'))throw withApiError(new DomainError('SHARE_PERMISSION','只有發起者或管理員可以取得邀請可見連結',403));const {invite_token:token}=db.prepare('SELECT invite_token FROM events WHERE group_id=? AND id=?').get(groupId,id) as {invite_token:string|null};if(!token||!/^[A-Za-z0-9_-]{32}$/.test(token))throw withApiError(new DomainError('INVITATION_NOT_FOUND','活動尚無有效邀請連結',409));path+='/access/'+token;}
   return {id,path:groupPagePath(groupId,path),invitation:event.visibility==='invitation'};
  });
 });
 app.get('/api/v2/groups/:groupId/activities/:id/copy-source',groupActivityReadOptions,async(request,reply)=>{
  const {groupId,id}=GroupActivityPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');const {context}=groupMemberRead(db,security,request,groupId);
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireGroupActivityAccess(db,context,id);const {startsAt,deadline,withdrawalDeadline,botEnabled,joinOwner,...values}=storedArrangement(readGroupEvent(db,context,id));return {id,values};});
 });
}
