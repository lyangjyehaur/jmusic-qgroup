import type {FastifyInstance} from 'fastify';
import {provisionGroup,requireGroupMember,requireActivityGrantGroup,readGroupAccountProfile,withGroupTransaction,type DB} from '@qgroup/database';
import {CreateReservationWorkspace,ReservationActivitiesQuery} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {type Security} from './security';
import {groupAuthorityScope,requireGroupReady} from './group-security';
import {getGroupActivity} from './group-activities-repository';

// One private activity workspace per account. It has no user supplied name,
// membership invitation or discovery surface. Participants receive event grants.
const ownerRef=(id:string)=>'wechat-reservations:'+id;
export function registerWechatReservations(app:FastifyInstance,db:DB,security:Security,now:()=>Date){
 function workspace(userId:string){
  return db.prepare(`SELECT g.id FROM groups g JOIN group_history h ON h.group_id=g.id AND h.revision=1
   WHERE h.actor_ref=? AND g.status='active' ORDER BY g.id LIMIT 1`).get(ownerRef(userId)) as {id:string}|undefined;
 }
 function view(user:{id:string;scope:string}){
  const own=workspace(user.id);if(!own)return {workspace:null};
  const context=requireGroupMember(db,own.id,user.id);
  return {workspace:{id:own.id,scope:groupAuthorityScope(user.scope,context),nickname:readGroupAccountProfile(db,context).nickname}};
 }
 app.get('/api/v2/reservations/session',async(request,reply)=>{
  reply.header('Cache-Control','no-store');const user=security.scopedMember(request);requireGroupReady(db);
  return db.transaction(()=>view(user))();
 });
 app.post('/api/v2/reservations/workspace',{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async(request,reply)=>{
  CreateReservationWorkspace.parse(request.body);
  reply.header('Cache-Control','no-store');return db.transaction(()=>{
   const user=security.memberWrite(request);requireGroupReady(db);
   if(!workspace(user.id))provisionGroup(db,{name:'活动预约',policy:{admission:'listed'},adminUserIds:[user.id]},ownerRef(user.id),now());
   return view(user);
  }).immediate();
 });
 app.get('/api/v2/reservations/activities',async(request,reply)=>{
  reply.header('Cache-Control','no-store');const user=security.scopedMember(request);requireGroupReady(db);
  const query=ReservationActivitiesQuery.parse(request.query);
  return db.transaction(()=>{
   // This locator selects only this product's workspaces and caller-owned access.
   // Each projection below revalidates current membership or exact event grants.
   const rows=db.prepare(`SELECT e.group_id,e.id,e.owner_id FROM events e JOIN groups g ON g.id=e.group_id AND g.status='active'
    WHERE e.status!='deleted' AND e.lifecycle!='draft'
     AND EXISTS(SELECT 1 FROM group_history h WHERE h.group_id=e.group_id AND h.revision=1 AND h.actor_ref LIKE 'wechat-reservations:%')
     AND (e.owner_id=? OR EXISTS(SELECT 1 FROM event_access x WHERE x.group_id=e.group_id AND x.event_id=e.id AND x.user_id=?))
    ORDER BY e.starts_at,e.group_id,e.id`).all(user.id,user.id) as {group_id:string;id:string;owner_id:string}[];
   const events=[];const time=now();
   for(const row of rows){
    try{
     let context;
     try{context=requireGroupMember(db,row.group_id,user.id)}catch(error){
      if(!(error instanceof DomainError)||error.code!=='GROUP_NOT_FOUND')throw error;
      context=requireActivityGrantGroup(db,row.group_id,row.id,user.id);
     }
     const event=withGroupTransaction(db,context,()=>getGroupActivity(db,context,row.id,time));
     const own=db.prepare(`SELECT status FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status IN ('confirmed','waiting','tentative') LIMIT 1`).get(row.group_id,row.id,user.id) as {status:string}|undefined;
     const past=event.archived||event.estimatedOver||['ended','cancelled'].includes(event.phase);
     if(query.filter==='past'?!past:past)continue;
     if(query.filter==='organizing'&&row.owner_id!==user.id||query.filter==='registered'&&!own)continue;
     if(query.q&&!`${event.title} ${event.location}`.toLocaleLowerCase().includes(query.q.toLocaleLowerCase()))continue;
     events.push({...event,groupId:row.group_id,isOrganizer:row.owner_id===user.id,myRegistration:own?.status??null});
    }catch(error){if(error instanceof DomainError&&error.status===404)continue;throw error}
   }
   const offset=(query.page-1)*30;return {events:events.slice(offset,offset+30),page:query.page,hasMore:events.length>offset+30};
  })();
 });
}
