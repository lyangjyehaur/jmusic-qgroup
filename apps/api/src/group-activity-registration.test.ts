import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, changeGroupMemberships, updateGroupNickname, type DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { ActivityArrangementInput, PreviewRegistration, ChangeRegistration } from '@qgroup/contracts';
import { fixture } from '../testsupport/fixture';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupActivityRegistration } from './group-activity-registration-routes';
import { registerGroupActivityDrafts } from './group-activity-drafts';
import { createGroupActivity } from './group-activity-commands';
import { groupRegistrationContext, previewGroupRegistration, submitGroupRegistration, changeGroupRegistration } from './group-activity-registration';
import { registrationContext, prepareRegistrationSignup, executeRegistrationSignup, prepareRegistrationChange, executeRegistrationChange } from './activity-registration';
import { eventRow } from './activity-arrangements';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA = 'g_' + 'a'.repeat(32), moment = new Date('2026-12-06T08:00:00Z'), origin = 'https://registration.invalid';
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const work of cleanup.splice(0).reverse()) await work(); });
const captureGroup = (db: DB, groupId: string) => groupOwnedTables.map(table => [table, db.prepare('SELECT * FROM "' + table + '" WHERE group_id=?').all(groupId)]);
const guest = (name: string) => ({ isSelf:false, name, note:'', payerKind:'manager' as const });
async function setup(bot = false) {
  const db = openDatabase(':memory:'); fixture(db); db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice', moment.toISOString());
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const b = provisionGroup(db, { name:'B', adminUserIds:['alice'] }, 'offline:unit', moment);
  changeGroupMemberships(db, requireGroupAdmin(db, b.id, 'alice'), { members:[{ userId:'bob', role:'member', status:'active', revision:0 }] }, moment);
  const values = ActivityArrangementInput.parse({ title:'報名測試', category:'其他', location:'地點', startsAt:'2099-12-12T06:00:00Z', deadline:'2099-12-11T06:00:00Z', capacity:2 });
  const activity = createGroupActivity(db, requireGroupMember(db, b.id, 'alice'), { values, publish:true, confirm:true, acceptConditions:true }, moment);
  const app = Fastify(), security = createSecurity(db, origin, () => moment, 'unit-secret'); await app.register(cookie); registerHttpResponseValidation(app);
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.status).send({ code:error.code, message:error.message });
    if (error instanceof z.ZodError) return reply.code(400).send({ code:'INVALID_INPUT' });
    return reply.code(500).send({ code:'INTERNAL_ERROR' });
  });
  registerGroupActivityDrafts(app, db, security, () => moment); registerGroupActivityRegistration(app, db, security, () => moment, {enabled:bot,baseURL:origin}); await app.ready();
  cleanup.push(async () => { await app.close(); db.close(); });
  const headers = (userId = 'bob') => ({ cookie:'kanban_session=fixture-' + userId, 'x-account-scope':accountScope(userId) });
  const writeHeaders = (groupId = b.id, userId = 'bob') => {
    const user = { kind:'member' as const, id:userId, nickname:userId, tokenHash:hash('fixture-' + userId), scope:accountScope(userId) };
    return { ...headers(userId), origin, 'x-csrf-token':security.csrf(user), 'x-group-scope':groupAuthorityScope(user.scope, requireGroupMember(db, groupId, userId)), 'idempotency-key':randomUUID() };
  };
  const base = '/api/v2/groups/' + b.id + '/activities/' + activity.id;
  const signup = async (people = [guest('同行甲'), guest('同行乙')], queueMode:'together'|'individual' = 'together', userId = 'bob', intent:'registered'|'tentative' = 'registered') => {
    const state = (await app.inject({ url:base + '/registration', headers:headers(userId) })).json();
    const previewInput = { revision:state.revision, people, queueMode, intent };
    const preview = await app.inject({ method:'POST', url:base + '/registration/preview', headers:writeHeaders(b.id, userId), payload:previewInput });
    expect(preview.statusCode, preview.body).toBe(200);
    const request = { method:'POST' as const, url:base + '/registration', headers:writeHeaders(b.id, userId),
      payload:{ ...previewInput, previewToken:preview.json().token, conditionsVersion:state.conditionsVersion, acceptConditions:true, acceptPartial:true, confirm:true } };
    const response = await app.inject(request); expect(response.statusCode, response.body).toBe(200); return { request, response };
  };
  return { db, app, groupB:b.id, id:activity.id, base, headers, writeHeaders, signup };
}

it.each(['ABORT','ROLLBACK'] as const)('keeps optional %s failures atomic and makes B registration retries safe', async kind => {
  const {db,app,groupB,id,base,headers,writeHeaders} = await setup(true);
  db.prepare('UPDATE events SET bot_enabled=1 WHERE group_id=? AND id=?').run(groupB,id);
  db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({enabled:true}),groupB);
  db.prepare('INSERT INTO group_bot_bindings VALUES(?,?,?,?,?,?,?,?)').run(groupB,'qq','offline-app','offline-target','123456','active',1,moment.toISOString());
  const original = captureGroup(db,groupA);
  const state = (await app.inject({url:base+'/registration',headers:headers()})).json();
  const input = {revision:state.revision,people:[guest('同行')],queueMode:'individual',intent:'registered'};
  const preview = await app.inject({method:'POST',url:base+'/registration/preview',headers:writeHeaders(),payload:input});
  expect(preview.statusCode,preview.body).toBe(200);
  const request = {method:'POST' as const,url:base+'/registration',headers:writeHeaders(),payload:{...input,previewToken:preview.json().token,
    conditionsVersion:state.conditionsVersion,acceptConditions:true,acceptPartial:true,confirm:true}};
  const key = request.headers['idempotency-key'],receipt = '/api/v2/groups/'+groupB+'/activities/operation-results/'+key;
  db.exec("CREATE TRIGGER abort_optional BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE("+kind+",'synthetic transaction loss'); END");
  const before = db.serialize(),response = await app.inject(request);
  expect(response.statusCode,response.body).toBe(kind==='ROLLBACK'?500:200);
  if(kind==='ROLLBACK') {
    expect(db.serialize()).toEqual(before);
    expect((await app.inject({url:receipt,headers:headers()})).json()).toEqual({state:'not_found'});
  }
  expect(captureGroup(db,groupA)).toEqual(original);
  db.exec('DROP TRIGGER abort_optional');
  const retry = await app.inject(request);expect(retry.statusCode,retry.body).toBe(200);
  const committed = db.serialize();expect((await app.inject(request)).json()).toEqual(retry.json());expect(db.serialize()).toEqual(committed);
  expect((await app.inject({url:receipt,headers:headers()})).json()).toEqual({state:'completed',result:retry.json()});
  expect(captureGroup(db,groupA)).toEqual(original);expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('keeps together-party queue blocking and promotions in B; all A group tables stay unchanged', async () => {
  const { db, app, groupB, base, headers, writeHeaders, signup } = await setup(), before = captureGroup(db, groupA);
  const first = await signup(); expect((await app.inject(first.request)).json()).toEqual(first.response.json());
  await signup([guest('後來者')], 'individual', 'alice');
  const state = (await app.inject({ url:base + '/registration', headers:headers('alice') })).json();
  expect(state.people.map((person: { status:string }) => person.status)).toEqual(['confirmed','waiting','waiting','waiting']);
  const owner = state.people.find((person: { isMe:boolean }) => person.isMe);
  const withdraw = { method:'POST' as const, url:base + '/attendees/' + owner.id + '/registration', headers:writeHeaders(groupB, 'alice'),
    payload:{ revision:state.revision, action:'withdraw', payerKind:'self', reason:'', confirm:true } };
  const response = await app.inject(withdraw); expect(response.statusCode, response.body).toBe(200);
  expect((await app.inject(withdraw)).json()).toEqual(response.json());
  const current = (await app.inject({ url:base + '/registration', headers:headers('alice') })).json();
  expect(current.people.map((person: { status:string }) => person.status)).toEqual(['confirmed','confirmed','waiting']);
  expect(db.prepare("SELECT count(*) AS n FROM notifications WHERE group_id=? AND kind='promoted'").get(groupB)).toEqual({ n:2 });
  expect(captureGroup(db, groupA)).toEqual(before); expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rejects cross-group and foreign person IDs, stale previews and lost decision rights before replay', async () => {
  const { db, app, groupB, id, base, headers, writeHeaders, signup } = await setup();
  const initial = (await app.inject({ url:base + '/registration', headers:headers() })).json();
  const previewInput = { revision:initial.revision, people:[guest('同行')], queueMode:'individual', intent:'registered' };
  const preview = await app.inject({ method:'POST', url:base + '/registration/preview', headers:writeHeaders(), payload:previewInput });
  expect(preview.statusCode, preview.body).toBe(200);
  const request = { method:'POST' as const, url:base + '/registration', headers:writeHeaders(), payload:{ ...previewInput, previewToken:preview.json().token,
    conditionsVersion:initial.conditionsVersion, acceptConditions:true, acceptPartial:true, confirm:true } };
  expect((await app.inject({ ...request, url:request.url.replace(groupB, groupA), headers:writeHeaders(groupA) })).statusCode).toBe(404);
  const selfInput = { ...previewInput, people:[{ isSelf:true, name:'', note:'', payerKind:'self' }] };
  const selfPreview = await app.inject({ method:'POST', url:base + '/registration/preview', headers:writeHeaders(), payload:selfInput });
  expect(selfPreview.statusCode, selfPreview.body).toBe(200);
  updateGroupNickname(db, requireGroupMember(db, groupB, 'bob'), { nickname:'B 群稱呼', revision:1 }, moment);
  expect((await app.inject({ ...request, headers:writeHeaders(), payload:{ ...request.payload, ...selfInput, previewToken:selfPreview.json().token } })).json().code).toBe('PREVIEW_CHANGED');
  const another = createGroupActivity(db, requireGroupMember(db, groupA, 'alice'), { values:ActivityArrangementInput.parse({ title:'A 活動', category:'其他', location:'A 地點',
    startsAt:'2099-12-12T06:00:00Z', deadline:'2099-12-11T06:00:00Z', capacity:12 }), publish:true, confirm:true, acceptConditions:true }, moment);
  const foreign = (db.prepare('SELECT id FROM attendees WHERE group_id=? AND event_id=?').get(groupA, another.id) as { id:string }).id;
  expect((await app.inject({ method:'POST', url:base + '/attendees/' + foreign + '/registration', headers:writeHeaders(groupB, 'alice'),
    payload:{ revision:initial.revision, action:'withdraw', payerKind:'self', reason:'', confirm:true } })).statusCode).toBe(404);
  await signup([guest('先報者')], 'individual', 'alice');
  expect((await app.inject(request)).json().code).toBe('ACTIVITY_CHANGED');
  const state = (await app.inject({ url:base + '/registration', headers:headers('alice') })).json(), owner = state.people.find((p: { isMe:boolean }) => p.isMe);
  expect((await app.inject({ method:'POST', url:base + '/attendees/' + owner.id + '/registration', headers:writeHeaders(),
    payload:{ revision:state.revision, action:'withdraw', payerKind:'self', reason:'', confirm:true } })).statusCode).toBe(403);
  db.prepare('INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,?,?,?,?,?)').run(groupB, randomUUID(), id, 'bob', '["roster"]', moment.toISOString());
  db.prepare('UPDATE attendees SET withdrawal_requested=1 WHERE group_id=? AND event_id=? AND id=?').run(groupB, id, owner.id);
  const decision = { method:'POST' as const, url:base + '/attendees/' + owner.id + '/registration', headers:writeHeaders(),
    payload:{ revision:state.revision, action:'approve', payerKind:'self', reason:'核對後同意', confirm:true } };
  const decided = await app.inject(decision); expect(decided.statusCode, decided.body).toBe(200);
  db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').run(groupB, id, 'bob');
  expect((await app.inject(decision)).statusCode).toBe(403);
});

it('recovers a registration receipt only while its current person-management authority remains', async () => {
  const { db, app, groupB, id, base, headers, writeHeaders, signup } = await setup();
  await signup([guest('同行')], 'individual');
  const state = (await app.inject({ url:base + '/registration', headers:headers() })).json(), person = state.people[0];
  const request = { method:'POST' as const, url:base + '/attendees/' + person.id + '/registration', headers:writeHeaders(),
    payload:{ revision:state.revision, action:'edit', name:'新稱呼', note:'備註', payerKind:'manager', reason:'', confirm:true } };
  const response = await app.inject(request); expect(response.statusCode, response.body).toBe(200);
  const receipt = '/api/v2/groups/' + groupB + '/activities/operation-results/' + request.headers['idempotency-key'];
  expect((await app.inject({ url:receipt, headers:headers() })).json()).toEqual({ state:'completed', result:response.json() });
  db.prepare('UPDATE attendees SET manager_id=? WHERE group_id=? AND event_id=? AND id=?').run('alice', groupB, id, person.id);
  expect((await app.inject(request)).statusCode).toBe(403); expect((await app.inject({ url:receipt, headers:headers() })).statusCode).toBe(403);
});

it('matches original registration/confirmation/withdraw data and context using the same shared plan rules', async () => {
  const legacy = openDatabase(':memory:'); fixture(legacy); cleanup.push(async () => { legacy.close(); });
  const db = openDatabase(':memory:'); fixture(db); cleanup.push(async () => { db.close(); });
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const context = requireGroupMember(db, groupA, 'bob'), user = { id:'bob', nickname:'小白' }, id = 'listen';
  const oldInput = { ...PreviewRegistration.parse({ revision:eventRow(legacy, id)!.revision, people:[guest('同行甲'),guest('同行乙')], queueMode:'together', intent:'tentative' }), acceptPartial:true };
  const oldPlan = prepareRegistrationSignup(legacy, eventRow(legacy, id)!, user, oldInput, moment, false, false);
  legacy.transaction(() => executeRegistrationSignup(legacy, oldPlan, user, moment))();
  const preview = previewGroupRegistration(db, context, id, oldInput, moment);
  submitGroupRegistration(db, context, id, { ...oldInput, previewToken:preview.token, conditionsVersion:preview.conditionsVersion, acceptConditions:true, confirm:true }, moment);
  const normalize = (state: ReturnType<typeof registrationContext>) => state.people.map(({ id: _id, ...person }) => person);
  expect(normalize(groupRegistrationContext(db, context, id, moment) as ReturnType<typeof registrationContext>)).toEqual(normalize(registrationContext(legacy, id, user, moment)));
  for (const action of ['confirm','withdraw'] as const) {
    const before = registrationContext(legacy, id, user, moment), current = groupRegistrationContext(db, context, id, moment);
    const input = ChangeRegistration.parse({ revision:before.revision, action, payerKind:'manager', reason:'', confirm:true });
    legacy.transaction(() => executeRegistrationChange(legacy, prepareRegistrationChange(legacy, eventRow(legacy, id)!, user, before.people[0]!.id, input, moment), user, moment))();
    changeGroupRegistration(db, context, id, current.people[0]!.id, { ...input, revision:current.revision }, moment);
    expect(normalize(groupRegistrationContext(db, context, id, moment) as ReturnType<typeof registrationContext>)).toEqual(normalize(registrationContext(legacy, id, user, moment)));
  }
});

it('splits a together waiting party using its original queue position', async () => {
  const { app, groupB, base, headers, writeHeaders, signup } = await setup();
  await signup();
  const state = (await app.inject({ url:base + '/registration', headers:headers() })).json();
  const result = await app.inject({ method:'POST', url:base + '/attendees/' + state.people[0].id + '/registration', headers:writeHeaders(groupB),
    payload:{ revision:state.revision, action:'split', payerKind:'manager', reason:'', confirm:true } });
  expect(result.statusCode, result.body).toBe(200);
  const current = (await app.inject({ url:base + '/registration', headers:headers() })).json();
  expect(current.people.map((person: { status:string; queueMode:string }) => [person.status,person.queueMode])).toEqual([['confirmed','individual'],['waiting','individual']]);
});
