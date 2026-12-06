import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import {
  requireGroupMember, requirePublicActivityGroup, requireActivityGrantGroup,
  withGroupTransaction, type DB, type GroupContext,
} from '@qgroup/database';
import { ActivitiesQuery, MyActivitiesQuery, SaveProfile, LegacyResourceQuery, GroupResourceNavigation } from '@qgroup/contracts';
import { GroupPath, GroupActivityPath } from '@qgroup/contracts/http-paths';
import { DomainError, groupPagePath } from '@qgroup/domain';
import { z } from 'zod';
import { type Security } from './security';
import { activityViewer } from './activity-roster';
import { groupMemberRead, groupActivityRead, groupAuthorityScope, groupMutation, requireGroupReady } from './group-security';
import { getGroupActivity, listGroupActivities, listMyGroupActivities, requireGroupActivityAccess } from './group-activities-repository';
import { groupCatalog, getGroupProfile, saveGroupProfile, groupMusicEpoch } from './group-music-repository';
import { groupActivityReadOptions, requireGroupOperationAccess } from './group-operation-access';
import { groupActivityCapabilities } from './group-activity-capabilities';
import {requireGroupPoll} from './group-time-poll-context';
import {recordGroupMusicOperation} from './group-music-results';
import {groupTokenRead} from './group-activity-token-context';

export function activityGroupContext(db: DB, groupId: string, userId: string | null, eventId?: string): GroupContext {
  requireGroupReady(db);
  if (userId) {
    try { return requireGroupMember(db, groupId, userId); }
    catch (error) { if (!(error instanceof DomainError) || error.code !== 'GROUP_NOT_FOUND') throw error; }
    if (eventId) {
      try { return requireActivityGrantGroup(db, groupId, eventId, userId); }
      catch (error) { if (!(error instanceof DomainError) || error.code !== 'GROUP_NOT_FOUND') throw error; }
    }
  }
  return requirePublicActivityGroup(db, groupId);
}

export function registerGroupBusiness(app: FastifyInstance, db: DB, security: Security, now: () => Date) {
  app.get('/api/v2/groups/:groupId/activities/:id/session',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{context,user}=groupActivityRead(db,security,request,groupId,id);
    return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireGroupActivityAccess(db,context,id);
      return {groupId,id,authority:context.authority,authorityRevision:context.authorityRevision,scope:groupAuthorityScope(user.scope,context)};});
  });
  app.get('/api/v2/groups/:groupId/activities', groupActivityReadOptions, async request => {
    const { groupId } = GroupPath.parse(request.params), query = ActivitiesQuery.parse(request.query);
    const context = activityGroupContext(db, groupId, activityViewer(security, request));
    requireGroupOperationAccess(db, context, request);
    return listGroupActivities(db, context, query.page, query.period, now(), query);
  });
  app.get('/api/v2/groups/:groupId/me/activities', groupActivityReadOptions, async request => {
    const { groupId } = GroupPath.parse(request.params), query = MyActivitiesQuery.parse(request.query);
    const { context } = groupMemberRead(db, security, request, groupId);
    requireGroupOperationAccess(db, context, request);
    return listMyGroupActivities(db, context, query.page, now(), query);
  });
  app.get('/api/v2/groups/:groupId/activities/:id', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params);
    const context = activityGroupContext(db, groupId, activityViewer(security, request), id);
    return withGroupTransaction(db,context,()=>{
      requireGroupOperationAccess(db, context, request);
      const time=now(),event=getGroupActivity(db, context, id, time);
      return ['member','resource'].includes(context.authority)?{...event,capabilities:groupActivityCapabilities(db,context,id,time)}:event;
    });
  });
  app.get('/api/v2/groups/:groupId/music/entries', async request => {
    const { groupId } = GroupPath.parse(request.params);
    return groupCatalog(db, groupMemberRead(db, security, request, groupId).context);
  });
  app.get('/api/v2/groups/:groupId/me/music', async request => {
    const { groupId } = GroupPath.parse(request.params);
    return getGroupProfile(db, groupMemberRead(db, security, request, groupId).context);
  });
  app.put('/api/v2/groups/:groupId/me/music', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params), input = SaveProfile.parse(request.body), time = now();
    const requestKey = z.string().uuid().parse(request.headers['idempotency-key']);
    return db.transaction(() => {
      const result = groupMutation(db, security, request, reply, groupId, 'PUT me/music', input,
        context => saveGroupProfile(db, context, input, time), time, context => {
          const prior = db.prepare('SELECT profile_id FROM music_profile_receipts WHERE group_id=? AND user_id=? AND request_key=?')
            .get(groupId, context.actorId, requestKey) as { profile_id: string } | undefined;
          if (prior && (input.musicEpoch !== groupMusicEpoch(db, context) || getGroupProfile(db, context)?.id !== prior.profile_id))
            throw withApiError(new DomainError('PROFILE_REASSIGNED', '成分關聯已變更，請核對目前成分；原操作不會重新保存', 410));
        });
      if (reply.statusCode === 200) {
        const { user, context } = groupMemberRead(db, security, request, groupId);
        if (getGroupProfile(db, context)?.id !== result.id) throw withApiError(new DomainError('PROFILE_REASSIGNED', '成分關聯已變更，請核對目前成分；原操作不會重新保存', 410));
        db.prepare('INSERT OR IGNORE INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?)')
          .run(groupId, user.id, requestKey, result.id);
        recordGroupMusicOperation(db,context,requestKey,result.id,'selection',input.musicEpoch);
      }
      return result;
    }).immediate();
  });
  app.get('/api/v2/navigation/resource', groupActivityReadOptions, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const query = LegacyResourceQuery.parse(request.query); requireGroupReady(db);
    // This ownership lookup is the sole unscoped locator. No resource data is returned before authorization.
    return db.transaction(() => {
      const viewer = activityViewer(security, request);
      const table=query.kind==='poll'?'time_polls':'events';
      const row = db.prepare('SELECT group_id FROM '+table+' WHERE id=?').get(query.id) as { group_id: string } | undefined;
      if (!row) throw withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
      try {
        if(query.purpose){const {context}=groupTokenRead(db,security,request,row.group_id,query.id,query.token!,query.purpose,now);
          return withGroupTransaction(db,context,()=>GroupResourceNavigation.parse({groupId:row.group_id,path:groupPagePath(row.group_id,'/activities/'+encodeURIComponent(query.id)+'/'+({access_accept:'access',roster_accept:'invitations',delegation_accept:'delegation',claim_request:'claims'}[query.purpose!])+'/'+query.token)}));
        }
        const context = activityGroupContext(db, row.group_id, viewer, query.kind==='activity'?query.id:undefined);
        return withGroupTransaction(db, context, () => {
          requireGroupOperationAccess(db, context, request);
          if(query.kind==='poll')requireGroupPoll(db,context,query.id);else getGroupActivity(db, context, query.id, now());
          return GroupResourceNavigation.parse({ groupId: row.group_id, path: groupPagePath(row.group_id, (query.kind==='poll'?'/time-polls/':'/activities/') + encodeURIComponent(query.id)) });
        });
      } catch (error) {
        if (error instanceof DomainError && (error.status === 404 || error.code === 'MUSIC_ACCESS_REQUIRED'))
          throw withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
        throw error;
      }
    })();
  });
}
