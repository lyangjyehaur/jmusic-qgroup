import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  openDatabase, migrateGroupIsolation, provisionGroup, requireGroupAdmin,
  changeGroupMemberships, requirePlatformRole, withPlatformTransaction, type PlatformContext,
} from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { registerGroups } from './groups';
import { createSecurity, hash, accountScope } from './security';
import { registerHttpResponseValidation } from './http-responses';
import { createApp } from './app';

const groupA = 'g_' + 'a'.repeat(32), origin = 'https://groups.invalid';
const now = () => new Date('2026-12-06T08:00:00Z');
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

async function setup(migrate = true) {
  const db = openDatabase(':memory:');
  for (const id of ['alice', 'bob', 'carol']) {
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, 'disabled-' + id, id, now().toISOString());
    db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('session-' + id), id, now().toISOString());
  }
  db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice', now().toISOString());
  if (migrate) migrateGroupIsolation(db, { sourceId: 'unit-test', groupId: groupA,
    name: '群 A', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, now());
  const app = Fastify(), security = createSecurity(db, origin, now, 'unit-test-secret');
  await app.register(cookie);
  registerHttpResponseValidation(app);
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.status).send({ code: error.code, message: error.message });
    if (error instanceof z.ZodError) return reply.code(400).send({ code: 'INVALID_INPUT' });
    return reply.code(500).send({ code: 'INTERNAL_ERROR' });
  });
  registerGroups(app, db, security, now); await app.ready();
  cleanups.push(async () => { await app.close(); db.close(); });
  const headers = (id: string) => ({ cookie: 'kanban_session=session-' + id, 'x-account-scope': accountScope(id) });
  const session = async (id: string, groupId = groupA) => {
    const reply = await app.inject({ url: '/api/v2/groups/' + groupId + '/session', headers: headers(id) });
    expect(reply.statusCode).toBe(200);
    return reply.json() as { scope: string; policy: { revision: number }; group: { membershipRevision: number } };
  };
  const writeHeaders = async (id: string, groupId = groupA) => {
    const device = { kind: 'member' as const, id, nickname: id, tokenHash: hash('session-' + id), scope: accountScope(id) };
    return { ...headers(id), origin, 'x-csrf-token': security.csrf(device), 'x-group-scope': (await session(id, groupId)).scope,
      'idempotency-key': randomUUID() };
  };
  return { app, db, headers, session, writeHeaders };
}

describe('group membership HTTP boundary', () => {
  it('lists only authorized groups and uses independent roles and nicknames', async () => {
    const { app, db, headers, writeHeaders } = await setup();
    const b = provisionGroup(db, { name: '群 B', adminUserIds: ['bob'] }, 'offline:unit', now());
    changeGroupMemberships(db, requireGroupAdmin(db, b.id, 'bob'), { members: [
      { userId: 'alice', role: 'member', status: 'active', revision: 0 },
    ] }, now());
    expect((await app.inject({ url: '/api/v2/me/groups', headers: headers('carol') })).json().groups.map((g: { id: string }) => g.id)).toEqual([groupA]);
    const alice = (await app.inject({ url: '/api/v2/me/groups', headers: headers('alice') })).json();
    expect(alice.groups.map((g: { role: string }) => g.role)).toEqual(['admin', 'member']);
    expect((await app.inject({ url: '/api/v2/groups/' + b.id + '/admin/members', headers: headers('alice') })).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/v2/groups/' + b.id + '/session', headers: headers('carol') })).statusCode).toBe(404);
    const request = { method: 'PUT' as const, url: '/api/v2/groups/' + b.id + '/me/profile', headers: await writeHeaders('alice', b.id), payload: { nickname: 'B 暱稱', revision: 1 } };
    const first = await app.inject(request); expect(first.statusCode).toBe(200);
    expect((await app.inject(request)).json()).toEqual(first.json());
    expect(db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(groupA, 'alice')).toEqual({ nickname: 'alice' });
    expect(db.prepare('SELECT nickname FROM users WHERE id=?').get('alice')).toEqual({ nickname: 'alice' });
  });

  it('refuses stale account, cross-site writes, missing group scope and revoked receipt replay', async () => {
    const { app, db, writeHeaders } = await setup();
    const headers = await writeHeaders('bob'), request = { method: 'PUT' as const, url: '/api/v2/groups/' + groupA + '/me/profile', headers, payload: { nickname: '新稱呼', revision: 1 } };
    for (const [patch, status] of [
      [{ 'x-account-scope': 'stale' }, 409], [{ origin: 'https://other.invalid' }, 403],
      [{ 'x-csrf-token': 'f'.repeat(64) }, 403], [{ 'x-group-scope': '' }, 409],
    ] as const) expect((await app.inject({ ...request, headers: { ...headers, ...patch } })).statusCode).toBe(status);
    expect((await app.inject(request)).statusCode).toBe(200);
    changeGroupMemberships(db, requireGroupAdmin(db, groupA, 'alice'), { members: [
      { userId: 'bob', role: 'member', status: 'suspended', revision: 1 },
    ] }, now());
    expect((await app.inject(request)).statusCode).toBe(404);
    expect(db.prepare('SELECT count(*) AS n FROM group_request_results WHERE group_id=?').get(groupA)).toEqual({ n: 1 });
  });

  it('keeps policies and receipt keys within a group and rejects an administrator in another group', async () => {
    const { app, db, writeHeaders } = await setup();
    const b = provisionGroup(db, { name: '群 B', adminUserIds: ['alice'] }, 'offline:unit', now());
    const aPolicy = db.prepare('SELECT * FROM group_settings WHERE group_id=?').get(groupA);
    const headers = await writeHeaders('alice', b.id), payload = { policy: { admission: 'listed', publicActivities: false, musicAccessRequired: true, nameRegistrationAllowed: false }, revision: 1 };
    expect((await app.inject({ method: 'PUT', url: '/api/v2/groups/' + b.id + '/admin/policy', headers, payload })).statusCode).toBe(200);
    expect(db.prepare('SELECT * FROM group_settings WHERE group_id=?').get(groupA)).toEqual(aPolicy);
    expect((await app.inject({ method: 'PUT', url: '/api/v2/groups/' + groupA + '/admin/policy', headers, payload })).statusCode).toBe(409);
    const refreshed = await writeHeaders('alice', b.id);
    expect((await app.inject({ method: 'PUT', url: '/api/v2/groups/' + b.id + '/admin/policy', headers: { ...refreshed, 'idempotency-key': headers['idempotency-key'] }, payload })).json()).toEqual({ policy: { ...payload.policy, publicMusicCatalog: false, publicAnimeCatalog: false, publicAppearance: false, resourceActivityMusicRequired: false }, revision: 2 });
    expect(db.prepare('SELECT count(*) AS n FROM group_settings_history WHERE group_id=?').get(b.id)).toEqual({ n: 2 });
  });

  it('validates an entire membership batch before any changes persist', async () => {
    const { app, db, writeHeaders } = await setup();
    const before = db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(groupA);
    const headers = await writeHeaders('alice'), payload = { members: [
      { userId: 'bob', role: 'admin', status: 'active', revision: 1 },
      { userId: 'carol', role: 'member', status: 'suspended', revision: 99 },
    ] };
    expect((await app.inject({ method: 'POST', url: '/api/v2/groups/' + groupA + '/admin/members', headers, payload })).statusCode).toBe(409);
    expect(db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(groupA)).toEqual(before);
    expect(db.prepare('SELECT count(*) AS n FROM group_request_results').get()).toEqual({ n: 0 });
  });

  it('cannot operate on candidate routes before explicit migration and leaves original routes usable', async () => {
    const { app, db, headers } = await setup(false);
    expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 21 });
    expect((await app.inject({ url: '/api/v2/me/groups', headers: headers('alice') })).statusCode).toBe(503);
    const original = createApp({ db, origin, now, pairedBackupScheduling: false });
    cleanups.push(() => original.close());
    expect((await original.inject('/api/v2/activities')).statusCode).toBe(200);
    expect((await original.inject({ url: '/api/v2/me/groups', headers: headers('alice') })).statusCode).toBe(503);
    expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 21 });
  });
});

describe('platform administration boundary', () => {
  it('requires an explicit platform role, creates once and preserves another group on disable', async () => {
    const { app, db, headers, writeHeaders } = await setup();
    const request = { method: 'POST' as const, url: '/api/v2/platform/groups', headers: await writeHeaders('alice'), payload: { name: '群 B', adminUserIds: ['bob'] } };
    expect((await app.inject(request)).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/v2/me/platform', headers: headers('alice') })).json()).toEqual({ roles: [] });
    db.prepare("INSERT INTO platform_roles VALUES(?,'group_operations',1,1,?)").run('alice', now().toISOString());
    const first = await app.inject(request); expect(first.statusCode).toBe(200);
    const b = first.json(); expect((await app.inject(request)).json()).toEqual(b);
    const before = ['groups', 'group_settings', 'group_memberships'].map(table => db.prepare('SELECT * FROM ' + table + ' WHERE ' + (table === 'groups' ? 'id' : 'group_id') + '=?').all(groupA));
    expect((await app.inject({ method: 'PUT', url: '/api/v2/platform/groups/' + b.id + '/state', headers: { ...request.headers, 'idempotency-key': randomUUID() }, payload: { status: 'disabled', revision: 1 } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v2/groups/' + b.id + '/session', headers: headers('bob') })).statusCode).toBe(404);
    expect(['groups', 'group_settings', 'group_memberships'].map(table => db.prepare('SELECT * FROM ' + table + ' WHERE ' + (table === 'groups' ? 'id' : 'group_id') + '=?').all(groupA))).toEqual(before);
    db.prepare("UPDATE platform_roles SET active=0,revision=2 WHERE user_id='alice'").run();
    expect((await app.inject(request)).statusCode).toBe(403);
  });

  it('rejects forged, foreign-database and stale platform contexts', async () => {
    const { db } = await setup(), { db: other } = await setup();
    for (const database of [db, other]) database.prepare("INSERT INTO platform_roles VALUES(?,'group_operations',1,1,?)").run('alice', now().toISOString());
    const context = requirePlatformRole(db, 'alice', 'group_operations');
    expect(() => withPlatformTransaction(db, { ...context } as PlatformContext, () => {})).toThrow();
    expect(() => withPlatformTransaction(other, context, () => {})).toThrow();
    db.prepare("UPDATE platform_roles SET revision=2 WHERE user_id='alice'").run();
    expect(() => withPlatformTransaction(db, context, () => {})).toThrow('已變更');
  });
});
