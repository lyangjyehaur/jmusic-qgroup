import { withApiError } from './error-display';
import type { FastifyRequest, FastifyReply } from 'fastify';
import {
  assertGroupSchema, GROUP_SCHEMA_VERSION, requireGroupMember, requireActivityGrantGroup, requireClaimRequestGroup, withGroupTransaction,
  type DB, type GroupContext,
} from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { hash, type Security } from './security';
import {checkpointGroupAdministration} from './group-checkpoint';
import {originalGroupRequestMatches} from './group-original-request';

export function requireGroupReady(db: DB) {
  const schema = db.prepare('SELECT version FROM rebuild_schema').get() as { version: number } | undefined;
  if (schema?.version !== GROUP_SCHEMA_VERSION) throw withApiError(new DomainError('GROUP_MIGRATION_REQUIRED', '群空間尚未完成遷移', 503));
  assertGroupSchema(db);
}

export const groupAuthorityScope = (accountScope: string, context: GroupContext) =>
  hash(JSON.stringify(['qgroup-group-v2', accountScope, context.groupId, context.groupRevision,
    context.authority, context.authorityRevision, context.policyRevision, context.role,
    context.resourceKind ?? null, context.resourceId ?? null, context.purpose ?? null, context.credentialHash ?? null,context.removedOwner??false,context.receiptId??null]));

/** Original URLs select their immutable source; explicit group URLs retain their proof. */
export function groupWriteScopeMatches(db:DB,request:FastifyRequest,accountScope:string,context:GroupContext) {
  const original=originalGroupRequestMatches(db,request,context);
  return original===undefined?request.headers['x-group-scope']===groupAuthorityScope(accountScope,context):original;
}

/** A receipt stores the scope of the already authorized original request. */
export function groupRequestScope(db:DB,request:FastifyRequest,accountScope:string,context:GroupContext):string {
  const original=originalGroupRequestMatches(db,request,context);
  if(original===false)throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));
  return original?groupAuthorityScope(accountScope,context):request.headers['x-group-scope'] as string;
}

export function groupActivityRead(db: DB, security: Security, request: FastifyRequest, groupId: string, eventId: string,allowRemovedOwner=false) {
  requireGroupReady(db);
  const user=security.scopedMember(request);
  let context:GroupContext;
  try { context=requireGroupMember(db,groupId,user.id); }
  catch (error) {
    if (!(error instanceof DomainError) || error.code!=='GROUP_NOT_FOUND') throw error;
    context=requireActivityGrantGroup(db,groupId,eventId,user.id,allowRemovedOwner);
  }
  return {user,context};
}
export function groupActivityWrite(db: DB, security: Security, request: FastifyRequest, groupId: string, eventId: string,allowRemovedOwner=false) {
  security.memberWrite(request);
  const resolved=groupActivityRead(db,security,request,groupId,eventId,allowRemovedOwner);
  if (!groupWriteScopeMatches(db,request,resolved.user.scope,resolved.context))
    throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));
  return resolved;
}
/** Locate only the caller's receipt ownership, then authorize the exact resource. */
export function groupActivityResultRead(db:DB,security:Security,request:FastifyRequest,groupId:string,key:string) {
  requireGroupReady(db);const user=security.scopedMember(request);
  const claim=db.prepare("SELECT event_id,item_id FROM group_activity_authority_operations WHERE group_id=? AND user_id=? AND request_key=? AND protocol='claim' AND action='request'")
    .get(groupId,user.id,key) as {event_id:string;item_id:string}|undefined;
  if(claim)return {user,context:requireClaimRequestGroup(db,groupId,claim.event_id,claim.item_id,user.id)};
  try{return {user,context:requireGroupMember(db,groupId,user.id)};}
  catch(error){if(!(error instanceof DomainError)||error.code!=='GROUP_NOT_FOUND')throw error;}
  const row=db.prepare(`SELECT event_id FROM group_activity_operations WHERE group_id=? AND user_id=? AND request_key=?
    UNION ALL SELECT event_id FROM group_activity_authority_operations WHERE group_id=? AND user_id=? AND request_key=?
    UNION ALL SELECT event_id FROM group_finance_operations WHERE group_id=? AND user_id=? AND request_key=?
    UNION ALL SELECT event_id FROM group_settlement_operations WHERE group_id=? AND user_id=? AND request_key=?
    UNION ALL SELECT event_id FROM group_playlist_operations WHERE group_id=? AND user_id=? AND request_key=?`)
    .get(groupId,user.id,key,groupId,user.id,key,groupId,user.id,key,groupId,user.id,key,groupId,user.id,key) as {event_id:string}|undefined;
  if(!row)throw withApiError(new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404));
  return {user,context:requireActivityGrantGroup(db,groupId,row.event_id,user.id,true)};
}

export function groupMemberRead(db: DB, security: Security, request: FastifyRequest, groupId: string) {
  requireGroupReady(db);
  const user = security.scopedMember(request);
  return { user, context: requireGroupMember(db, groupId, user.id) };
}

export function groupMemberWrite(db: DB, security: Security, request: FastifyRequest, groupId: string) {
  requireGroupReady(db);
  const user = security.memberWrite(request), context = requireGroupMember(db, groupId, user.id);
  if (!groupWriteScopeMatches(db,request,user.scope,context))
    throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED', '群資格或設定已變更，請重新讀取後確認', 409));
  return { user, context };
}

/** Authorization is repeated before both a mutation and its receipt replay. */
export const groupMutationSignature=(groupId:string,operation:string,input:unknown)=>'group-v1:'+hash(JSON.stringify([groupId,operation,input]));
export function groupMutation<T>(db: DB, security: Security, request: FastifyRequest, reply: FastifyReply, groupId: string,
  operation: string, input: unknown, work: (context: GroupContext) => T, now: Date,
  authorize: (context: GroupContext) => void = () => {},
  authorizeReplay: (context: GroupContext, result: T) => void = () => {},
  resolve = () => groupMemberWrite(db, security, request, groupId),
  projectReceipt?: (context: GroupContext) => {signature: string; createdAt: string} | undefined) {
  const { user, context } = resolve();
  if(context.groupId!==groupId || context.actorId!==user.id) throw Error('Invalid mutation authority');
  const key = z.string().uuid().parse(request.headers['idempotency-key']);
  return withGroupTransaction(db, context, () => {
    // Session changes are separate from group membership changes.
    const current = resolve();
    if (current.user.id !== user.id) throw withApiError(new DomainError('ACCOUNT_CHANGED', '帳號已變更', 409));
    authorize(context);
    const projection = projectReceipt?.(context), signature = projection?.signature ?? groupMutationSignature(groupId,operation,input);
    const previous = db.prepare('SELECT signature,response_json,response_status FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?')
      .get(groupId, user.id, key) as { signature: string; response_json: string; response_status: number } | undefined;
    if (previous) {
      if (previous.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
      const result = JSON.parse(previous.response_json) as T;
      authorizeReplay(context, result);
      reply.code(previous.response_status);
      return result;
    }
    if(/^[A-Z]+ admin\//.test(operation))checkpointGroupAdministration(db,context,now);
    const result = work(context);
    if (result && typeof result === 'object' && 'then' in result) throw Error('Group mutations require synchronous work');
    db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)')
      .run(groupId, user.id, key, signature, JSON.stringify(result), 200, projection?.createdAt ?? now.toISOString());
    return result;
  }, true);
}

export function requireContextAdmin(context: GroupContext) {
  if (context.authority !== 'member' || context.role !== 'admin')
    throw withApiError(new DomainError('GROUP_ADMIN_REQUIRED', '需要本群管理權限', 403));
}
