import { withApiError } from './error-display';
import type { FastifyRequest, FastifyReply } from 'fastify';
import {
  assertGroupSchema, requireGroupMember, withGroupTransaction,
  type DB, type GroupContext,
} from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { hash, type Security } from './security';

export function requireGroupReady(db: DB) {
  const schema = db.prepare('SELECT version FROM rebuild_schema').get() as { version: number } | undefined;
  if (schema?.version !== 20) throw withApiError(new DomainError('GROUP_MIGRATION_REQUIRED', '群空間尚未完成遷移', 503));
  assertGroupSchema(db);
}

export const groupAuthorityScope = (accountScope: string, context: GroupContext) =>
  hash(['qgroup-group-v1', accountScope, context.groupId, context.groupRevision,
    context.authorityRevision, context.policyRevision, context.role].join(':'));

export function groupMemberRead(db: DB, security: Security, request: FastifyRequest, groupId: string) {
  requireGroupReady(db);
  const user = security.scopedMember(request);
  return { user, context: requireGroupMember(db, groupId, user.id) };
}

export function groupMemberWrite(db: DB, security: Security, request: FastifyRequest, groupId: string) {
  requireGroupReady(db);
  const user = security.memberWrite(request), context = requireGroupMember(db, groupId, user.id);
  if (request.headers['x-group-scope'] !== groupAuthorityScope(user.scope, context))
    throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED', '群資格或設定已變更，請重新讀取後確認', 409));
  return { user, context };
}

/** Authorization is repeated before both a mutation and its receipt replay. */
export function groupMutation<T>(db: DB, security: Security, request: FastifyRequest, reply: FastifyReply, groupId: string,
  operation: string, input: unknown, work: (context: GroupContext) => T, now: Date,
  authorize: (context: GroupContext) => void = () => {},
  authorizeReplay: (context: GroupContext, result: T) => void = () => {}) {
  const { user, context } = groupMemberWrite(db, security, request, groupId);
  const key = z.string().uuid().parse(request.headers['idempotency-key']);
  const signature = 'group-v1:' + hash(JSON.stringify([groupId, operation, input]));
  return withGroupTransaction(db, context, () => {
    // Session changes are separate from group membership changes.
    const current = groupMemberWrite(db, security, request, groupId);
    if (current.user.id !== user.id) throw withApiError(new DomainError('ACCOUNT_CHANGED', '帳號已變更', 409));
    authorize(context);
    const previous = db.prepare('SELECT signature,response_json,response_status FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?')
      .get(groupId, user.id, key) as { signature: string; response_json: string; response_status: number } | undefined;
    if (previous) {
      if (previous.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
      const result = JSON.parse(previous.response_json) as T;
      authorizeReplay(context, result);
      reply.code(previous.response_status);
      return result;
    }
    const result = work(context);
    if (result && typeof result === 'object' && 'then' in result) throw Error('Group mutations require synchronous work');
    db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)')
      .run(groupId, user.id, key, signature, JSON.stringify(result), 200, now.toISOString());
    return result;
  }, true);
}

export function requireContextAdmin(context: GroupContext) {
  if (context.authority !== 'member' || context.role !== 'admin')
    throw withApiError(new DomainError('GROUP_ADMIN_REQUIRED', '需要本群管理權限', 403));
}
