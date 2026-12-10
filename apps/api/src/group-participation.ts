import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {ParticipationQuery} from '@qgroup/contracts';
import {GroupPath,GroupActivityPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {hash,type Security} from './security';
import {activityViewer} from './activity-roster';
import {activityGroupContext} from './group-business';
import {groupMemberRead} from './group-security';
import {groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {legacyParticipationMemberKey} from './participation';
import {projectParticipationCollection,projectParticipationMembers,filterParticipation,participationRecords,participationOverview,type ParticipationEvent,type ParticipationPerson} from './participation-model';
export const groupParticipationMemberKey=(groupId:string,id:string)=>hash(JSON.stringify(['qgroup-group-participation-member-v1',groupId,id]));
// Frozen migration provenance selects the original public identifiers even after
// other groups are added. It does not grant access or widen the group SQL.
function memberKeyForGroup(db:DB,context:GroupContext){
 const original=db.prepare("SELECT 1 FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2' AND b.group_id=?").get(context.groupId);
 return original?legacyParticipationMemberKey:(id:string)=>groupParticipationMemberKey(context.groupId,id);
}
const unavailable=()=>withApiError(new DomainError('NOT_FOUND','找不到公開的參加紀錄',404));
export function groupParticipationCollection(db:DB,context:GroupContext,now:Date,mine=false){
 return withGroupTransaction(db,context,()=>{if(!['member','public','bot'].includes(context.authority)||mine&&context.authority!=='member')throw unavailable();
  const rows=db.prepare(`SELECT e.* FROM events e WHERE e.group_id=? AND e.status!='deleted'
    AND e.lifecycle IN ('scheduled','ongoing','ended')
    AND (e.actual_started_at IS NOT NULL OR e.formation_state IN ('confirmed','formed') OR (SELECT count(*) FROM attendees a WHERE a.group_id=e.group_id AND a.event_id=e.id AND a.status='confirmed')>=e.minimum_participants)
    AND ${mine?`(e.visibility='public' OR e.owner_id=? OR EXISTS(SELECT 1 FROM event_access x WHERE x.group_id=e.group_id AND x.event_id=e.id AND x.user_id=?))
    AND EXISTS(SELECT 1 FROM attendees a WHERE a.group_id=e.group_id AND a.event_id=e.id AND a.status='confirmed' AND a.attendance!='absent' AND a.user_id=?)`:"e.visibility='public'"}`).all(context.groupId,...(mine?[context.actorId,context.actorId,context.actorId]:[])) as ParticipationEvent[];
  return projectParticipationCollection(rows,now);
 });
}
export function groupParticipationPeople(db:DB,context:GroupContext,qqClientId?:string){
 return withGroupTransaction(db,context,()=>{if(!['member','public','bot'].includes(context.authority))throw unavailable();
  return db.prepare(`SELECT a.event_id,CASE WHEN u.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id) THEN a.user_id END AS user_id,
    COALESCE(p.nickname,a.name) AS name,ep.avatar_url FROM attendees a LEFT JOIN users u ON u.id=a.user_id JOIN events e ON e.group_id=a.group_id AND e.id=a.event_id
    LEFT JOIN group_member_profiles p ON p.group_id=a.group_id AND p.user_id=a.user_id
    LEFT JOIN external_identities ei ON ei.user_id=u.id AND ei.provider='qq' AND ei.client_id=?
    LEFT JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id
    WHERE a.group_id=? AND a.status='confirmed' AND a.attendance!='absent' AND e.visibility='public' AND e.status!='deleted' AND e.lifecycle IN ('scheduled','ongoing','ended')`).all(qqClientId??'',context.groupId) as ParticipationPerson[];
 });
}
export function registerGroupParticipation(app:FastifyInstance,db:DB,security:Security,now:()=>Date,qqClientId?:string){
 app.get('/api/v2/groups/:groupId/activities/participation',groupQueryReadOptions(db,security,'activity',request=>GroupPath.parse(request.params)),async request=>{
  const {groupId}=GroupPath.parse(request.params),query=ParticipationQuery.parse(request.query),context=activityGroupContext(db,groupId,activityViewer(security,request));
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);return participationOverview(groupParticipationCollection(db,context,now()),query,groupParticipationPeople(db,context,qqClientId),memberKeyForGroup(db,context));});
 });
 app.get('/api/v2/groups/:groupId/activities/participation/members/:id',groupQueryReadOptions(db,security,'activity',request=>GroupPath.parse(request.params)),async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),query=ParticipationQuery.parse(request.query),context=activityGroupContext(db,groupId,activityViewer(security,request));
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const data=groupParticipationCollection(db,context,now()),member=projectParticipationMembers(groupParticipationPeople(db,context),data.events,memberKeyForGroup(db,context)).byId.get(id);if(!member)throw unavailable();return participationRecords(member.name,filterParticipation(data.events.filter(e=>member.events.has(e.id)),query),query);});
 });
 app.get('/api/v2/groups/:groupId/me/participation',groupQueryReadOptions(db,security,'member',request=>GroupPath.parse(request.params)),async request=>{
  const {groupId}=GroupPath.parse(request.params),query=ParticipationQuery.parse(request.query),{context}=groupMemberRead(db,security,request,groupId);
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const data=groupParticipationCollection(db,context,now(),true),name=(db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(groupId,context.actorId) as {nickname:string}).nickname;return {...participationRecords(name,filterParticipation(data.events,query),query),periods:data.periods,categories:data.categories};});
 });
}
