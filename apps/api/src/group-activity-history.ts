import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB} from '@qgroup/database';
import {ActivityHistoryQuery,ActivityHistory} from '@qgroup/contracts';
import {GroupActivityPath} from '@qgroup/contracts/http-paths';
import {activityHistorySnapshot} from './activity-history';
import {activityGroupContext} from './group-business';
import {requireGroupActivityAccess} from './group-activities-repository';
import {groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {activityViewer} from './activity-roster';
import type {Security} from './security';
export function registerGroupActivityHistory(app:FastifyInstance,db:DB,security:Security){
 app.get('/api/v2/groups/:groupId/activities/:id/history',groupQueryReadOptions(db,security,'activity',request=>GroupActivityPath.parse(request.params),true),async(request,reply)=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),{before}=ActivityHistoryQuery.parse(request.query),context=activityGroupContext(db,groupId,activityViewer(security,request),id);reply.header('Cache-Control','no-store');
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const event=requireGroupActivityAccess(db,context,id);
   const rows=db.prepare('SELECT CAST(id AS TEXT) AS id,version,actor_name,action,before_json,after_json,reason,created_at FROM event_audit WHERE group_id=? AND event_id=? AND id<? ORDER BY event_audit.id DESC LIMIT 51').all(groupId,id,before?BigInt(before):9223372036854775807n) as {id:string;version:number;actor_name:string;action:string;before_json:string;after_json:string;reason:string;created_at:string}[];
   return ActivityHistory.parse({id,title:event.title,entries:rows.slice(0,50).map(row=>{const restricted=['finance_report','finance_reject','finance_withdraw'].includes(row.action);return {id:row.id,version:row.version,actorName:row.actor_name,action:row.action,before:activityHistorySnapshot(row.before_json,restricted),after:activityHistorySnapshot(row.after_json,restricted),reason:restricted?'':row.reason,createdAt:row.created_at};}),nextBefore:rows.length>50?rows[49]!.id:null});
  });
 });
}
