import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, requirePlatformRole,
  configureGroupBotBinding, changeGroupMemberships, type DB,
} from '@qgroup/database';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';
import { DomainError } from '@qgroup/domain';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerGroupActivityDrafts } from './group-activity-drafts';
import { registerHttpResponseValidation } from './http-responses';
import { fixture } from '../testsupport/fixture';
import { createGroupActivity, saveGroupActivity, publishGroupActivityDraft } from './group-activity-commands';
import { executeActivityCreation, prepareActivityCreation } from './activity-create-command';
import { executeActivityEdit, prepareActivityEdit } from './activity-edit-command';
import { publishActivityDraft } from './activity-publish';
import { eventRow, storedArrangement } from './activity-arrangements';
import { ActivityArrangementInput, CreateActivityDraft } from '@qgroup/contracts';
import { recordCreateIntent } from './create-intents';
import { priorGroupActivityIntent, readGroupActivityResult, viewGroupActivityIntent } from './group-activity-results';

const groupA = 'g_' + 'a'.repeat(32), origin = 'https://drafts.invalid', moment = new Date('2026-12-06T08:00:00Z');
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const work of cleanup.splice(0).reverse()) await work(); });
const values = ActivityArrangementInput.parse({ title: '活動', category: '其他', location: '地點', startsAt: '2099-12-12T06:00:00Z',
  deadline: '2099-12-11T06:00:00Z', capacity: 12, botEnabled: true });
const captureGroup = (db: DB, groupId: string) => groupOwnedTables.map(table => [table, db.prepare('SELECT * FROM "' + table + '" WHERE group_id=?').all(groupId)]);
async function setup() {
  const db = openDatabase(':memory:'); fixture(db);
  db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice', moment.toISOString());
  migrateGroupIsolation(db, { sourceId: 'unit', groupId: groupA, name: 'A', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, moment);
  const b = provisionGroup(db, { name: 'B', adminUserIds: ['alice'] }, 'offline:unit', moment);
  db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,?)").run(moment.toISOString());
  const operator = requirePlatformRole(db, 'alice', 'group_operations');
  for (const [groupId, qq] of [[groupA, 'qq-a'], [b.id, 'qq-b']]) configureGroupBotBinding(db, operator, groupId!,
    { provider: 'qq', appId: 'app', platformGroupId: qq!, qqGroupNumber: null, status: 'active', revision: 0 }, moment);
  const app = Fastify(), security = createSecurity(db, origin, () => moment, 'unit-test-secret');
  await app.register(cookie); registerHttpResponseValidation(app);
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.status).send({ code: error.code, message: error.message });
    if (error instanceof z.ZodError) return reply.code(400).send({ code: 'INVALID_INPUT' });
    return reply.code(500).send({ code: 'INTERNAL_ERROR' });
  });
  registerGroupActivityDrafts(app, db, security, () => moment, { enabled: true, keyboard: true }); await app.ready();
  cleanup.push(async () => { await app.close(); db.close(); });
  const headers = (id = 'alice') => ({ cookie: 'kanban_session=fixture-' + id, 'x-account-scope': accountScope(id) });
  const writeHeaders = (groupId = groupA, id = 'alice') => {
    const user = { kind: 'member' as const, id, nickname: id, tokenHash: hash('fixture-' + id), scope: accountScope(id) };
    return { ...headers(id), origin, 'x-csrf-token': security.csrf(user), 'x-group-scope': groupAuthorityScope(user.scope, requireGroupMember(db, groupId, id)), 'idempotency-key': randomUUID() };
  };
  return { db, app, groupB: b.id, headers, writeHeaders };
}

it('creates and publishes in B without changing any A group table; canonical links and callbacks stay in B', async () => {
  const { db, app, groupB, writeHeaders, headers } = await setup(), before = captureGroup(db, groupA);
  const request = { method: 'POST' as const, url: '/api/v2/groups/' + groupB + '/activities/drafts', headers: writeHeaders(groupB),
    payload: { values, publish: true, confirm: true, acceptConditions: true, clientIntent: randomUUID() } };
  const created = await app.inject(request); expect(created.statusCode, created.body).toBe(200);
  const result = created.json(); expect(result.revision).toBe(2);
  expect((await app.inject(request)).json()).toEqual(result);
  expect((await app.inject({ ...request, headers: writeHeaders(groupB) })).json()).toEqual(result);
  expect(db.prepare('SELECT count(*) AS n FROM events WHERE group_id=?').get(groupB)).toEqual({ n: 1 });
  const outbox = db.prepare('SELECT * FROM bot_outbox WHERE group_id=?').all(groupB) as { target: string; payload_json: string }[];
  expect(outbox).toHaveLength(3); expect(outbox.every(row => row.target === 'qq-b')).toBe(true);
  expect(outbox.map(row => row.payload_json).join('\n')).toContain('/g/' + groupB + '/activities/' + result.id);
  expect(outbox.map(row => row.payload_json).join('\n')).not.toContain('?event=');
  expect(outbox.map(row => row.payload_json).join('\n')).toContain('/名额 ' + result.id);
  expect(captureGroup(db, groupA)).toEqual(before);
  expect(db.pragma('foreign_key_check')).toEqual([]);
  expect((await app.inject({ url: '/api/v2/groups/' + groupA + '/activities/operation-results/' + request.headers['idempotency-key'], headers: headers() })).json()).toEqual({ state: 'not_found' });
  expect((await app.inject({ url: '/api/v2/groups/' + groupB + '/activities/operation-results/' + request.headers['idempotency-key'], headers: headers() })).json()).toEqual({ state: 'completed', result });
});

it('preserves edits, publishes once, restores results and blocks stale authority or cross-group resource writes', async () => {
  const { db, app, groupB, writeHeaders, headers } = await setup();
  const create = await app.inject({ method: 'POST', url: '/api/v2/groups/' + groupB + '/activities/drafts', headers: writeHeaders(groupB), payload: { values } });
  expect(create.statusCode, create.body).toBe(200); const draft = create.json();
  const save = { method: 'PUT' as const, url: '/api/v2/groups/' + groupB + '/activities/' + draft.id + '/draft', headers: writeHeaders(groupB),
    payload: { revision: draft.revision, values: { ...values, capacity: 1, location: '新地點' }, reason: '' } };
  expect((await app.inject({ ...save, url: save.url.replace(groupB, groupA), headers: writeHeaders() })).statusCode).toBe(404);
  const saved = await app.inject(save); expect(saved.statusCode, saved.body).toBe(200); expect((await app.inject(save)).json()).toEqual(saved.json());
  const publish = { method: 'POST' as const, url: save.url + '/publish', headers: writeHeaders(groupB),
    payload: { revision: saved.json().revision, confirm: true, acceptConditions: true } };
  const published = await app.inject(publish); expect(published.statusCode, published.body).toBe(200);
  expect((await app.inject(publish)).json()).toEqual(published.json());
  expect(db.prepare('SELECT count(*) AS n FROM attendees WHERE group_id=?').get(groupB)).toEqual({ n: 1 });
  expect(db.prepare('SELECT count(*) AS n FROM event_conditions WHERE group_id=?').get(groupB)).toEqual({ n: 1 });
  expect((await app.inject({ ...publish, headers: writeHeaders(groupB) })).statusCode).toBe(409);
  const stale = writeHeaders(groupB);
  changeGroupMemberships(db, requireGroupAdmin(db, groupB, 'alice'), { members: [{ userId: 'alice', role: 'member', status: 'active', revision: 1 }] }, moment);
  expect((await app.inject({ ...publish, headers: stale })).json().code).toBe('GROUP_AUTHORITY_CHANGED');
  const current = writeHeaders(groupB);
  db.prepare("UPDATE events SET owner_id='bob' WHERE group_id=? AND id=?").run(groupB, draft.id);
  expect((await app.inject({ ...publish, headers: current })).statusCode).toBe(403);
  expect((await app.inject({ url: '/api/v2/groups/' + groupB + '/activities/operation-results/' + publish.headers['idempotency-key'], headers: headers() })).statusCode).toBe(403);
});

it('rolls back receipt/link failures and preserves business writes when only bot enqueue fails', async () => {
  const { db, app, groupB, writeHeaders } = await setup(), create = (clientIntent = randomUUID()) => ({ method: 'POST' as const,
    url: '/api/v2/groups/' + groupB + '/activities/drafts', headers: writeHeaders(groupB), payload: { values, publish: true, confirm: true, acceptConditions: true, clientIntent } });
  db.exec("CREATE TRIGGER fail_result BEFORE INSERT ON group_activity_operations BEGIN SELECT RAISE(ABORT,'unit result failure'); END");
  expect((await app.inject(create())).statusCode).toBe(500);
  for (const table of ['events', 'attendees', 'event_conditions', 'event_audit', 'bot_outbox', 'group_request_results'])
    expect(db.prepare('SELECT count(*) AS n FROM ' + table + ' WHERE group_id=?').get(groupB)).toEqual({ n: 0 });
  db.exec("DROP TRIGGER fail_result; CREATE TRIGGER fail_bot BEFORE INSERT ON group_delivery_contracts BEGIN SELECT RAISE(ABORT,'unit bot failure'); END");
  const response = await app.inject(create()); expect(response.statusCode, response.body).toBe(200);
  expect(db.prepare('SELECT count(*) AS n FROM events WHERE group_id=?').get(groupB)).toEqual({ n: 1 });
  expect(db.prepare('SELECT count(*) AS n FROM bot_outbox WHERE group_id=?').get(groupB)).toEqual({ n: 0 });
});

it('retains removal recovery and prevents the same intent from recreating a removed or changed draft', async () => {
  const { app, groupB, writeHeaders } = await setup();
  const intent = randomUUID(), request = { method: 'POST' as const, url: '/api/v2/groups/' + groupB + '/activities/drafts',
    headers: writeHeaders(groupB), payload: { values, clientIntent: intent } };
  const response = await app.inject(request); expect(response.statusCode, response.body).toBe(200); const created = response.json();
  const remove = { method: 'POST' as const, url: '/api/v2/groups/' + groupB + '/activities/' + created.id + '/draft/remove',
    headers: writeHeaders(groupB), payload: { revision: created.revision, confirm: true } };
  const removed = await app.inject(remove); expect(removed.statusCode, removed.body).toBe(200); expect((await app.inject(remove)).json()).toEqual(removed.json());
  expect((await app.inject({ ...request, headers: writeHeaders(groupB) })).json()).toEqual(created);
  expect((await app.inject({ ...request, headers: writeHeaders(groupB), payload: { ...request.payload, values: { ...values, title: '改過的原稿' } } })).json().code).toBe('CREATE_INTENT_RESOLVED');
});

it('matches the original create/edit/publish data and audit projections after normalizing newly allocated IDs', async () => {
  const { db, groupB } = await setup(), legacy = openDatabase(':memory:'); fixture(legacy);
  cleanup.push(async () => { legacy.close(); });
  const user = { id: 'alice', nickname: '小青' }, context = requireGroupMember(db, groupB, user.id), defaults = { enabled: false };
  const oldId = legacy.transaction(() => executeActivityCreation(legacy, prepareActivityCreation(values, moment, 'draft'), user, moment, defaults, () => {})).immediate();
  const newDraft = createGroupActivity(db, context, { values }, moment, defaults);
  const next = { revision: newDraft.revision, values: { ...values, title: '修改活動', location: '新地點', joinOwner: false }, reason: '' };
  const oldEdit = legacy.transaction(() => executeActivityEdit(legacy, prepareActivityEdit(legacy, eventRow(legacy, oldId)!, user, next.values, '', moment), user, moment, defaults, () => {}, true)).immediate();
  const newEdit = saveGroupActivity(db, context, newDraft.id, next, moment, true, defaults);
  expect(newEdit.revision).toBe(oldEdit.revision);
  const oldPublished = legacy.transaction(() => publishActivityDraft(legacy, eventRow(legacy, oldId)!, user, () => moment,
    storedArrangement(eventRow(legacy, oldId)!) as z.infer<typeof ActivityArrangementInput>, defaults, () => {})).immediate();
  const newPublished = publishGroupActivityDraft(db, context, newDraft.id, newEdit.revision, moment, defaults);
  expect(newPublished.revision).toBe(oldPublished.revision);
  function projection(source: DB, id: string, groupId?: string) {
    const tables = ['events', 'event_conditions', 'event_access', 'roster_parties', 'attendees', 'attendee_consents', 'event_audit'];
    const rows = tables.map(table => [table, source.prepare('SELECT * FROM ' + table + ' WHERE ' + (table === 'events' ? 'id' : 'event_id') + '=?').all(id)] as const);
    const aliases = new Map([[id, 'EVENT']]);
    for (const table of ['roster_parties', 'attendees']) (rows.find(([name]) => name === table)![1] as { id: string }[]).forEach((row, i) => aliases.set(row.id, table + i));
    return rows.map(([table, values]) => [table, values.map(raw => {
      const row = { ...raw as Record<string, unknown> }; delete row.group_id; delete row.invite_token;
      if (table === 'attendees') delete row.seq;
      if (table === 'roster_parties') delete row.seq;
      if (table === 'attendee_consents' || table === 'event_audit') delete row.id;
      let json = JSON.stringify(row); for (const [key, value] of aliases) json = json.replaceAll(key, value);
      if (groupId) json = json.replaceAll(groupId, 'GROUP'); return JSON.parse(json);
    })]);
  }
  expect(projection(db, newDraft.id, groupB)).toEqual(projection(legacy, oldId));
});

it('migrates provable original draft receipts and intent aliases without changing opaque/source receipts', () => {
  const db = openDatabase(':memory:'); fixture(db); cleanup.push(async () => { db.close(); });
  const intent = randomUUID(), input = CreateActivityDraft.parse({ values, clientIntent: intent }), user = { id:'alice', nickname:'小青' };
  const id = db.transaction(() => executeActivityCreation(db, prepareActivityCreation(values, moment, 'draft'), user, moment, {}, () => {})).immediate();
  const result = { id, revision:eventRow(db, id)!.revision, removed:false }, key = randomUUID();
  recordCreateIntent(db, user.id, 'activity', intent, input, result, moment.toISOString());
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run(user.id, key, 'activity-draft:' + hash(JSON.stringify(input)), JSON.stringify(result), moment.toISOString());
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run(user.id, 'opaque', hash('unrecognized'), JSON.stringify(result), moment.toISOString());
  const original = db.prepare('SELECT * FROM request_results ORDER BY request_key').all();
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const context = requireGroupMember(db, groupA, user.id);
  expect(readGroupActivityResult(db, context, key)).toEqual(result);
  expect(priorGroupActivityIntent(db, context, intent, input)).toEqual(result);
  expect(viewGroupActivityIntent(db, context, intent)).toEqual({ state:'existing', kind:'activity', id, revision:result.revision, route:'draft', canEdit:true });
  expect(readGroupActivityResult(db, context, 'opaque')).toBeUndefined();
  expect(db.prepare('SELECT * FROM request_results ORDER BY request_key').all()).toEqual(original);
  expect(db.prepare("SELECT scope_kind FROM group_request_result_scopes WHERE request_key='opaque'").get()).toEqual({ scope_kind:'unresolved' });
  expect(db.pragma('foreign_key_check')).toEqual([]);
});
