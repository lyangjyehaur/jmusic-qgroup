import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, changeGroupMemberships, type DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { ActivityArrangementInput, ChangeActivityLifecycle, PreviewRegistration } from '@qgroup/contracts';
import { fixture } from '../testsupport/fixture';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupActivityState } from './group-activity-state';
import { registerGroupActivityDrafts } from './group-activity-drafts';
import { createGroupActivity, saveGroupActivity } from './group-activity-commands';
import { previewGroupRegistration, submitGroupRegistration } from './group-activity-registration';
import { groupActivityLifecycle, changeGroupActivityLifecycle } from './group-activity-lifecycle';
import { activityLifecycle, prepareActivityLifecycle, executeActivityLifecycle } from './activity-lifecycle';
import { eventRow } from './activity-arrangements';
import { readGroupActivityResult } from './group-activity-results';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA = 'g_' + 'a'.repeat(32), moment = new Date('2026-12-06T08:00:00Z'), origin = 'https://state.invalid';
const cleanup: (() => Promise<void>)[] = []; afterEach(async () => { for (const work of cleanup.splice(0).reverse()) await work(); });
const values = ActivityArrangementInput.parse({ title:'活動', category:'其他', location:'地點', startsAt:'2099-12-12T06:00:00Z', deadline:'2099-12-11T06:00:00Z', capacity:0, minimumParticipants:4 });
const capture = (db: DB, groupId: string) => groupOwnedTables.map(table => [table,db.prepare('SELECT * FROM "' + table + '" WHERE group_id=?').all(groupId)]);
async function setup() {
  const db = openDatabase(':memory:'); fixture(db); db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice', moment.toISOString());
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const groupB = provisionGroup(db, { name:'B', adminUserIds:['alice'] }, 'offline:unit', moment).id;
  changeGroupMemberships(db, requireGroupAdmin(db, groupB, 'alice'), { members:[{ userId:'bob', role:'member', status:'active', revision:0 }] }, moment);
  const alice = requireGroupMember(db, groupB, 'alice'), activity = createGroupActivity(db, alice, { values, publish:true, confirm:true, acceptConditions:true }, moment), bob = requireGroupMember(db, groupB, 'bob');
  const input = PreviewRegistration.parse({ revision:activity.revision, people:[{ isSelf:true, payerKind:'self' }], queueMode:'individual', intent:'registered' });
  const preview = previewGroupRegistration(db, bob, activity.id, input, moment);
  submitGroupRegistration(db, bob, activity.id, { ...input, previewToken:preview.token, conditionsVersion:preview.conditionsVersion, acceptConditions:true, acceptPartial:true, confirm:true }, moment);
  const app = Fastify(), security = createSecurity(db, origin, () => moment, 'unit-secret'); await app.register(cookie); registerHttpResponseValidation(app);
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.status).send({ code:error.code, message:error.message });
    if (error instanceof z.ZodError) return reply.code(400).send({ code:'INVALID_INPUT' }); return reply.code(500).send({ code:'INTERNAL_ERROR' });
  });
  registerGroupActivityDrafts(app, db, security, () => moment); registerGroupActivityState(app, db, security, () => moment); await app.ready();
  cleanup.push(async () => { await app.close(); db.close(); });
  const headers = (userId = 'alice') => ({ cookie:'kanban_session=fixture-' + userId, 'x-account-scope':accountScope(userId) });
  const writeHeaders = (userId = 'alice') => {
    const user = { kind:'member' as const, id:userId, nickname:userId, tokenHash:hash('fixture-' + userId), scope:accountScope(userId) };
    return { ...headers(userId), origin, 'x-csrf-token':security.csrf(user), 'x-group-scope':groupAuthorityScope(user.scope, requireGroupMember(db, groupB, userId)), 'idempotency-key':randomUUID() };
  };
  return { db, app, groupB, id:activity.id, alice, bob, headers, writeHeaders, base:'/api/v2/groups/' + groupB + '/activities/' + activity.id };
}

it('preserves all original lifecycle state/action projections and history behavior', async () => {
  const source = openDatabase(':memory:'), db = openDatabase(':memory:'); fixture(source); fixture(db);
  cleanup.push(async () => { source.close(); db.close(); });
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const context = requireGroupMember(db, groupA, 'alice'), user = { id:'alice', nickname:'小青' }, id = 'listen';
  expect(groupActivityLifecycle(db, context, id, moment)).toEqual(activityLifecycle(source, id, user.id, moment));
  for (const action of ['pause','resume','formation','start','finish','archive','unarchive','cancel'] as const) {
    const input = ChangeActivityLifecycle.parse({ revision:eventRow(source, id)!.revision, action, reason:action === 'cancel' ? '取消原因' : '', confirm:true });
    const prior = source.transaction(() => executeActivityLifecycle(source, prepareActivityLifecycle(source, eventRow(source, id)!, user.id, action, input.reason, moment), user, moment, {}, () => {}))();
    expect(changeGroupActivityLifecycle(db, context, id, input, moment)).toEqual(prior);
    expect(groupActivityLifecycle(db, context, id, moment)).toEqual(activityLifecycle(source, id, user.id, moment));
  }
  const rows = db.prepare('SELECT * FROM event_audit WHERE group_id=? AND event_id=?').all(groupA, id).map(raw => { const row = { ...raw as Record<string,unknown> }; delete row.group_id; return row; });
  expect(rows).toEqual(source.prepare('SELECT * FROM event_audit WHERE event_id=?').all(id));
});

it('recovers migrated original operation results only with their current operation permissions', () => {
  const db = openDatabase(':memory:'); fixture(db); cleanup.push(async () => { db.close(); });
  db.exec(`INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party','listen','bob','individual','before');
    INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,payer_kind,status,created_at,updated_at)
      VALUES('person','listen','bob','bob','party','小白','self','confirmed','before','before');`);
  const result = { id:'listen', revision:4, removed:false }, digest = 'a'.repeat(64);
  for (const [userId,key,signature] of [
    ['alice','lifecycle','activity-lifecycle:listen:pause:' + digest],
    ['alice','arrangement','activity-management:arrangement:listen:' + digest],
    ['bob','consent','activity-management:consent:listen:person:' + digest],
    ['bob','registration','activity-registration:listen:person:edit:' + digest],
  ]) db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run(userId, key, signature, JSON.stringify(result), moment.toISOString());
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const alice = requireGroupMember(db, groupA, 'alice'), bob = requireGroupMember(db, groupA, 'bob');
  expect(readGroupActivityResult(db, alice, 'lifecycle')).toEqual(result);
  expect(readGroupActivityResult(db, alice, 'arrangement')).toEqual(result);
  expect(readGroupActivityResult(db, bob, 'consent')).toEqual(result);
  expect(readGroupActivityResult(db, bob, 'registration')).toEqual(result);
  expect(readGroupActivityResult(db, alice, 'consent')).toBeUndefined();
  db.prepare('UPDATE attendees SET manager_id=? WHERE group_id=? AND event_id=? AND id=?').run('alice', groupA, 'listen', 'person');
  expect(() => readGroupActivityResult(db, bob, 'consent')).toThrow('只能確認本人');
  expect(() => readGroupActivityResult(db, bob, 'registration')).toThrow();
  db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run('bob', groupA, 'listen');
  expect(() => readGroupActivityResult(db, alice, 'lifecycle')).toThrow();
  expect(() => readGroupActivityResult(db, alice, 'arrangement')).toThrow();
});

it('applies B lifecycle changes without altering A and requires owner rights/reasons before replay', async () => {
  const { db, app, base, headers, writeHeaders } = await setup(), before = capture(db, groupA);
  const state = (await app.inject({ url:base + '/lifecycle', headers:headers() })).json();
  const request = { method:'POST' as const, url:base + '/lifecycle', headers:writeHeaders(), payload:{ revision:state.revision, action:'formation', reason:'', confirm:true } };
  expect((await app.inject(request)).json().code).toBe('LIFECYCLE_REASON');
  expect((await app.inject({ ...request, headers:writeHeaders('bob'), payload:{ ...request.payload, reason:'成團說明' } })).statusCode).toBe(403);
  const accepted = { ...request, payload:{ ...request.payload, reason:'仍決定成團' } }, formed = await app.inject(accepted);
  expect(formed.statusCode, formed.body).toBe(200); expect((await app.inject(accepted)).json()).toEqual(formed.json());
  let revision = formed.json().revision;
  for (const action of ['start','finish','archive','unarchive'] as const) {
    const result = await app.inject({ method:'POST', url:base + '/lifecycle', headers:writeHeaders(), payload:{ revision, action, reason:'', confirm:true } });
    expect(result.statusCode, result.body).toBe(200); revision = result.json().revision;
  }
  const removed = await app.inject({ method:'POST', url:base + '/lifecycle', headers:writeHeaders(), payload:{ revision, action:'remove', reason:'', confirm:true } });
  expect(removed.statusCode).toBe(409); expect(capture(db, groupA)).toEqual(before);
});

it('limits new-condition responses to the actual manager; declining retains the old arrangement and signup', async () => {
  const { db, app, groupB, id, alice, base, headers, writeHeaders } = await setup(), before = capture(db, groupA);
  const event = db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupB, id) as { revision:number };
  saveGroupActivity(db, alice, id, { revision:event.revision, values:{ ...values, location:'新地點' }, reason:'變更地點' }, moment, false);
  const current = await app.inject({ url:base + '/conditions', headers:headers('bob') }); expect(current.statusCode, current.body).toBe(200);
  const state = current.json(), person = state.people[0]; expect(person.acceptedVersion).toBe(1); expect(person.confirmationState).toBe('pending');
  const request = { method:'POST' as const, url:base + '/attendees/' + person.id + '/conditions', headers:writeHeaders('bob'),
    payload:{ revision:state.revision, conditionsVersion:2, decision:'declined', reason:'時間需協調' } };
  expect((await app.inject({ ...request, headers:writeHeaders('alice') })).statusCode).toBe(403);
  const declined = await app.inject(request); expect(declined.statusCode, declined.body).toBe(200); expect((await app.inject(request)).json()).toEqual(declined.json());
  const retained = db.prepare('SELECT status,confirmation_state,accepted_conditions_version FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(groupB, id, person.id);
  expect(retained).toEqual({ status:'confirmed', confirmation_state:'declined', accepted_conditions_version:1 });
  const accepted = await app.inject({ ...request, headers:writeHeaders('bob'), payload:{ ...request.payload, revision:declined.json().revision, decision:'accepted', reason:'' } });
  expect(accepted.statusCode, accepted.body).toBe(200);
  expect(capture(db, groupA)).toEqual(before); expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('recovers owner removal results, and atomically rolls back a failed lifecycle audit', async () => {
  const { db, app, groupB, alice, headers, writeHeaders } = await setup();
  const activity = createGroupActivity(db, alice, { values:{ ...values, minimumParticipants:0 }, publish:true, confirm:true, acceptConditions:true }, moment);
  const base = '/api/v2/groups/' + groupB + '/activities/' + activity.id, request = { method:'POST' as const, url:base + '/lifecycle', headers:writeHeaders(), payload:{ revision:activity.revision, action:'remove', reason:'', confirm:true } };
  const result = await app.inject(request); expect(result.statusCode, result.body).toBe(200); expect((await app.inject(request)).json()).toEqual(result.json());
  expect((await app.inject({ url:'/api/v2/groups/' + groupB + '/activities/operation-results/' + request.headers['idempotency-key'], headers:headers() })).json()).toEqual({ state:'completed', result:result.json() });
  const other = createGroupActivity(db, alice, { values }, moment), before = capture(db, groupB);
  db.exec("CREATE TRIGGER fail_state_audit BEFORE INSERT ON event_audit BEGIN SELECT RAISE(ABORT,'unit failure'); END");
  const failed = await app.inject({ method:'POST', url:'/api/v2/groups/' + groupB + '/activities/' + other.id + '/lifecycle', headers:writeHeaders(), payload:{ revision:other.revision, action:'remove', reason:'', confirm:true } });
  expect(failed.statusCode).toBe(500); expect(capture(db, groupB)).toEqual(before);
});
