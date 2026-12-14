import { StrictRequestKeyPath } from '@qgroup/contracts/http-paths';
import { EmptyHttpQuery } from '@qgroup/contracts';
import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { z } from 'zod';
import { DomainError } from '@qgroup/domain';
import type { AdminSecurity } from './admin-security';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';

export function registerAdminOperations(app: FastifyInstance, db: DB, admin: AdminSecurity, original?:OriginalAdministrationBinding) {
  if(original)originalAdministrationGroup(db,original);
  app.get('/api/v2/admin/operations/:key', original?{onRequest:original.onRequest}:{}, async request => db.transaction(() => {
    const access = admin.authority(request);
    const { key } = StrictRequestKeyPath.parse(request.params);
    EmptyHttpQuery.parse(request.query);
    const scope = z.string().regex(/^[a-f0-9]{64}$/).parse(request.headers['x-admin-scope']);
    if (scope !== access.scope)
      throw withApiError(new DomainError('ADMIN_CHANGED', '原操作的管理授權已變更，請回原頁核對管理狀態。', 409));
    // Derive the receipt scope from current authority, never from a supplied token or target.
    return { committed: !!db.prepare('SELECT 1 FROM auth_requests WHERE token_hash=? AND request_key=?').get(access.receiptScope, key) };
  })());
}
