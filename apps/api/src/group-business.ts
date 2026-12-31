import { withActivityCards } from './activity-card-summary';
import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import {
  requireGroupMember, requirePublicAnimeCatalogGroup, requirePublicMusicCatalogGroup,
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
import { groupActivityReadOptions, groupQueryReadOptions, requireGroupOperationAccess } from './group-operation-access';
import { activityGroupContext } from './group-activity-context';
import { musicCatalogGroupContext } from './group-music-context';
import { groupMemberActivityDetails } from './group-activity-capabilities';
import {requireGroupPoll} from './group-time-poll-context';
import {recordGroupMusicOperation} from './group-music-results';
import {groupAnimeRow} from './group-anime-data';
import {requireGroupMusicProfile,resolveGroupMusicProfileId} from './group-music-match-data';
import {groupMusicProfileActiveSQL} from './group-music-profile-data';
import {groupTokenRead} from './group-activity-token-context';
import {isOriginalGroupRequest} from './group-original-request';

export { activityGroupContext } from './group-activity-context';

export function registerGroupBusiness(app: FastifyInstance, db: DB, security: Security, now: () => Date, qqClientId?: string) {
  app.get('/api/v2/groups/:groupId/activities/:id/session',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{context,user}=groupActivityRead(db,security,request,groupId,id);
    return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireGroupActivityAccess(db,context,id);
      return {groupId,id,authority:context.authority,authorityRevision:context.authorityRevision,scope:groupAuthorityScope(user.scope,context)};});
  });
  app.get('/api/v2/groups/:groupId/activities', groupQueryReadOptions(db, security, 'activity', request => GroupPath.parse(request.params)), async request => {
    const { groupId } = GroupPath.parse(request.params), query = ActivitiesQuery.parse(request.query);
    const context = activityGroupContext(db, groupId, activityViewer(security, request));
    requireGroupOperationAccess(db, context, request);
    return withGroupTransaction(db,context,()=>{
      const result=listGroupActivities(db, context, query.page, query.period, now(), query);
      return query.cards==='1'&&context.authority==='member'?withActivityCards(db,result,qqClientId,context.groupId):result;
    });
  });
  app.get('/api/v2/groups/:groupId/me/activities', groupQueryReadOptions(db, security, 'member', request => GroupPath.parse(request.params)), async request => {
    const { groupId } = GroupPath.parse(request.params), query = MyActivitiesQuery.parse(request.query);
    const { context } = groupMemberRead(db, security, request, groupId);
    requireGroupOperationAccess(db, context, request);
    return withGroupTransaction(db,context,()=>{
      const result=listMyGroupActivities(db, context, query.page, now(), query);
      return query.cards==='1'&&context.authority==='member'?withActivityCards(db,result,qqClientId,context.groupId):result;
    });
  });
  app.get('/api/v2/groups/:groupId/activities/:id', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params);
    const context = activityGroupContext(db, groupId, activityViewer(security, request), id);
    return withGroupTransaction(db,context,()=>{
      requireGroupOperationAccess(db, context, request);
      const time=now(),event=getGroupActivity(db, context, id, time);
      return ['member','resource'].includes(context.authority)?{...event,...groupMemberActivityDetails(db,context,id,time,qqClientId)}:event;
    });
  });
  app.get('/api/v2/groups/:groupId/music/entries', async request => {
    const { groupId } = GroupPath.parse(request.params);
    return groupCatalog(db, musicCatalogGroupContext(db, security, request, groupId));
  });
  app.get('/api/v2/groups/:groupId/me/music', async request => {
    const { groupId } = GroupPath.parse(request.params);
    const profile = getGroupProfile(db, groupMemberRead(db, security, request, groupId).context);
    if (!profile || !isOriginalGroupRequest(db, request, groupId)) return profile;
    // Retain the original repository's wire order after validating the values.
    return { id: profile.id, revision: profile.revision, updatedAt: profile.updatedAt, selections: profile.selections };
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
      const table={activity:'events',poll:'time_polls',profile:'music_profiles',entry:'music_entries',shout:'music_shouts',anime:'anime_entries'}[query.kind];
      const rows = db.prepare('SELECT group_id FROM '+table+' WHERE id=?').all(query.id) as { group_id: string }[];
      if(query.kind==='profile'&&!rows.length&&viewer){
        // Old QQ/legacy aliases can appear in several groups. Consider only
        // currently authorized candidates; an ambiguous old URL needs an
        // explicit group choice and never follows the saved preference.
        const candidates=db.prepare(`SELECT DISTINCT p.group_id,p.id FROM music_profiles p
          LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id
          LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id
          WHERE ${groupMusicProfileActiveSQL()} AND (l.legacy_key=? OR (c.contact_qq!='' AND c.contact_qq=?))`).all(query.id,query.id) as {group_id:string;id:string}[];
        const authorized=candidates.filter(candidate=>{
          try{const context=requireGroupMember(db,candidate.group_id,viewer);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireGroupMusicProfile(db,context);return true;});}
          catch(error){if(error instanceof DomainError&&(error.status===404||['MUSIC_ACCESS_REQUIRED','MUSIC_PROFILE_REQUIRED'].includes(error.code)))return false;throw error;}
        });
        if(authorized.length===1){const candidate=authorized[0]!;return GroupResourceNavigation.parse({groupId:candidate.group_id,path:groupPagePath(candidate.group_id,'/people/'+encodeURIComponent(candidate.id))});}
      }
      const row=rows.length===1?rows[0]:undefined;
      if (!row) throw withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
      try {
        if(query.purpose){const {context}=groupTokenRead(db,security,request,row.group_id,query.id,query.token!,query.purpose,now);
          return withGroupTransaction(db,context,()=>GroupResourceNavigation.parse({groupId:row.group_id,path:groupPagePath(row.group_id,'/activities/'+encodeURIComponent(query.id)+'/'+({access_accept:'access',roster_accept:'invitations',delegation_accept:'delegation',claim_request:'claims'}[query.purpose!])+'/'+query.token)}));
        }
        if(!['activity','poll'].includes(query.kind)){
          let context:GroupContext|undefined;
          if(viewer)try{context=requireGroupMember(db,row.group_id,viewer);}catch(error){if(!(error instanceof DomainError)||error.code!=='GROUP_NOT_FOUND')throw error;}
          context??=query.kind==='anime'?requirePublicAnimeCatalogGroup(db,row.group_id):query.kind==='entry'?requirePublicMusicCatalogGroup(db,row.group_id):undefined;
          if(!context)throw new DomainError('NOT_FOUND','找不到資源或沒有存取權限',404);
          const captured=context;
          return withGroupTransaction(db,captured,()=>{
            if(query.kind==='profile'||query.kind==='shout'){
              requireGroupOperationAccess(db,captured,request);requireGroupMusicProfile(db,captured);
              if(query.kind==='profile')resolveGroupMusicProfileId(db,captured,query.id);
              else if(!db.prepare(`SELECT 1 FROM music_shouts s WHERE s.group_id=? AND s.id=? AND (s.archived_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM music_profiles p WHERE p.group_id=s.group_id AND p.id=s.profile_id AND NOT (${groupMusicProfileActiveSQL()})))`).get(captured.groupId,query.id))throw new DomainError('NOT_FOUND','找不到資源或沒有存取權限',404);
            }else if(query.kind==='anime')groupAnimeRow(db,captured,query.id);
            else if(!db.prepare('SELECT 1 FROM music_entries WHERE group_id=? AND id=?').get(captured.groupId,query.id))throw new DomainError('NOT_FOUND','找不到資源或沒有存取權限',404);
            const path={profile:'/people/',entry:'/music/entries/',shout:'/people/shouts/',anime:'/anime/'}[query.kind as 'profile'|'entry'|'shout'|'anime'];
            return GroupResourceNavigation.parse({groupId:captured.groupId,path:groupPagePath(captured.groupId,path+encodeURIComponent(query.id))});
          });
        }
        const context = activityGroupContext(db, row.group_id, viewer, query.kind==='activity'?query.id:undefined);
        return withGroupTransaction(db, context, () => {
          requireGroupOperationAccess(db, context, request);
          if(query.kind==='poll')requireGroupPoll(db,context,query.id);else getGroupActivity(db, context, query.id, now());
          return GroupResourceNavigation.parse({ groupId: row.group_id, path: groupPagePath(row.group_id, (query.kind==='poll'?'/time-polls/':'/activities/') + encodeURIComponent(query.id)) });
        });
      } catch (error) {
        if (error instanceof DomainError && (error.status === 404 || ['MUSIC_ACCESS_REQUIRED','MUSIC_PROFILE_REQUIRED'].includes(error.code)))
          throw withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
        throw error;
      }
    })();
  });
}
