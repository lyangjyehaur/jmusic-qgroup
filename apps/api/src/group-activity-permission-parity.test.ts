import { afterEach, expect, it } from 'vitest';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireActivityGrantGroup, type DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { attendancePermission } from './activity-attendance';
import { requireActivityAccess } from './activity-access';
import { eventRow } from './activity-arrangements';
import { requireSettlement } from './settlement-context';
import { groupActivityAttendance, authorizeGroupAttendance } from './group-activity-attendance';
import { requireGroupSettlement } from './group-settlement-context';
import { recordGroupActivityOperation, readGroupActivityResult } from './group-activity-results';
import { recordGroupSettlementOperation, readGroupSettlementResult } from './group-settlement-results';

const groupId = 'g_' + 'a'.repeat(32), time = new Date('2026-12-10T00:22:37Z');
const databases: DB[] = [];
afterEach(() => { for (const db of databases.splice(0)) db.close(); });
function permissionResult(work: () => unknown) {
  try { work(); return { allowed: true }; }
  catch (error) {
    if (!(error instanceof DomainError)) throw error;
    return { allowed: false, status: error.status, code: error.code, message: error.message };
  }
}
function setup(scopes: string[] = [], admin = false) {
  const source = openDatabase(':memory:'), db = openDatabase(':memory:');
  databases.push(source, db);
  for (const copy of [source, db]) {
    fixture(copy);
    if (admin) copy.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'unit')").run();
    for (const id of ['listen', 'invite', 'draft']) {
      copy.prepare('INSERT INTO event_roles(id,event_id,user_id,permissions_json,created_at) VALUES(?,?,?,?,?)')
        .run('role-' + id, id, 'bob', JSON.stringify(scopes), time.toISOString());
      copy.prepare('INSERT INTO event_access VALUES(?,?,?)').run(id, 'bob', time.toISOString());
    }
    copy.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('person','listen','alice','alice','小青','self','confirmed',?,?)")
      .run(time.toISOString(), time.toISOString());
  }
  migrateGroupIsolation(db, { sourceId: 'permission-parity', groupId, name: 'A', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, time);
  return { source, db };
}

const scopeCases = [[], ['roster'], ['attendance'], ['settlement'], ['attendance', 'roster'], ['attendance', 'settlement'], ['attendance', 'roster', 'settlement']];
it.each(scopeCases.map(scopes => ({ scopes })))('preserves original attendance, onsite and settlement permissions for $scopes', ({ scopes }) => {
  const { source, db } = setup(scopes), context = requireGroupMember(db, groupId, 'bob'), before = db.serialize();
  for (const id of ['listen', 'invite', 'draft', 'deleted', 'missing']) {
    const user = { id: 'bob', nickname: '小白' };
    const attendance = permissionResult(() => attendancePermission(source, id, user));
    expect(permissionResult(() => groupActivityAttendance(db, context, id, time)), id + ':read').toEqual(attendance);
    if (id === 'listen')
      expect(permissionResult(() => authorizeGroupAttendance(db, context, id, 'person')), id + ':change').toEqual(attendance);
    expect(permissionResult(() => authorizeGroupAttendance(db, context, id)), id + ':onsite')
      .toEqual(permissionResult(() => attendancePermission(source, id, user, true)));
    expect(permissionResult(() => requireGroupSettlement(db, context, id)), id + ':settlement')
      .toEqual(permissionResult(() => { requireActivityAccess(source, id, user.id); requireSettlement(source, eventRow(source, id)!, user.id); }));
  }
  expect(db.serialize()).toEqual(before);
});

it.each(['alice', 'bob'])('preserves owner and original admin permissions for %s', actor => {
  const { source, db } = setup([], true), context = requireGroupMember(db, groupId, actor);
  for (const id of ['listen', 'invite', 'draft', 'deleted']) {
    expect(permissionResult(() => authorizeGroupAttendance(db, context, id)))
      .toEqual(permissionResult(() => attendancePermission(source, id, { id: actor, nickname: actor }, true)));
    expect(permissionResult(() => requireGroupSettlement(db, context, id)))
      .toEqual(permissionResult(() => { requireActivityAccess(source, id, actor); requireSettlement(source, eventRow(source, id)!, actor); }));
  }
});

it('keeps exact resource grants and another group independent from the original permission results', () => {
  const { source, db } = setup(['attendance', 'roster', 'settlement']);
  const other = provisionGroup(db, { name: 'B', adminUserIds: ['alice'] }, 'offline:unit', time).id;
  db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId);
  const context = requireActivityGrantGroup(db, groupId, 'listen', 'bob'), before = db.serialize();
  expect(permissionResult(() => authorizeGroupAttendance(db, context, 'listen')))
    .toEqual(permissionResult(() => attendancePermission(source, 'listen', { id: 'bob', nickname: '小白' }, true)));
  expect(permissionResult(() => requireGroupSettlement(db, context, 'listen')).allowed).toBe(true);
  for (const id of ['invite', 'draft', 'missing']) {
    expect(permissionResult(() => authorizeGroupAttendance(db, context, id)).status).toBe(404);
    expect(permissionResult(() => requireGroupSettlement(db, context, id)).status).toBe(404);
  }
  const otherContext = requireGroupMember(db, other, 'alice');
  expect(permissionResult(() => authorizeGroupAttendance(db, otherContext, 'listen')).status).toBe(404);
  expect(permissionResult(() => requireGroupSettlement(db, otherContext, 'listen')).status).toBe(404);
  expect(db.serialize()).toEqual(before);
  db.prepare("DELETE FROM event_roles WHERE group_id=? AND event_id='listen' AND user_id='bob'").run(groupId);
  expect(permissionResult(() => authorizeGroupAttendance(db, context, 'listen')).status).toBe(409);
  const current = requireActivityGrantGroup(db, groupId, 'listen', 'bob');
  expect(permissionResult(() => authorizeGroupAttendance(db, current, 'listen')).code).toBe('ATTENDANCE_PERMISSION');
  expect(permissionResult(() => requireGroupSettlement(db, current, 'listen')).code).toBe('SETTLEMENT');
  db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id='listen' AND user_id='bob'").run(groupId);
  expect(permissionResult(() => requireGroupSettlement(db, context, 'listen')).allowed).toBe(false);
});

it('rechecks original permission errors when recovering attendance, onsite and settlement receipts', () => {
  const { db } = setup(['attendance', 'roster', 'settlement']), context = requireGroupMember(db, groupId, 'bob');
  const attendance = { id: 'listen', revision: 5, removed: false }, settlement = { id: 'listen', revision: 5, version: 1, changed: true };
  db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,'listen',1,100,1,'',?,'bob','小白','published','[]')")
    .run(groupId, time.toISOString());
  for (const [key, response] of [['attendance', { id: 'listen', revision: 5 }], ['onsite', { id: 'listen', revision: 5 }], ['settlement', settlement]] as const)
    db.prepare('INSERT INTO group_request_results(group_id,user_id,request_key,signature,response_json,response_status,created_at) VALUES(?,?,?,?,?,200,?)')
      .run(groupId, 'bob', key, 'unit', JSON.stringify(response), time.toISOString());
  recordGroupActivityOperation(db, context, 'attendance', attendance, 'attendance', { personId: 'person', action: 'change' });
  recordGroupActivityOperation(db, context, 'onsite', attendance, 'onsite', { action: 'add' });
  recordGroupSettlementOperation(db, context, 'settlement', settlement);
  expect(readGroupActivityResult(db, context, 'attendance')).toEqual(attendance);
  expect(readGroupActivityResult(db, context, 'onsite')).toEqual(attendance);
  expect(readGroupSettlementResult(db, context, 'settlement')).toEqual(settlement);
  db.prepare("DELETE FROM event_roles WHERE group_id=? AND event_id='listen' AND user_id='bob'").run(groupId);
  const before = db.serialize();
  expect(permissionResult(() => readGroupActivityResult(db, context, 'attendance')))
    .toEqual({ allowed: false, status: 403, code: 'ATTENDANCE_PERMISSION', message: '沒有出席管理權限' });
  expect(permissionResult(() => readGroupActivityResult(db, context, 'onsite')))
    .toEqual({ allowed: false, status: 403, code: 'ATTENDANCE_PERMISSION', message: '現場補錄需要名單及出席管理權限' });
  expect(permissionResult(() => readGroupSettlementResult(db, context, 'settlement')))
    .toEqual({ allowed: false, status: 403, code: 'SETTLEMENT', message: '只有發起者或指定結算人可以管理結算' });
  expect(db.serialize()).toEqual(before);
  db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId);
  expect(permissionResult(() => readGroupActivityResult(db, context, 'attendance')).allowed).toBe(false);
  expect(permissionResult(() => readGroupSettlementResult(db, context, 'settlement')).allowed).toBe(false);
});
