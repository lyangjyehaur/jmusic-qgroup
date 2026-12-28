import type {FastifyInstance} from 'fastify';
import {hasActivityPlans,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {z} from 'zod';
import {NotificationsQuery,TodosQuery,MarkNotificationsRead,InboxTodos} from '@qgroup/contracts';
import {GroupPath,GroupRequestKeyPath} from '@qgroup/contracts/http-paths';
import {activityState,DomainError} from '@qgroup/domain';
import {groupMemberRead,groupMutation,requireContextAdmin} from './group-security';
import {requireGroupActivityAccess,groupEventScopes,readGroupEvent} from './group-activities-repository';
import {groupFinanceSummary} from './group-finance-context';
import {legacyStamp} from './activity-arrangements';
import {effectiveAnswer} from './activity-plans';
import type {Security} from './security';
export function groupInboxTodos(db:DB,context:GroupContext,filter:string|undefined,time:Date){
 return withGroupTransaction(db,context,()=>{const user=context.actorId,todos:z.infer<typeof InboxTodos>['todos']=[];
  if(filter)requireGroupActivityAccess(db,context,filter);
  if(!filter&&hasActivityPlans(db)){
   const pending=db.prepare(`WITH polls AS (
    SELECT id,current_json,(${effectiveAnswer}) AS answer FROM activity_plans
    WHERE group_id=@group AND event_id IS NULL AND closed_at IS NULL
     AND json_extract(current_json,'$.mode')='poll'
     AND (json_extract(current_json,'$.deadline')='' OR julianday(json_extract(current_json,'$.deadline'))>julianday(@now)))
    SELECT id,json_extract(current_json,'$.title') AS title,json_extract(current_json,'$.slots[0].day') AS day
    FROM polls WHERE json_type(answer) IN ('text','object')
    ORDER BY id`).all({group:context.groupId,viewer:user,now:time.toISOString()}) as {id:string;title:string;day:string|null}[];
   for(const p of pending)todos.push({eventId:p.id,title:p.title,kind:p.day?'planDates':'planTimes'});
  }
  const ids=filter?[filter]:(db.prepare("SELECT id FROM events WHERE group_id=? AND status!='deleted' ORDER BY starts_at,id").all(context.groupId) as {id:string}[]).map(row=>row.id);
  for(const id of ids){try{requireGroupActivityAccess(db,context,id);}catch(error){if(error instanceof DomainError&&error.code==='NOT_FOUND')continue;throw error;}
   const event=readGroupEvent(db,context,id),scopes=groupEventScopes(db,context,id),active=!['ended','cancelled','draft'].includes(event.lifecycle)&&!event.archived_at,terminal=['ended','cancelled'].includes(event.lifecycle),settled=!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(context.groupId,id);
   const people=db.prepare("SELECT manager_id,status,withdrawal_requested,confirmation_state FROM attendees WHERE group_id=? AND event_id=? AND status IN ('confirmed','waiting','tentative')").all(context.groupId,id) as {manager_id:string;status:string;withdrawal_requested:number;confirmation_state:string}[];
   const add=(kind:z.infer<typeof InboxTodos>['todos'][number]['kind'],extra:{count?:number;amountCents?:number}={})=>todos.push({eventId:id,title:event.title,kind,...extra});
   if(active&&people.some(p=>p.manager_id===user&&p.confirmation_state!=='accepted'))add('conditions');
   if(db.prepare("SELECT 1 FROM attendee_claims c JOIN attendees a ON a.group_id=c.group_id AND a.id=c.attendee_id WHERE c.group_id=? AND c.event_id=? AND c.status='requested' AND c.expires_at>? AND (a.manager_id=? OR ?) LIMIT 1").get(context.groupId,id,legacyStamp(time),user,scopes.has('roster')?1:0))add('claims');
   if(active&&!settled&&scopes.has('roster')&&people.some(p=>p.withdrawal_requested))add('withdrawal');
   if(active&&event.owner_id===user&&event.minimum_participants&&event.formation_state!=='confirmed'&&(people.filter(p=>p.status==='confirmed').length>=event.minimum_participants||Date.parse(event.deadline)<=time.getTime()))add('formation');
   if(active&&scopes.has('schedule')&&activityState(event,time).estimatedOver)add('finish');
   if(terminal&&scopes.has('settlement')&&!settled&&!event.archived_at)add('settlement');
   const finance=groupFinanceSummary(db,context,id);
   if(scopes.has('settlement')&&finance.pending_count)add('reports',{count:finance.pending_count});
   if(finance.my_outstanding_cents&&finance.my_outstanding_cents>0)add('payment',{amountCents:finance.my_outstanding_cents});
   if(finance.my_refund_due_cents&&finance.my_refund_due_cents>0)add('refund',{amountCents:finance.my_refund_due_cents});
   if(scopes.has('settlement')&&finance.detailed&&finance.state!=='closed')add('reconcile');
  }
  return InboxTodos.parse({todos,eventTitle:filter?readGroupEvent(db,context,filter).title:null,serverTime:legacyStamp(time)});
 });
}
export function registerGroupInbox(app:FastifyInstance,db:DB,security:Security,now:()=>Date){
 const planning=hasActivityPlans(db);
 const inbox=`WITH inbox AS (
   SELECT n.id,n.event_id,n.kind,n.message,n.created_at,n.read_at FROM notifications n
    JOIN events e ON e.group_id=n.group_id AND e.id=n.event_id
    WHERE n.group_id=@groupId AND n.user_id=@userId AND e.status!='deleted'
   ${planning?`UNION ALL SELECT n.id,n.plan_id,'plan_poll',n.message,n.created_at,n.read_at
    FROM activity_plan_notices n LEFT JOIN events e ON e.group_id=n.group_id AND e.id=n.plan_id
    WHERE n.group_id=@groupId AND n.user_id=@userId AND (e.id IS NULL OR (e.status!='deleted' AND e.visibility='public'))`:''})`;
 const unread=(c:GroupContext)=>(db.prepare(inbox+' SELECT count(*) AS n FROM inbox WHERE read_at IS NULL').get({groupId:c.groupId,userId:c.actorId}) as {n:number}).n;
 const read=(request:Parameters<Security['scopedMember']>[0],reply:{header:(key:string,value:string)=>unknown})=>{const {groupId}=GroupPath.parse(request.params);reply.header('Cache-Control','no-store');return groupMemberRead(db,security,request,groupId).context;};
 app.get('/api/v2/groups/:groupId/me/notifications/count',async(request,reply)=>{const c=read(request,reply);return withGroupTransaction(db,c,()=>({unreadCount:unread(c)}));});
 app.get('/api/v2/groups/:groupId/me/notifications',async(request,reply)=>{const c=read(request,reply),{before}=NotificationsQuery.parse(request.query);return withGroupTransaction(db,c,()=>{
  const rows=db.prepare(inbox+" SELECT CAST(n.id AS TEXT) AS id,n.event_id,n.kind,n.message,n.created_at,n.read_at FROM inbox n WHERE n.id<@before ORDER BY n.id DESC LIMIT 101").all({groupId:c.groupId,userId:c.actorId,before:before?BigInt(before):9223372036854775807n}) as {id:string;event_id:string;kind:string;message:string;created_at:string;read_at:string|null}[];
  return {notifications:rows.slice(0,100).map(row=>({id:row.id,eventId:row.event_id,kind:row.kind,message:row.message,createdAt:row.created_at,readAt:row.read_at})),unreadCount:unread(c),nextBefore:rows.length>100?rows[99]!.id:null};
 });});
 app.post('/api/v2/groups/:groupId/me/notifications/read',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=MarkNotificationsRead.parse(request.body);reply.header('Cache-Control','no-store');return groupMutation(db,security,request,reply,groupId,'POST me/notifications/read',input,c=>{for(const id of input.ids){
   if(planning)db.prepare('UPDATE activity_plan_notices SET read_at=COALESCE(read_at,?) WHERE group_id=? AND user_id=? AND id=?').run(legacyStamp(now()),groupId,c.actorId,BigInt(id));
   db.prepare('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE group_id=? AND user_id=? AND id=?').run(legacyStamp(now()),groupId,c.actorId,BigInt(id));}return {ok:true};},now());});
 app.get('/api/v2/groups/:groupId/me/todos',async(request,reply)=>{const c=read(request,reply),{event}=TodosQuery.parse(request.query);return groupInboxTodos(db,c,event,now());});
 for(const area of ['me','admin'])app.get('/api/v2/groups/:groupId/'+area+'/operations/:key',async(request,reply)=>{const {groupId,key}=GroupRequestKeyPath.parse(request.params),c=groupMemberRead(db,security,request,groupId).context;reply.header('Cache-Control','no-store');return withGroupTransaction(db,c,()=>{if(area==='admin')requireContextAdmin(c);return {committed:!!db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,c.actorId,key)};});});
}
