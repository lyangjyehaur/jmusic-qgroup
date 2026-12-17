import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { type DB, type GroupContext } from '@qgroup/database';
import { PageQuery, ChangeActivityLifecycle, RespondActivityConditions, ActivityLifecycleAction } from '@qgroup/contracts';
import { GroupActivityPath, GroupActivityPersonPath } from '@qgroup/contracts/http-paths';
import { z } from 'zod';
import type { Security } from './security';
import { activityViewer } from './activity-roster';
import { activityGroupContext } from './group-business';
import { groupActivityRead, groupActivityWrite, groupMutation } from './group-security';
import { groupActivityReadOptions, requireGroupOperationAccess } from './group-operation-access';
import { authorizeGroupLifecycle, groupActivityLifecycle, changeGroupActivityLifecycle } from './group-activity-lifecycle';
import { authorizeGroupConsent, groupActivityConditions, respondGroupActivityConditions } from './group-activity-conditions';
import { readGroupActivityResult, recordGroupActivityOperation } from './group-activity-results';
import type { ActivityBotDefaults } from './activity-bot';

export function registerGroupActivityState(app: FastifyInstance, db: DB, security: Security, now: () => Date, defaults: ActivityBotDefaults = {}) {
  const hookError = (eventId: string) => app.log.error({ eventId }, 'Group state bot hook failed; business write preserved');
  app.get('/api/v2/groups/:groupId/activities/:id/lifecycle', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params), { context } = groupActivityRead(db, security, request, groupId,id);
    requireGroupOperationAccess(db, context, request); return groupActivityLifecycle(db, context, id, now());
  });
  app.get('/api/v2/groups/:groupId/activities/:id/conditions', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params), { page } = PageQuery.parse(request.query);
    const context = activityGroupContext(db, groupId, activityViewer(security, request), id);
    requireGroupOperationAccess(db, context, request); return groupActivityConditions(db, context, id, page);
  });
  const options = { config: { groupMusicAccess: 'required' as const, rateLimit: { max: 30, timeWindow: '1 minute' } } };
  function write(request: FastifyRequest, reply: FastifyReply, groupId: string, id: string, input: unknown, operation: 'lifecycle' | 'consent', action: string,
    work: (context: GroupContext, time: Date) => { id: string; revision: number; removed: boolean }, personId?: string) {
    return db.transaction(() => {
      const time = now(), key = z.string().uuid().parse(request.headers['idempotency-key']);
      const result = groupMutation(db, security, request, reply, groupId, operation + ':' + id + ':' + (personId ?? '') + ':' + action, input,
        context => work(context, time), time, context => {
          requireGroupOperationAccess(db, context, request);
          if (operation === 'lifecycle') authorizeGroupLifecycle(db, context, id, ActivityLifecycleAction.parse(action));
          else authorizeGroupConsent(db, context, id, personId!);
        }, (context, prior) => { const linked = readGroupActivityResult(db, context, key); if (!linked || linked.id !== prior.id) throw Error('Invalid activity state result linkage'); },()=>groupActivityWrite(db,security,request,groupId,id,operation==='lifecycle'&&action==='remove'));
      recordGroupActivityOperation(db, groupActivityRead(db, security, request, groupId,id,operation==='lifecycle'&&action==='remove').context, key, result, operation, { personId, action }); return result;
    }).immediate();
  }
  app.post('/api/v2/groups/:groupId/activities/:id/lifecycle', options, async (request, reply) => {
    const { groupId, id } = GroupActivityPath.parse(request.params), input = ChangeActivityLifecycle.parse(request.body);
    return write(request, reply, groupId, id, input, 'lifecycle', input.action, (context, time) => changeGroupActivityLifecycle(db, context, id, input, time, defaults, hookError));
  });
  app.post('/api/v2/groups/:groupId/activities/:id/attendees/:personId/conditions', options, async (request, reply) => {
    const { groupId, id, personId } = GroupActivityPersonPath.parse(request.params), input = RespondActivityConditions.parse(request.body);
    return write(request, reply, groupId, id, input, 'consent', input.decision, (context, time) => respondGroupActivityConditions(db, context, id, personId, input, time, defaults, hookError), personId);
  });
}
