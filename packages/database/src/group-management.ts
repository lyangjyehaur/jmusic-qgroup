import { withDomainError } from '@qgroup/domain';
import type { DB, GroupContext } from './index';
import { assertGroupSchema, provisionGroup, withGroupTransaction,readGroupPolicy } from './groups';
import {
  CreateGroup, GroupAccountProfile, GroupMembers, GroupMembersQuery, GroupPolicyView,
  PlatformAccess, UpdateGroupPolicy, UpdateGroupState, GroupStateResult,
} from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { z } from 'zod';

const unavailable = () => withDomainError(new DomainError('GROUP_NOT_FOUND', '找不到群空間或沒有存取權限', 404));
const changed = () => withDomainError(new DomainError('GROUP_AUTHORITY_CHANGED', '群資格或設定已變更，請重新讀取後確認', 409));
const admin = (context: GroupContext) => {
  if (context.authority !== 'member' || context.role !== 'admin') throw withDomainError(new DomainError('GROUP_ADMIN_REQUIRED', '需要本群管理權限', 403));
};

export function readGroupAccountProfile(db: DB, context: GroupContext) {
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member') throw unavailable();
    const row = db.prepare('SELECT nickname,revision FROM group_member_profiles WHERE group_id=? AND user_id=?')
      .get(context.groupId, context.actorId);
    if (!row) throw unavailable();
    return GroupAccountProfile.parse(row);
  });
}

export function listGroupMemberships(db: DB, context: GroupContext, raw: z.input<typeof GroupMembersQuery>) {
  const query = GroupMembersQuery.parse(raw);
  return withGroupTransaction(db, context, () => {
    admin(context);
    const rows = db.prepare(`SELECT m.user_id AS userId,p.nickname,m.role,m.status,m.revision
      FROM group_memberships m JOIN group_member_profiles p ON p.group_id=m.group_id AND p.user_id=m.user_id
      WHERE m.group_id=? AND instr(lower(p.nickname),lower(?))>0
        AND NOT EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=m.user_id)
      ORDER BY p.nickname,m.user_id LIMIT 101 OFFSET ?`).all(context.groupId, query.q, (query.page - 1) * 100);
    return GroupMembers.parse({ members: rows.slice(0, 100), hasMore: rows.length > 100 });
  });
}

export function updateGroupPolicy(db: DB, context: GroupContext, raw: z.input<typeof UpdateGroupPolicy>, now = new Date()) {
  const input = UpdateGroupPolicy.parse(raw);
  return withGroupTransaction(db, context, () => {
    admin(context);
    const previous=readGroupPolicy(db,context).policy;
    const revision = input.revision + 1, stamp = now.toISOString();
    const result = db.prepare('UPDATE group_settings SET policy_json=?,revision=?,updated_at=? WHERE group_id=? AND revision=?')
      .run(JSON.stringify(input.policy), revision, stamp, context.groupId, input.revision);
    if (result.changes !== 1) throw changed();
    db.prepare('INSERT INTO group_settings_history VALUES(?,?,?,?,?)')
      .run(context.groupId, revision, JSON.stringify(input.policy), 'account:' + context.actorId, stamp);
    // Original clients use their retained setting versions, not the group policy revision.
    if(db.prepare("SELECT 1 FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2' AND b.group_id=?").get(context.groupId)){
      if(previous.nameRegistrationAllowed!==input.policy.nameRegistrationAllowed){
        db.prepare('UPDATE site_settings SET allow_name_registration=?,revision=revision+1 WHERE group_id=? AND id=1').run(Number(input.policy.nameRegistrationAllowed),context.groupId);
        db.prepare('INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,?,?,?,?)').run(context.groupId,'name_registration',Number(previous.nameRegistrationAllowed),Number(input.policy.nameRegistrationAllowed),stamp);
      }
      if(previous.musicAccessRequired!==input.policy.musicAccessRequired)
        db.prepare('INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,?,?,?,?)').run(context.groupId,'music_access_required',Number(previous.musicAccessRequired),Number(input.policy.musicAccessRequired),stamp);
    }
    return GroupPolicyView.parse({ policy: input.policy, revision });
  }, true);
}

declare const platformBrand: unique symbol;
export type PlatformContext = Readonly<{
  userId: string; role: 'group_operations' | 'maintenance'; revision: number;
  [platformBrand]: true;
}>;
const authorities = new WeakMap<object, DB>();

/** A group administrator and the legacy rescue credential confer no platform role. */
export function requirePlatformRole(db: DB, userId: string, role: PlatformContext['role']): PlatformContext {
  assertGroupSchema(db);
  const row = db.prepare(`SELECT revision FROM platform_roles WHERE user_id=? AND role=? AND active=1
    AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=?)`).get(userId, role, userId) as { revision: number } | undefined;
  if (!row) throw withDomainError(new DomainError('PLATFORM_ROLE_REQUIRED', '需要平台維運權限', 403));
  const context = Object.freeze({ userId, role, revision: row.revision }) as PlatformContext;
  authorities.set(context, db);
  return context;
}

export function withPlatformTransaction<T>(db: DB, context: PlatformContext, work: () => T, write = false): T {
  const transaction = db.transaction(() => {
    if (authorities.get(context) !== db) throw withDomainError(new DomainError('PLATFORM_ROLE_REQUIRED', '需要平台維運權限', 403));
    const current = requirePlatformRole(db, context.userId, context.role);
    if (current.revision !== context.revision) throw changed();
    const result = work();
    if (result && typeof result === 'object' && 'then' in result) throw Error('Platform transactions require synchronous work');
    return result;
  });
  return write ? transaction.immediate() : transaction();
}

export function readPlatformAccess(db: DB, userId: string) {
  assertGroupSchema(db);
  return PlatformAccess.parse({ roles: (db.prepare(`SELECT role FROM platform_roles WHERE user_id=? AND active=1
    AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=?) ORDER BY role`).all(userId, userId) as { role: string }[]).map(row => row.role) });
}

export function createAuthorizedGroup(db: DB, context: PlatformContext, input: z.input<typeof CreateGroup>, now = new Date()) {
  return withPlatformTransaction(db, context, () => {
    if (context.role !== 'group_operations') throw withDomainError(new DomainError('PLATFORM_ROLE_REQUIRED', '需要群空間維運權限', 403));
    return provisionGroup(db, input, 'account:' + context.userId, now);
  }, true);
}

export function updateGroupState(db: DB, context: PlatformContext, groupId: string, raw: z.input<typeof UpdateGroupState>, now = new Date()) {
  const input = UpdateGroupState.parse(raw);
  return withPlatformTransaction(db, context, () => {
    if (context.role !== 'group_operations') throw withDomainError(new DomainError('PLATFORM_ROLE_REQUIRED', '需要群空間維運權限', 403));
    const row = db.prepare('SELECT name,status,revision FROM groups WHERE id=?').get(groupId) as { name: string; status: string; revision: number } | undefined;
    if (!row) throw unavailable();
    if (row.revision !== input.revision) throw changed();
    const revision = input.revision + 1, stamp = now.toISOString();
    db.prepare('UPDATE groups SET status=?,revision=?,updated_at=? WHERE id=? AND revision=?')
      .run(input.status, revision, stamp, groupId, input.revision);
    db.prepare('INSERT INTO group_history VALUES(?,?,?,?,?,?)').run(groupId, revision, 'account:' + context.userId,
      JSON.stringify(row), JSON.stringify({ ...row, status: input.status, revision }), stamp);
    // Jobs and bindings retain their immutable destination and delivery state.
    // Workers must check the current group status before claiming or sending.
    return GroupStateResult.parse({ id: groupId, status: input.status, revision });
  }, true);
}
