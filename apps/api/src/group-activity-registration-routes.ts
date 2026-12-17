import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { type DB, type GroupContext } from '@qgroup/database';
import { PreviewRegistration, SubmitRegistration, ChangeRegistration } from '@qgroup/contracts';
import { GroupActivityPath, GroupActivityPersonPath } from '@qgroup/contracts/http-paths';
import { z } from 'zod';
import type { Security } from './security';
import { groupActivityRead, groupActivityWrite, groupMutation } from './group-security';
import { groupActivityReadOptions, requireGroupOperationAccess } from './group-operation-access';
import { authorizeGroupRegistration, groupRegistrationContext, previewGroupRegistration, submitGroupRegistration, changeGroupRegistration } from './group-activity-registration';
import { readGroupActivityResult, recordGroupActivityOperation } from './group-activity-results';
import type { ActivityBotDefaults } from './activity-bot';

export function registerGroupActivityRegistration(app: FastifyInstance, db: DB, security: Security, now: () => Date, defaults: ActivityBotDefaults = {}) {
  const hookError = (eventId: string) => app.log.error({ eventId }, 'Group registration bot hook failed; business write preserved');
  app.get('/api/v2/groups/:groupId/activities/:id/registration', groupActivityReadOptions, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params), { context } = groupActivityRead(db, security, request, groupId,id);
    requireGroupOperationAccess(db, context, request); return groupRegistrationContext(db, context, id, now());
  });
  const options = { config: { groupMusicAccess: 'required' as const, rateLimit: { max: 30, timeWindow: '1 minute' } } };
  app.post('/api/v2/groups/:groupId/activities/:id/registration/preview', options, async request => {
    const { groupId, id } = GroupActivityPath.parse(request.params), input = PreviewRegistration.parse(request.body);
    return db.transaction(() => {
      const { context } = groupActivityWrite(db, security, request, groupId,id); requireGroupOperationAccess(db, context, request);
      return previewGroupRegistration(db, context, id, input, now());
    })();
  });
  function write(request: FastifyRequest, reply: FastifyReply, groupId: string, id: string, input: unknown, action: string,
    run: (context: GroupContext, time: Date) => { id: string; revision: number; removed: boolean }, personId?: string) {
    return db.transaction(() => {
      const time = now(), key = z.string().uuid().parse(request.headers['idempotency-key']);
      const result = groupMutation(db, security, request, reply, groupId, 'registration:' + id + ':' + (personId ?? '') + ':' + action, input,
        context => run(context, time), time, context => {
          requireGroupOperationAccess(db, context, request); authorizeGroupRegistration(db, context, id, personId, action);
        }, (context, prior) => {
          const linked = readGroupActivityResult(db, context, key);
          if (!linked || linked.id !== prior.id) throw Error('Invalid registration result linkage');
        },()=>groupActivityWrite(db,security,request,groupId,id));
      recordGroupActivityOperation(db, groupActivityRead(db, security, request, groupId,id).context, key, result, 'registration', { personId, action });
      return result;
    }).immediate();
  }
  app.post('/api/v2/groups/:groupId/activities/:id/registration', options, async (request, reply) => {
    const { groupId, id } = GroupActivityPath.parse(request.params), input = SubmitRegistration.parse(request.body);
    return write(request, reply, groupId, id, input, 'signup', (context, time) => submitGroupRegistration(db, context, id, input, time, defaults, hookError));
  });
  app.post('/api/v2/groups/:groupId/activities/:id/attendees/:personId/registration', options, async (request, reply) => {
    const { groupId, id, personId } = GroupActivityPersonPath.parse(request.params), input = ChangeRegistration.parse(request.body);
    return write(request, reply, groupId, id, input, input.action, (context, time) => changeGroupRegistration(db, context, id, personId, input, time, defaults, hookError), personId);
  });
}
