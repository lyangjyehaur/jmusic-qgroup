import Fastify, { type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, changeGroupMemberships, readGroupPolicy, updateGroupPolicy } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { createSecurity, accountScope } from './security';
import { registerOriginalGroupHttp } from './group-original-http';
import { bindOriginalGroupRequest, isOriginalGroupRequest } from './group-original-request';
import { registerGroupAnime } from './group-anime';
import { registerAnime } from './anime';
import { registerHttpResponseValidation } from './http-responses';

const original = 'g_' + 'a'.repeat(32), entry = 'a_' + '1'.repeat(24), time = new Date('2026-12-10T04:00:00Z');
const closes: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closes.splice(0).reverse()) await close(); });

async function setup() {
  const db = openDatabase(':memory:'), old = openDatabase(':memory:');
  for (const target of [db, old]) {
    fixture(target);
    target.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,?)").run(time.toISOString());
    target.prepare('INSERT INTO anime_entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(entry, null, 'manual:unit', '原作品', '', '[]', '', 'TV', 12, '', null, 'alice', 0, time.toISOString());
    target.prepare("INSERT INTO anime_sharing VALUES('alice',1,1),('bob',1,1)").run();
    target.prepare('INSERT INTO anime_preferences VALUES(?,?,?,?,?,?)').run('alice', entry, 'watching', 2, 3, 1);
    target.prepare('INSERT INTO anime_preferences VALUES(?,?,?,?,?,?)').run('bob', entry, 'completed', 1, 12, 1);
  }
  migrateGroupIsolation(db, { sourceId: 'original-anime-unit', groupId: original, name: '原群', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, time);
  const other = provisionGroup(db, { name: '其他群', adminUserIds: ['alice'] }, 'offline:unit', time).id;
  const app = Fastify(), oldApp = Fastify();
  registerOriginalGroupHttp(app, db);
  for (const target of [app, oldApp]) {
    await target.register(cookie);
    registerHttpResponseValidation(target);
    target.setErrorHandler((error, _request, reply) => {
      if (error instanceof DomainError) return reply.code(error.status).send({ code: error.code, message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ code: 'INVALID_INPUT' });
      return reply.code(500).send({ code: 'INTERNAL_ERROR' });
    });
  }
  // Observe the actual query object through the route. The original input must
  // remain intact even though the old protocol never reads these fields.
  const queries = new WeakMap<FastifyRequest, { value: unknown; json: string }>();
  app.addHook('onRequest', async request => { queries.set(request, { value: request.query, json: JSON.stringify(request.query) }); });
  app.addHook('onSend', async (request, _reply, payload) => {
    const before = queries.get(request)!;
    expect(request.query).toBe(before.value);
    expect(JSON.stringify(request.query)).toBe(before.json);
    return payload;
  });
  const origin = 'https://original-anime.invalid';
  registerGroupAnime(app, db, createSecurity(db, origin, () => time, 'unit'), () => time);
  registerAnime(oldApp, old, createSecurity(old, origin, () => time, 'unit'), () => time);
  await app.ready(); await oldApp.ready();
  closes.push(async () => { await app.close(); await oldApp.close(); db.close(); old.close(); });
  const headers = (user: string | null = 'alice') => user ? { cookie: 'kanban_session=fixture-' + user, 'x-account-scope': accountScope(user) } : {};
  return { db, old, app, oldApp, other, headers };
}

it('retains all four original anime reads, ignored queries and HEAD options without changing input', async () => {
  const s = await setup(), before = s.db.serialize();
  for (const user of ['alice', 'bob', null]) for (const path of ['anime', 'anime/' + entry, 'me/anime', 'anime/matches']) {
    for (const query of ['', '?unused=1&groupId=' + s.other + '&unused=2&qq=10001']) {
      const request = { url: '/api/v2/' + path + query, headers: s.headers(user) };
      const actual = await s.app.inject(request), expected = await s.oldApp.inject(request);
      expect(actual.statusCode, path + ':' + actual.body).toBe(expected.statusCode);
      expect(actual.body).toBe(expected.body);
      expect(actual.headers['content-type']).toBe(expected.headers['content-type']);
    }
    const headRequest = { method: 'HEAD' as const, url: '/api/v2/' + path, headers: s.headers(user) };
    const head = await s.app.inject(headRequest), oldHead = await s.oldApp.inject(headRequest);
    expect(head.statusCode).toBe(oldHead.statusCode);
    expect(head.body).toBe(oldHead.body);
    expect(head.headers['content-type']).toBe(oldHead.headers['content-type']);
  }
  expect(s.db.serialize()).toEqual(before);
});

it('keeps explicit group queries strict and prevents caller hints from changing the original group', async () => {
  const s = await setup();
  for (const path of ['anime', 'anime/' + entry, 'me/anime', 'anime/matches']) {
    for (const groupId of [original, s.other]) {
      const response = await s.app.inject({ url: '/api/v2/groups/' + groupId + '/' + path + '?ignored=1', headers: { ...s.headers(), 'x-original-group': original, 'x-group-id': original } });
      expect(response.statusCode).toBe(400);
    }
  }
  const old = await s.app.inject({ url: '/api/v2/anime?groupId=' + s.other, headers: { ...s.headers(), 'x-group-id': s.other } });
  expect(old.json().entries.map((value: { id: string }) => value.id)).toEqual([entry]);
  expect((await s.app.inject({ url: '/api/v2/groups/' + s.other + '/anime', headers: s.headers() })).json()).toEqual({ entries: [] });
  expect((await s.app.inject({ url: '/api/v2/groups/' + s.other + '/anime/' + entry, headers: s.headers() })).statusCode).toBe(404);
  expect((await s.app.inject({ url: '/api/v2/me/anime?ignored=1', headers: { ...s.headers(), 'x-account-scope': 'stale' } })).statusCode).toBe(409);
  changeGroupMemberships(s.db, requireGroupMember(s.db, original, 'alice'), { members: [{ userId: 'bob', status: 'suspended', role: 'member', revision: 1 }] }, time);
  expect((await s.app.inject({ url: '/api/v2/me/anime?ignored=1', headers: s.headers('bob') })).statusCode).toBe(404);
  const context = requireGroupMember(s.db, original, 'alice'), policy = readGroupPolicy(s.db, context);
  updateGroupPolicy(s.db, context, { ...policy, policy: { ...policy.policy, publicAnimeCatalog: false } }, time);
  expect((await s.app.inject({ url: '/api/v2/anime?ignored=1', headers: s.headers(null) })).statusCode).toBe(404);
});

it('retains the original cookie-before-scope rules for public catalog and detail reads', async () => {
  const s = await setup();
  for (const path of ['anime', 'anime/' + entry, 'anime/a_' + '0'.repeat(24)]) {
    for (const headers of [
      { cookie: 'kanban_session=fixture-alice' },
      { cookie: 'kanban_session=fixture-alice', 'x-account-scope': 'stale' },
      { 'x-account-scope': 'stale' },
      { cookie: 'kanban_session=expired', 'x-account-scope': 'stale' },
      {},
    ]) {
      const request = { url: '/api/v2/' + path + '?ignored=1', headers };
      const actual = await s.app.inject(request), expected = await s.oldApp.inject(request);
      expect(actual.statusCode).toBe(expected.statusCode);
      expect(actual.body).toBe(expected.body);
    }
    // Explicit group reads keep their existing account-scope-first behavior.
    expect((await s.app.inject({ url: '/api/v2/groups/' + original + '/' + path, headers: { 'x-account-scope': 'stale' } })).statusCode).toBe(401);
  }
});

it('allows the query exception only for the exact bound database and group', async () => {
  const s = await setup(), request = { headers: { 'x-original-group': original } } as unknown as FastifyRequest;
  expect(isOriginalGroupRequest(s.db, request, original)).toBe(false);
  bindOriginalGroupRequest(request, s.db, original);
  expect(isOriginalGroupRequest(s.db, request, original)).toBe(true);
  expect(() => isOriginalGroupRequest(s.db, request, s.other)).toThrow('target changed');
  expect(() => isOriginalGroupRequest(s.old, request, original)).toThrow('target changed');
  expect(() => bindOriginalGroupRequest(request, s.db, original)).toThrow('already bound');
});

it('does not alias other null-query routes that have not retained their original protocol', async () => {
  const db = openDatabase(':memory:'); fixture(db);
  migrateGroupIsolation(db, { sourceId: 'original-query-deny-unit', groupId: original, name: '原群', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, time);
  const app = Fastify(); registerOriginalGroupHttp(app, db);
  app.get('/api/v2/groups/:groupId/activities/:id/share', async () => ({}));
  app.get('/api/v2/groups/:groupId/admin/music/:id', async () => ({}));
  await app.ready();
  try {
    expect(app.hasRoute({ method: 'GET', url: '/api/v2/activities/:id/share' })).toBe(false);
    expect(app.hasRoute({ method: 'GET', url: '/api/v2/admin/music/:id' })).toBe(false);
  } finally { await app.close(); db.close(); }
});
