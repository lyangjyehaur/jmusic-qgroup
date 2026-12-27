import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type {z} from 'zod';
import {withGroupTransaction,type DB} from '@qgroup/database';
import {PlanningCommand,PlanningQuery} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import type {Security} from './security';
import type {GroupAdmission} from './group-admission';
import {groupMemberRead,groupMutation} from './group-security';
import {groupActivityReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {type OriginalAdministrationBinding,originalAdministrationGroup} from './group-original-admin-binding';
import {readPlans,writePlan} from './activity-plans';

export function registerPlanning(app:FastifyInstance,db:DB,security:Security,now:()=>Date,
 original?:OriginalAdministrationBinding,qqClientId?:string,admission?:GroupAdmission){
 const options={qqClientId,admission};
 function get(request:FastifyRequest,groupId:string,query:z.infer<typeof PlanningQuery>){
  const {context}=groupMemberRead(db,security,request,groupId);
  return withGroupTransaction(db,context,()=>{
   requireGroupOperationAccess(db,context,request);
   return readPlans(db,context,query,now(),options);
  });
 }
 function post(request:FastifyRequest,reply:FastifyReply,groupId:string,input:z.infer<typeof PlanningCommand>){
  return db.transaction(()=>{
   const time=now();
   return groupMutation(db,security,request,reply,groupId,'activity-plans',input,
    c=>writePlan(db,c,input,time,options),time,c=>requireGroupOperationAccess(db,c,request));
  }).immediate();
 }
 const limited={config:{groupMusicAccess:'required' as const,rateLimit:{max:30,timeWindow:'1 minute'}}};
 app.get('/api/v2/groups/:groupId/activity-plans',groupActivityReadOptions,async request=>
  get(request,GroupPath.parse(request.params).groupId,PlanningQuery.parse(request.query)));
 app.post('/api/v2/groups/:groupId/activity-plans',limited,async(request,reply)=>
  post(request,reply,GroupPath.parse(request.params).groupId,PlanningCommand.parse(request.body)));
 if(original){
  app.get('/api/v2/activity-plans',{...groupActivityReadOptions,onRequest:original.onRequest},async request=>
   get(request,originalAdministrationGroup(db,original,request),PlanningQuery.parse(request.query)));
  app.post('/api/v2/activity-plans',{...limited,onRequest:original.onRequest},async(request,reply)=>
   post(request,reply,originalAdministrationGroup(db,original,request),PlanningCommand.parse(request.body)));
 }
}
