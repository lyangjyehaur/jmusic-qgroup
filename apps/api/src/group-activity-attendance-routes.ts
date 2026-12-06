import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { DB, GroupContext } from '@qgroup/database';
import { AddOnsite, ChangeAttendance } from '@qgroup/contracts';
import { GroupActivityPath, GroupActivityPersonPath } from '@qgroup/contracts/http-paths';
import { z } from 'zod';
import type { Security } from './security';
import { groupActivityRead, groupActivityWrite, groupMutation } from './group-security';
import { groupActivityReadOptions, requireGroupOperationAccess } from './group-operation-access';
import { groupActivityAttendance, changeGroupAttendance, addGroupOnsite, authorizeGroupAttendance } from './group-activity-attendance';
import { readGroupActivityResult, recordGroupActivityOperation } from './group-activity-results';
import type { ActivityBotDefaults } from './activity-bot';

export function registerGroupActivityAttendance(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}) {
  const hookError=(eventId:string)=>app.log.error({eventId},'Group attendance bot hook failed; business write preserved');
  app.get('/api/v2/groups/:groupId/activities/:id/attendance',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{context}=groupActivityRead(db,security,request,groupId,id);
    requireGroupOperationAccess(db,context,request);return groupActivityAttendance(db,context,id,now());
  });
  const options={config:{groupMusicAccess:'required' as const,rateLimit:{max:30,timeWindow:'1 minute'}}};
  function write(request:FastifyRequest,reply:FastifyReply,groupId:string,id:string,input:unknown,
    work:(context:GroupContext,time:Date)=>{id:string;revision:number},personId?:string) {
    return db.transaction(()=>{
      const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']),operation=personId?'attendance':'onsite',action=personId?'change':'add';
      const result=groupMutation(db,security,request,reply,groupId,operation+':'+id+':'+(personId??''),input,
        context=>work(context,time),time,context=>{requireGroupOperationAccess(db,context,request);authorizeGroupAttendance(db,context,id,personId);},
        (context,prior)=>{const linked=readGroupActivityResult(db,context,key);if(!linked||linked.id!==prior.id)throw Error('Invalid attendance result linkage');},()=>groupActivityWrite(db,security,request,groupId,id));
      recordGroupActivityOperation(db,groupActivityRead(db,security,request,groupId,id).context,key,{...result,removed:false},operation,{personId,action});return result;
    }).immediate();
  }
  app.post('/api/v2/groups/:groupId/activities/:id/attendance/:personId',options,async(request,reply)=>{
    const {groupId,id,personId}=GroupActivityPersonPath.parse(request.params),input=ChangeAttendance.parse(request.body);
    return write(request,reply,groupId,id,input,(context,time)=>changeGroupAttendance(db,context,id,personId,input,time,defaults,hookError),personId);
  });
  app.post('/api/v2/groups/:groupId/activities/:id/onsite',options,async(request,reply)=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),input=AddOnsite.parse(request.body);
    return write(request,reply,groupId,id,input,(context,time)=>addGroupOnsite(db,context,id,input,time,defaults,hookError));
  });
}
