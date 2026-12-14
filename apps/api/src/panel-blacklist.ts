import type {FastifyInstance} from 'fastify';
import type {Security} from './security';
import {apiFailure} from './error-response';
import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';

export function panelAccess(db: DB, userId: string) {
  const row = db.prepare('SELECT blocked,revision FROM panel_blacklist WHERE user_id=?').get(userId) as { blocked: number; revision: number } | undefined;
  return { blocked: !!row?.blocked, blockRevision: row?.revision ?? 0 };
}
export function assertPanelAccess(db: DB, userId: string) {
  if (panelAccess(db, userId).blocked) throw withApiError(new DomainError('ACCOUNT_BLOCKED', '此帳號已被拉黑，無法使用面板及成分功能。請聯絡管理員。', 403));
}

/** Match the live single-group fence in both HTTP compositions. */
export function registerPanelAccessHooks(app:FastifyInstance,security:Pick<Security,'read'|'assertAllowed'>){
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0]!;
    if (!path.startsWith('/api/') && !/^\/music\/api(?:\/|$)/.test(path) && !path.startsWith('/auth/')) return;
    const device = security.read(request);
    if (device?.kind !== 'member' || path === '/api/v2/session' || path === '/api/v2/auth/logout') return;
    // Keep every existing session; deleting it would grant anonymous panel access.
    try { security.assertAllowed(device.id); }
    catch (error) {
      if (!(error instanceof DomainError)) throw error;
      return reply.header('Cache-Control', 'no-store').header('Vary', 'Cookie').code(error.status).send(apiFailure(error));
    }
  });
  app.addHook('onSend', async (request, reply, payload) => {
    const path = request.url.split('?')[0]!;
    if (reply.statusCode >= 400 || path === '/api/v2/session' || path === '/api/v2/auth/logout' ||
      !path.startsWith('/api/') && !/^\/music\/api(?:\/|$)/.test(path) && !path.startsWith('/auth/')) return payload;
    const device = security.read(request);
    if (device?.kind !== 'member') return payload;
    // A blacklist change during an async lookup must also fence its response.
    try { security.assertAllowed(device.id); return payload; }
    catch (error) {
      if (!(error instanceof DomainError)) throw error;
      for (const header of ['Content-Length','Content-Disposition','Content-Encoding','ETag']) reply.removeHeader(header);
      reply.header('Cache-Control', 'no-store').header('Vary', 'Cookie').type('application/json').code(error.status);
      return JSON.stringify(apiFailure(error));
    }
  });
}
