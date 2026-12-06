import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin,
  requireActivityGrantGroup, changeGroupMemberships, updateGroupPolicy, withGroupTransaction,
} from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerGroupBusiness } from './group-business';
import { registerHttpResponseValidation } from './http-responses';
import { fixture } from '../testsupport/fixture';
import { getGroupActivity, listGroupActivities } from './group-activities-repository';

const groupA = 'g_' + 'a'.repeat(32), origin = 'https://business.invalid', now = () => new Date('2026-12-06T08:00:00Z');
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const work of cleanup.splice(0).reverse()) await work(); });
async function setup() {
  const db = openDatabase(':memory:'); fixture(db);
  db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice', now().toISOString());
  migrateGroupIsolation(db, { sourceId: 'test-source', groupId: groupA, name: '群 A', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, now());
  const b = provisionGroup(db, { name: '群 B', adminUserIds: ['alice'] }, 'offline:unit', now());
  db.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
    VALUES(?,'event-b','alice','B 活動','其他','B 地點','2099-12-12T06:00:00+00:00','2099-12-11T06:00:00+00:00',12,'B 内容',?)`).run(b.id, now().toISOString());
  db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b.id, 'b-entry', 'J-POP', 'main');
  const app = Fastify(), security = createSecurity(db, origin, now, 'unit-test-secret');
  await app.register(cookie); registerHttpResponseValidation(app);
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.status).send({ code: error.code, message: error.message });
    if (error instanceof z.ZodError) return reply.code(400).send({ code: 'INVALID_INPUT' });
    return reply.code(500).send({ code: 'INTERNAL_ERROR' });
  });
  registerGroupBusiness(app, db, security, now); await app.ready();
  cleanup.push(async () => { await app.close(); db.close(); });
  const headers = (id = 'alice') => ({ cookie: 'kanban_session=fixture-' + id, 'x-account-scope': accountScope(id) });
  const writeHeaders = (groupId = groupA, id = 'alice') => {
    const context = requireGroupMember(db, groupId, id);
    const user = { kind: 'member' as const, id, nickname: id, tokenHash: hash('fixture-' + id), scope: accountScope(id) };
    return { ...headers(id), origin, 'x-csrf-token': security.csrf(user), 'x-group-scope': groupAuthorityScope(user.scope, context), 'idempotency-key': randomUUID() };
  };
  return { app, db, groupB: b.id, headers, writeHeaders };
}

describe('group activity queries and legacy locator', () => {
  it('restricts lists, search, counts and detail to the requested authorized group', async () => {
    const { app, groupB, headers } = await setup();
    const listA = (await app.inject({ url: '/api/v2/groups/' + groupA + '/activities', headers: headers() })).json();
    expect(listA.events.map((e: { id: string }) => e.id)).toEqual(['karaoke', 'listen']);
    expect(listA.summary.upcoming).toBe(2);
    const listB = (await app.inject({ url: '/api/v2/groups/' + groupB + '/activities', headers: headers() })).json();
    expect(listB.events.map((e: { id: string }) => e.id)).toEqual(['event-b']);
    expect((await app.inject({ url: '/api/v2/groups/' + groupB + '/activities?q=冬日', headers: headers() })).json().total).toBe(0);
    expect((await app.inject({ url: '/api/v2/groups/' + groupB + '/activities/listen', headers: headers() })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v2/groups/' + groupB + '/activities', headers: headers('bob') })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v2/groups/' + groupB + '/me/activities', headers: headers() })).json().total).toBe(1);
    const unauthorized = await app.inject({ url: '/api/v2/navigation/resource?kind=activity&id=event-b', headers: headers('bob') });
    const missing = await app.inject({ url: '/api/v2/navigation/resource?kind=activity&id=missing', headers: headers('bob') });
    expect(unauthorized.json()).toEqual(missing.json());
    expect((await app.inject({ url: '/api/v2/navigation/resource?kind=activity&id=event-b', headers: headers() })).json())
      .toEqual({ groupId: groupB, path: '/g/' + groupB + '/activities/event-b' });
  });

  it('requires explicit public audience and keeps retained grants limited to one resource', async () => {
    const { app, db, groupB, headers } = await setup();
    expect((await app.inject('/api/v2/groups/' + groupB + '/activities/event-b')).statusCode).toBe(404);
    updateGroupPolicy(db, requireGroupAdmin(db, groupB, 'alice'), { revision: 1,
      policy: { publicActivities: true, admission: 'listed', musicAccessRequired: false, nameRegistrationAllowed: false } }, now());
    expect((await app.inject('/api/v2/groups/' + groupB + '/activities/event-b')).statusCode).toBe(200);
    expect((await app.inject('/api/v2/groups/' + groupB + '/music/entries')).statusCode).toBe(401);
    updateGroupPolicy(db, requireGroupAdmin(db, groupA, 'alice'), { revision: 1,
      policy: { publicActivities: false, admission: 'listed', musicAccessRequired: false, nameRegistrationAllowed: false } }, now());
    db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupA, 'invite', 'bob', now().toISOString());
    changeGroupMemberships(db, requireGroupAdmin(db, groupA, 'alice'), { members: [{ userId: 'bob', role: 'member', status: 'suspended', revision: 1 }] }, now());
    expect((await app.inject({ url: '/api/v2/groups/' + groupA + '/activities/invite', headers: headers('bob') })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v2/groups/' + groupA + '/activities/listen', headers: headers('bob') })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v2/groups/' + groupA + '/activities', headers: headers('bob') })).statusCode).toBe(404);
    const grant = requireActivityGrantGroup(db, groupA, 'invite', 'bob');
    expect(() => getGroupActivity(db, grant, 'listen', now())).toThrow();
    expect(() => listGroupActivities(db, grant, 1, 'upcoming', now())).toThrow();
    db.prepare('DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').run(groupA, 'invite', 'bob');
    expect(() => withGroupTransaction(db, grant, () => {})).toThrow();
  });
});

describe('scoped profile saves', () => {
  it('applies the operation music gate using only the named group profile', async () => {
    const { app, db, groupB, headers, writeHeaders } = await setup();
    for (const groupId of [groupA, groupB]) updateGroupPolicy(db, requireGroupAdmin(db, groupId, 'alice'), {
      revision: 1, policy: { admission: 'listed', publicActivities: true, musicAccessRequired: true, nameRegistrationAllowed: false },
    }, now());
    const list = (groupId: string) => app.inject({ url: '/api/v2/groups/' + groupId + '/activities', headers: headers() });
    expect((await list(groupA)).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/api/v2/groups/' + groupA + '/me/music', headers: writeHeaders(),
      payload: { profileId: null, musicEpoch: 0, revision: 0, selections: [{ entryId: 'main-0', level: 3 }] } })).statusCode).toBe(200);
    expect((await list(groupA)).statusCode).toBe(200);
    expect((await list(groupB)).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/v2/navigation/resource?kind=activity&id=event-b', headers: headers() })).json())
      .toEqual((await app.inject({ url: '/api/v2/navigation/resource?kind=activity&id=missing', headers: headers() })).json());
    expect((await app.inject('/api/v2/groups/' + groupA + '/activities')).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/v2/groups/' + groupB + '/music/entries', headers: headers() })).statusCode).toBe(200);
  });
  it('keeps same-account profiles, revisions, entries, audit and receipts independent', async () => {
    const { app, db, groupB, headers, writeHeaders } = await setup();
    const payload = { profileId: null, musicEpoch: 0, revision: 0, selections: [{ entryId: 'main-0', level: 3 }] };
    const requestA = { method: 'PUT' as const, url: '/api/v2/groups/' + groupA + '/me/music', headers: writeHeaders(), payload };
    const savedA = await app.inject(requestA); expect(savedA.statusCode).toBe(200);
    expect((await app.inject(requestA)).json()).toEqual(savedA.json());
    const requestB = { method: 'PUT' as const, url: '/api/v2/groups/' + groupB + '/me/music',
      headers: { ...writeHeaders(groupB), 'idempotency-key': requestA.headers['idempotency-key'] }, payload: { ...payload, selections: [{ entryId: 'b-entry', level: 4 }] } };
    const savedB = await app.inject(requestB); expect(savedB.statusCode).toBe(200);
    expect(savedA.json().id).not.toBe(savedB.json().id);
    expect((await app.inject({ url: '/api/v2/groups/' + groupA + '/me/music', headers: headers() })).json()).toEqual(savedA.json());
    expect(db.prepare('SELECT count(*) AS n FROM music_profile_audit').get()).toEqual({ n: 2 });
    expect(db.prepare('SELECT count(*) AS n FROM music_profile_receipts').get()).toEqual({ n: 2 });
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect((await app.inject({ ...requestB, headers: writeHeaders(groupB), payload: { ...payload, profileId: savedA.json().id, revision: 1 } })).statusCode).toBe(409);
  });

  it('rejects cross-group entries, erased epochs, and rolls back a failure after the result is stored', async () => {
    const { app, db, groupB, writeHeaders } = await setup();
    const payload = { profileId: null, musicEpoch: 0, revision: 0, selections: [{ entryId: 'main-0', level: 3 }] };
    expect((await app.inject({ method: 'PUT', url: '/api/v2/groups/' + groupB + '/me/music', headers: writeHeaders(groupB), payload })).statusCode).toBe(400);
    db.prepare('INSERT INTO music_account_epochs(group_id,user_id,epoch) VALUES(?,?,1)').run(groupA, 'alice');
    const request = { method: 'PUT' as const, url: '/api/v2/groups/' + groupA + '/me/music', headers: writeHeaders(), payload };
    expect((await app.inject(request)).statusCode).toBe(409);
    db.exec("CREATE TRIGGER block_receipt BEFORE INSERT ON music_profile_receipts BEGIN SELECT RAISE(ABORT,'unit failure'); END");
    expect((await app.inject({ ...request, payload: { ...payload, musicEpoch: 1 } })).statusCode).toBe(500);
    expect(db.prepare('SELECT count(*) AS n FROM music_profiles').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM group_request_results').get()).toEqual({ n: 0 });
    db.exec('DROP TRIGGER block_receipt');
    const good = { ...request, payload: { ...payload, musicEpoch: 1 } }; expect((await app.inject(good)).statusCode).toBe(200);
    db.prepare('UPDATE music_profiles SET user_id=NULL,erased_at=? WHERE group_id=?').run(now().toISOString(), groupA);
    db.prepare('UPDATE music_account_epochs SET epoch=2 WHERE group_id=?').run(groupA);
    expect((await app.inject(good)).statusCode).toBe(410);
    expect(db.prepare('SELECT count(*) AS n FROM music_profile_audit').get()).toEqual({ n: 1 });
  });
});
