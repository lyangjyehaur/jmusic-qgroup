import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { PageQuery, CreateActivityDraft, SaveActivityDraft, RemoveActivityDraft, PublishActivityDraft, ViewCreateIntent } from '@qgroup/contracts';
import { GroupPath, GroupActivityPath, GroupRequestIdPath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { withApiError } from './error-display';
import type { Security } from './security';
import { groupMemberRead, groupMemberWrite, groupActivityRead, groupActivityWrite, groupActivityResultRead, groupMutation } from './group-security';
import { groupEventScopes, requireGroupActivityAccess } from './group-activities-repository';
import { groupRemovalBlocker, requireGroupEventScope } from './group-activity-arrangements';
import { createGroupActivity, saveGroupActivity, publishGroupActivityDraft, removeGroupActivityDraft, requireGroupActivitySchedule, canAssistGroupActivitySchedule } from './group-activity-commands';
import { storedArrangement, legacyStamp } from './activity-arrangements';
import { groupHasSettlement } from './group-activity-arrangements';
import { priorGroupActivityIntent, recordGroupActivityIntent, recordGroupActivityOperation, authorizeGroupActivityResult,
  readGroupActivityResult, viewGroupActivityIntent, type GroupActivityOperation } from './group-activity-results';
import { groupActivityReadOptions, requireGroupOperationAccess } from './group-operation-access';
import type { ActivityBotDefaults } from './activity-bot';
import {viewGroupPollIntent} from './group-time-poll-results';

export function groupActivityDraft(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupActivityAccess(db, context, id), scopes = groupEventScopes(db, context, id);
    if (!scopes.size) throw withApiError(new DomainError('NOT_FOUND', '找不到活動草稿', 404));
    if (event.lifecycle !== 'draft') throw withApiError(new DomainError('NOT_A_DRAFT', '活動已發布；草稿輸入仍保留，請回到活動核對', 409));
    const owner = db.prepare(`SELECT COALESCE(p.nickname,u.nickname) AS nickname FROM users u
      LEFT JOIN group_member_profiles p ON p.group_id=? AND p.user_id=u.id WHERE u.id=?`).get(context.groupId, event.owner_id) as { nickname: string };
    const blocker = groupRemovalBlocker(db, context, id);
    return { id, revision: event.revision, ownerName: owner.nickname, isOwner: scopes.has('owner'), canEdit: scopes.has('schedule'),
      canRemove: scopes.has('owner') && !blocker, removalBlocker: blocker, values: storedArrangement(event) };
  });
}
export function groupActivityArrangements(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupActivityAccess(db, context, id);
    if (event.lifecycle === 'draft') throw withApiError(new DomainError('IS_DRAFT', '活動尚未發布，請從活動草稿編輯', 409));
    const owner = event.owner_id === context.actorId, assisted = !owner && canAssistGroupActivitySchedule(context, event);
    const canEdit = (groupEventScopes(db, context, id).has('schedule') || assisted) && !['ended', 'cancelled'].includes(event.lifecycle) && !event.archived_at && !groupHasSettlement(db, context, event);
    const name = db.prepare(`SELECT COALESCE(p.nickname,u.nickname) AS nickname FROM users u
      LEFT JOIN group_member_profiles p ON p.group_id=? AND p.user_id=u.id WHERE u.id=?`).get(context.groupId, event.owner_id) as { nickname: string };
    return { id, revision: event.revision, ownerName: name.nickname, isOwner: owner, assisted, canEdit, canRemove: false, removalBlocker: '', values: storedArrangement(event) };
  });
}

export function registerGroupActivityDrafts(app: FastifyInstance, db: DB, security: Security, now: () => Date, defaults: ActivityBotDefaults = {}) {
  app.get('/api/v2/groups/:groupId/me/activity-drafts', groupActivityReadOptions, async request => {
    const { groupId } = GroupPath.parse(request.params), { page } = PageQuery.parse(request.query);
    const { context } = groupMemberRead(db, security, request, groupId);
    return withGroupTransaction(db, context, () => {
      requireGroupOperationAccess(db, context, request);
      const rows = db.prepare(`SELECT e.id,e.title,e.starts_at,e.owner_id,e.revision,COALESCE(p.nickname,u.nickname) AS owner_name
        FROM events e JOIN users u ON u.id=e.owner_id LEFT JOIN group_member_profiles p ON p.group_id=e.group_id AND p.user_id=e.owner_id
        LEFT JOIN event_roles r ON r.group_id=e.group_id AND r.event_id=e.id AND r.user_id=?
        WHERE e.group_id=? AND e.lifecycle='draft' AND e.status!='deleted' AND (e.owner_id=? OR json_array_length(r.permissions_json)>0)
        ORDER BY e.created_at DESC,e.id DESC LIMIT 21 OFFSET ?`).all(context.actorId, groupId, context.actorId, (page - 1) * 20) as
        { id:string; title:string; starts_at:string; owner_id:string; revision:number; owner_name:string }[];
      return { page, hasMore: rows.length > 20, drafts: rows.slice(0, 20).map(row => ({ id: row.id, title: row.title, startsAt: row.starts_at,
        ownerName: row.owner_name, isOwner: row.owner_id === context.actorId, canEdit: groupEventScopes(db, context, row.id).has('schedule'), revision: row.revision })) };
    });
  });
  app.get('/api/v2/groups/:groupId/activities/:id/draft', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params), { context } = groupActivityRead(db, security, request, groupId,id);
    requireGroupOperationAccess(db, context, request); return groupActivityDraft(db, context, id);
  });
  app.get('/api/v2/groups/:groupId/activities/:id/arrangements', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params), { context } = groupActivityRead(db, security, request, groupId,id);
    requireGroupOperationAccess(db, context, request); return groupActivityArrangements(db, context, id);
  });
  app.get('/api/v2/groups/:groupId/activities/operation-results/:requestId', groupActivityReadOptions, async request => {
    const { groupId, requestId } = GroupRequestIdPath.parse(request.params), { context } = groupActivityResultRead(db, security, request, groupId,requestId);
    requireGroupOperationAccess(db, context, request); const result = readGroupActivityResult(db, context, requestId);
    return result ? { state: 'completed' as const, result } : { state: 'not_found' as const };
  });
  const options = { config: { groupMusicAccess: 'required' as const, rateLimit: { max: 20, timeWindow: '1 minute' } } };
  function write(request: FastifyRequest, reply: FastifyReply, groupId: string, operation: GroupActivityOperation, input: unknown,
    work: (context: GroupContext, time: Date) => { id: string; revision: number; removed: boolean }, id?: string) {
    return db.transaction(() => {
      const time = now(), key = z.string().uuid().parse(request.headers['idempotency-key']);
      const result = groupMutation(db, security, request, reply, groupId, 'activity:' + operation + ':' + (id ?? ''), input,
        context => work(context, time), time, context => {
          requireGroupOperationAccess(db, context, request);
          if (id) {
            if (operation === 'arrangement') requireGroupActivitySchedule(db, context, id);
            else requireGroupEventScope(db, context, id, operation === 'draft' ? 'schedule' : 'owner', true);
          }
        }, (context, prior) => {
          const linked = readGroupActivityResult(db, context, key);
          if (!linked || linked.id !== prior.id) throw Error('Invalid activity result linkage');
          authorizeGroupActivityResult(db, context, prior, operation);
        },()=>id?groupActivityWrite(db,security,request,groupId,id,operation==='remove'):groupMemberWrite(db,security,request,groupId));
      const { context } = id?groupActivityRead(db, security, request, groupId,id,operation==='remove'):groupMemberRead(db,security,request,groupId);
      recordGroupActivityOperation(db, context, key, result, operation);
      return result;
    }).immediate();
  }
  const hookError = (id: string) => app.log.error({ eventId: id }, 'Group activity bot hook failed; business write preserved');
  app.post('/api/v2/groups/:groupId/activities/drafts', options, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params), input = CreateActivityDraft.parse(request.body);
    return write(request, reply, groupId, 'create', input, (context, time) => {
      const prior = priorGroupActivityIntent(db, context, input.clientIntent, input); if (prior) return prior;
      const result = createGroupActivity(db, context, input, time, defaults, hookError);
      recordGroupActivityIntent(db, context, input.clientIntent, input, result, legacyStamp(time)); return result;
    });
  });
  app.put('/api/v2/groups/:groupId/activities/:id/draft', options, async (request, reply) => {
    const { groupId, id } = GroupActivityPath.parse(request.params), input = SaveActivityDraft.parse(request.body);
    return write(request, reply, groupId, 'draft', input, (context, time) => saveGroupActivity(db, context, id, input, time, true, defaults, hookError), id);
  });
  app.put('/api/v2/groups/:groupId/activities/:id/arrangements', options, async (request, reply) => {
    const { groupId, id } = GroupActivityPath.parse(request.params), input = SaveActivityDraft.parse(request.body);
    return write(request, reply, groupId, 'arrangement', input, (context, time) => saveGroupActivity(db, context, id, input, time, false, defaults, hookError), id);
  });
  app.post('/api/v2/groups/:groupId/activities/:id/draft/publish', options, async (request, reply) => {
    const { groupId, id } = GroupActivityPath.parse(request.params), input = PublishActivityDraft.parse(request.body);
    return write(request, reply, groupId, 'publish', input, (context, time) => publishGroupActivityDraft(db, context, id, input.revision, time, defaults, hookError), id);
  });
  app.post('/api/v2/groups/:groupId/activities/:id/draft/remove', options, async (request, reply) => {
    const { groupId, id } = GroupActivityPath.parse(request.params), input = RemoveActivityDraft.parse(request.body);
    return write(request, reply, groupId, 'remove', input, (context, time) => removeGroupActivityDraft(db, context, id, input.revision, time), id);
  });
  app.post('/api/v2/groups/:groupId/me/create-intents/view', options, async request => {
    const { groupId } = GroupPath.parse(request.params), input = ViewCreateIntent.parse(request.body);
    return db.transaction(() => {
      const { context } = groupMemberRead(db, security, request, groupId); security.memberWrite(request);
      requireGroupOperationAccess(db, context, request); return input.kind==='poll'?viewGroupPollIntent(db,context,input.intent):viewGroupActivityIntent(db, context, input.intent);
    })();
  });
}
