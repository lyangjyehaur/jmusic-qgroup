import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {TimePollsQuery,TimePollList,TimePollResult,CreateTimePoll,VoteTimePoll,ManageTimePoll} from '@qgroup/contracts';
import {GroupPath,GroupPollPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {z} from 'zod';
import {hash,type Security} from './security';
import {isOriginalSiteGroup} from './group-legacy-identity';
import {legacyStamp} from './activity-arrangements';
import type {ActivityBotDefaults} from './activity-bot';
import {activityViewer} from './activity-roster';
import {activityGroupContext} from './group-business';
import {groupMemberRead,groupMutation} from './group-security';
import {groupActivityReadOptions,groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {groupPollView,requireGroupPoll} from './group-time-poll-context';
import {createGroupTimePoll,voteGroupTimePoll,manageGroupTimePoll} from './group-time-poll-command';
import {authorizeGroupPollResult,recordGroupPollOperation,readGroupPollResult,priorGroupPollIntent,recordGroupPollIntent,type GroupPollOperation} from './group-time-poll-results';
export function registerGroupTimePolls(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}){
 app.get('/api/v2/groups/:groupId/time-polls',groupQueryReadOptions(db,security,'activity',request=>GroupPath.parse(request.params)),async request=>{
  const {groupId}=GroupPath.parse(request.params),device=security.read(request),context=activityGroupContext(db,groupId,device?.kind==='member'?device.id:null);
  security.scoped(request);const {page,period}=TimePollsQuery.parse(request.query);
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const clause=period==='active'?"status IN ('open','closed')":"status IN ('finalized','cancelled')";
   const rows=db.prepare('SELECT id FROM time_polls WHERE group_id=? AND '+clause+' ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ?').all(groupId,(page-1)*20) as {id:string}[];
   return TimePollList.parse({polls:rows.slice(0,20).map(p=>groupPollView(db,context,p.id,now(),defaults)),page,hasMore:rows.length>20});
  });
 });
 app.get('/api/v2/groups/:groupId/time-polls/:id',groupActivityReadOptions,async request=>{
  const {groupId,id}=GroupPollPath.parse(request.params),context=activityGroupContext(db,groupId,activityViewer(security,request));requireGroupOperationAccess(db,context,request);return groupPollView(db,context,id,now(),defaults);
 });
 app.get('/api/v2/groups/:groupId/time-polls/:id/manage',groupActivityReadOptions,async request=>{
  const {groupId,id}=GroupPollPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);return groupPollView(db,context,id,now(),defaults,true);
 });
 app.get('/api/v2/groups/:groupId/time-polls/operation-results/:requestId',groupActivityReadOptions,async request=>{
  const {groupId,requestId}=GroupRequestIdPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);const result=readGroupPollResult(db,context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};
 });
 const limited={config:{groupMusicAccess:'required' as const,rateLimit:{max:30,timeWindow:'1 minute'}}};
 function write(request:FastifyRequest,reply:FastifyReply,groupId:string,operation:GroupPollOperation,input:unknown,work:(context:GroupContext,time:Date)=>string,id?:string,action:string|null=null){
  return db.transaction(()=>{const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']);
   const result=groupMutation(db,security,request,reply,groupId,'time-poll:'+operation+':'+(id??''),input,context=>{
    const intent=operation==='create'?CreateTimePoll.parse(input).client_intent:undefined,prior=priorGroupPollIntent(db,context,intent,input);if(prior)return prior;
    const target=work(context,time),poll=requireGroupPoll(db,context,target,operation!=='vote',true),result=TimePollResult.parse({id:target,revision:poll.revision,vote_revision:poll.vote_revision,event_id:poll.event_id,removed:poll.status==='deleted'});
    recordGroupPollIntent(db,context,intent,input,result,isOriginalSiteGroup(db,context)?legacyStamp(time):time.toISOString());return result;
   },time,context=>{requireGroupOperationAccess(db,context,request);if(id)requireGroupPoll(db,context,id,operation==='manage',true);},(context,result)=>authorizeGroupPollResult(db,context,result,operation),undefined,context=>{
    if(!isOriginalSiteGroup(db,context))return undefined;
    const path=request.url.split('?')[0]!.replace('/api/v2/groups/'+groupId,'/api/v2');
    return {signature:'time-poll:'+hash(request.method+':'+path+':'+JSON.stringify(input)),createdAt:legacyStamp(time)};
   });
   const {context}=groupMemberRead(db,security,request,groupId);recordGroupPollOperation(db,context,key,result,operation,action);return result;
  }).immediate();
 }
 app.post('/api/v2/groups/:groupId/time-polls',limited,async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=CreateTimePoll.parse(request.body);return write(request,reply,groupId,'create',input,(context,time)=>createGroupTimePoll(db,context,input,time,defaults,id=>request.log.error({pollId:id},'Poll bot hook failed; business preserved')));});
 app.post('/api/v2/groups/:groupId/time-polls/:id/votes',limited,async(request,reply)=>{const {groupId,id}=GroupPollPath.parse(request.params),input=VoteTimePoll.parse(request.body);return write(request,reply,groupId,'vote',input,(context,time)=>voteGroupTimePoll(db,context,id,input,time),id);});
 app.post('/api/v2/groups/:groupId/time-polls/:id/manage',limited,async(request,reply)=>{const {groupId,id}=GroupPollPath.parse(request.params),input=ManageTimePoll.parse(request.body);return write(request,reply,groupId,'manage',input,(context,time)=>manageGroupTimePoll(db,context,id,input,time,defaults,id=>request.log.error({pollId:id},'Poll bot hook failed; business preserved')),id,input.action);});
}
