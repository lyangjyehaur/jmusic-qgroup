import type { FastifyInstance } from 'fastify';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { ActivityRoomOverview, RoomPlanHistory, SettlementRoom, PositiveVersionQuery, RoomPlanView, SaveRoomPlan, SettlementResult } from '@qgroup/contracts';
import { GroupActivityPath, GroupActivityVersionPath, GroupRequestIdPath } from '@qgroup/contracts/http-paths';
import { z } from 'zod';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { activityViewer } from './activity-roster';
import { groupActivityRoster } from './group-activity-roster';
import { groupEventScopes,requireGroupActivityAccess } from './group-activities-repository';
import { activityGroupContext } from './group-business';
import { groupActivityReadOptions, groupQueryReadOptions, requireGroupOperationAccess } from './group-operation-access';
import type { Security } from './security';
import { groupActivityRead,groupActivityWrite,groupActivityResultRead,groupMutation } from './group-security';
import { requireGroupEventScope } from './group-activity-arrangements';
import { groupRoomPlan,groupSettlementRoster } from './group-settlement-context';
import { groupRoomPlanBlocker,saveGroupRoomPlan } from './group-room-plan-command';
import { readGroupActivityResult,recordGroupActivityOperation } from './group-activity-results';

export function groupActivityRoomOverview(db:DB,context:GroupContext,id:string,historical?:number) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id),live=groupActivityRoster(db,context,id).participants;
    const current=(db.prepare('SELECT COALESCE(max(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(context.groupId,id) as {version:number}).version;
    const detail=historical===undefined?db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,current) as {snapshot_json:string}|undefined:undefined;
    const invoice=detail?z.object({rooms:z.array(SettlementRoom).nullish(),people:z.array(z.object({id:z.string(),label:z.string(),status:z.string()}))}).parse(JSON.parse(detail.snapshot_json)):null;
    let rooms:z.infer<typeof SettlementRoom>[],kind:'none'|'plan'|'actual',version:number,created:string|null;
    if(historical!==undefined){
      const row=db.prepare('SELECT snapshot_json,created_at FROM event_room_plans WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,historical) as {snapshot_json:string;created_at:string}|undefined;
      if(!row)throw withApiError(new DomainError('ROOM_PLAN_NOT_FOUND','找不到這版預分安排',404));
      rooms=z.array(SettlementRoom).parse(JSON.parse(row.snapshot_json));kind='plan';version=historical;created=row.created_at;
    }else if(invoice?.rooms){
      rooms=invoice.rooms;kind='actual';version=current;
      created=(db.prepare('SELECT updated_at FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version) as {updated_at:string}).updated_at;
    }else{
      const row=db.prepare('SELECT version,snapshot_json,created_at FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(context.groupId,id) as {version:number;snapshot_json:string;created_at:string}|undefined;
      rooms=row?z.array(SettlementRoom).parse(JSON.parse(row.snapshot_json)):[];version=row?.version??0;kind=version?'plan':'none';created=row?.created_at??null;
    }
    const people=kind==='actual'&&invoice?invoice.people.map(p=>({id:p.id,name:p.label,status:p.status})):live.map(p=>({id:p.id,name:p.name+(live.filter(q=>q.name===p.name).length>1?' · '+p.position:''),status:p.status}));
    const member=(personId:string)=>{const person=people.find(p=>p.id===personId),current=live.find(p=>p.id===personId);return {id:personId,name:person?.name??'名單已變更',status:person?.status??'',is_me:!!current?.isMe,managed_guest:!!current?.isGuest&&current.managedByMe,missing:!person};};
    const mine=live.find(p=>p.isMe),assigned=new Set(rooms.flatMap(r=>r.person_ids));
    return ActivityRoomOverview.parse({id,title:event.title,revision:event.revision,kind,version,created_at:created,historical:historical!==undefined,
      can_manage:historical===undefined&&groupEventScopes(db,context,id).has('owner')&&!event.archived_at&&!['draft','cancelled'].includes(event.lifecycle)&&!current,
      my_room_id:mine?(rooms.find(r=>r.person_ids.includes(mine.id))?.id??null):null,has_self:!!mine,self_waiting:mine?.status==='waiting',
      rooms:rooms.map(r=>({id:r.id,name:r.name,payer_name:r.payer_label||r.payer_name,people:r.person_ids.map(member)})),
      unassigned:people.filter(p=>!assigned.has(p.id)&&['confirmed','waiting','tentative'].includes(p.status)).map(p=>member(p.id))});
  });
}
export function groupRoomPlanHistory(db:DB,context:GroupContext,id:string,before?:number) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id);
    const rows=db.prepare('SELECT version,created_at,snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? AND version<=? ORDER BY version DESC LIMIT 51')
      .all(context.groupId,id,before===undefined?Number.MAX_SAFE_INTEGER:before-1) as {version:number;created_at:string;snapshot_json:string}[];
    return RoomPlanHistory.parse({id,title:event.title,revisions:rows.slice(0,50).map(r=>({version:r.version,created_at:r.created_at,room_count:z.array(SettlementRoom).parse(JSON.parse(r.snapshot_json)).length})),next_before:rows.length>50?rows[49]!.version:null});
  });
}
export function registerGroupActivityRooms(app:FastifyInstance,db:DB,security:Security,now:()=>Date=()=>new Date()) {
  app.get('/api/v2/groups/:groupId/activities/:id/rooms',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{context}=groupActivityRead(db,security,request,groupId,id);
    return withGroupTransaction(db,context,()=>{
      requireGroupOperationAccess(db,context,request);const event=requireGroupEventScope(db,context,id,'settlement'),plan=groupRoomPlan(db,context,id),roster=groupSettlementRoster(db,context,id);
      const owner=groupEventScopes(db,context,id).has('owner'),blocker=groupRoomPlanBlocker(db,context,id);
      return RoomPlanView.parse({...roster,people:roster.people.filter(p=>p.status!=='withdrawn'),id,title:event.title,revision:event.revision,version:plan.version,can_manage:owner&&!blocker,
        blocked_reason:owner?blocker:'只有發起者或管理員可以分配包間及指定付款人',rooms:plan.rooms});
    });
  });
  app.post('/api/v2/groups/:groupId/activities/:id/rooms',{bodyLimit:10*1024*1024,config:{groupMusicAccess:'required' as const,rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),input=SaveRoomPlan.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']);
    return db.transaction(()=>{
      const time=now(),result=groupMutation(db,security,request,reply,groupId,'rooms:'+id,input,context=>saveGroupRoomPlan(db,context,id,input,time),time,
        context=>{requireGroupOperationAccess(db,context,request);requireGroupEventScope(db,context,id,'owner');},
        (context,prior)=>{const linked=readGroupActivityResult(db,context,key);if(!linked||linked.id!==prior.id)throw Error('Invalid room result linkage');},()=>groupActivityWrite(db,security,request,groupId,id));
      recordGroupActivityOperation(db,groupActivityRead(db,security,request,groupId,id).context,key,{...result,removed:false},'rooms');return result;
    }).immediate();
  });
  app.get('/api/v2/groups/:groupId/activities/rooms-results/:requestId',groupActivityReadOptions,async request=>{
    const {groupId,requestId}=GroupRequestIdPath.parse(request.params),{context}=groupActivityResultRead(db,security,request,groupId,requestId);
    return withGroupTransaction(db,context,()=>{
      requireGroupOperationAccess(db,context,request);
      const row=db.prepare(`SELECT r.response_json FROM group_request_results r JOIN group_activity_operations o ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key
        WHERE r.group_id=? AND r.user_id=? AND r.request_key=? AND o.operation='rooms'`).get(groupId,context.actorId,requestId) as {response_json:string}|undefined;
      if(!row)return {state:'not_found' as const};readGroupActivityResult(db,context,requestId);return {state:'completed' as const,result:SettlementResult.parse(JSON.parse(row.response_json))};
    });
  });
  app.get('/api/v2/groups/:groupId/activities/:id/rooms/overview',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),context=activityGroupContext(db,groupId,activityViewer(security,request),id);
    requireGroupOperationAccess(db,context,request);return groupActivityRoomOverview(db,context,id);
  });
  app.get('/api/v2/groups/:groupId/activities/:id/rooms/history/:version',groupActivityReadOptions,async request=>{
    const {groupId,id,version}=GroupActivityVersionPath.parse(request.params),context=activityGroupContext(db,groupId,activityViewer(security,request),id);
    requireGroupOperationAccess(db,context,request);return groupActivityRoomOverview(db,context,id,version);
  });
  app.get('/api/v2/groups/:groupId/activities/:id/rooms/history',groupQueryReadOptions(db,security,'activity',request=>GroupActivityPath.parse(request.params),true),async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{before}=PositiveVersionQuery.parse(request.query),context=activityGroupContext(db,groupId,activityViewer(security,request),id);
    requireGroupOperationAccess(db,context,request);return groupRoomPlanHistory(db,context,id,before);
  });
}
