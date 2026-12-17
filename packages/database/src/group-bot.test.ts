import { afterEach, expect, it } from 'vitest';
import {
  openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requirePlatformRole,
  requireBotGroup, configureGroupBotBinding, readGroupBotPolicy, enqueueGroupDelivery,
  reserveGroupBotSend, type DB,
} from './index';
import { defaultBotPolicy } from '@qgroup/domain';
const groupA = 'g_' + 'a'.repeat(32), moment = new Date('2026-12-06T10:00:00Z');
const databases: DB[] = [];
afterEach(() => { for (const db of databases.splice(0)) db.close(); });
function setup() {
  const db = openDatabase(':memory:'); databases.push(db);
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('admin', 'invalid', '管理者', moment.toISOString());
  db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('admin', moment.toISOString());
  db.prepare('UPDATE bot_settings SET config_json=? WHERE id=1').run(JSON.stringify(defaultBotPolicy({ enabled: true, min_interval_seconds: 5 })));
  db.prepare(`INSERT INTO events(id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
    VALUES('event-a','admin','A 活動','其他','A','2099-12-12T00:00:00Z','2099-12-11T00:00:00Z',10,'',?)`).run(moment.toISOString());
  db.prepare(`INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,status,created_at,sent_at)
    VALUES('event-a','activity_published','historical','original-qq','{}','sent',?,?)`).run(moment.toISOString(), moment.toISOString());
  migrateGroupIsolation(db, { sourceId: 'unit', groupId: groupA, name: '群 A', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, moment);
  db.prepare("INSERT INTO platform_roles VALUES('admin','group_operations',1,1,?)").run(moment.toISOString());
  const platform = requirePlatformRole(db, 'admin', 'group_operations');
  const binding = (target: string, revision = 0) => ({ provider: 'qq' as const, appId: 'app', platformGroupId: target, qqGroupNumber: null, status: 'active' as const, revision });
  configureGroupBotBinding(db, platform, groupA, binding('qq-a'), moment);
  const b = provisionGroup(db, { name: '群 B', adminUserIds: ['admin'] }, 'offline:unit', moment);
  configureGroupBotBinding(db, platform, b.id, binding('qq-b'), moment);
  db.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
    VALUES(?,'event-b','admin','B 活動','其他','B','2099-12-12T00:00:00Z','2099-12-11T00:00:00Z',10,'',?)`).run(b.id, moment.toISOString());
  db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=? AND id=1').run(JSON.stringify(defaultBotPolicy({ enabled: true })), b.id);
  return { db, platform, groupB: b.id, binding, a: requireGroupMember(db, groupA, 'admin'), b: requireGroupMember(db, b.id, 'admin') };
}
const delivery = (id: string) => ({ entity: { kind: 'activity' as const, id }, kind: 'activity_published' as const,
  channel: 'group' as const, payload: { text: '活動通知', msg_type: 0 }, factKey: 'revision:1' });

it('fixes delivery ownership and binding revision without replaying imported terminal work', () => {
  const { db, platform, groupB, binding, a, b } = setup();
  const original = db.prepare('SELECT * FROM bot_outbox WHERE id=1').get();
  expect(readGroupBotPolicy(db, a).config.groups?.[0]?.id).toBe('qq-a');
  expect(readGroupBotPolicy(db, b).config.groups?.[0]?.id).toBe('qq-b');
  expect(enqueueGroupDelivery(db, a, delivery('event-a'), moment)).toBe(true);
  expect(enqueueGroupDelivery(db, a, delivery('event-a'), moment)).toBe(false);
  expect(enqueueGroupDelivery(db, b, delivery('event-b'), moment)).toBe(true);
  expect(() => enqueueGroupDelivery(db, b, delivery('event-a'), moment)).toThrow();
  configureGroupBotBinding(db, platform, groupB, binding('qq-b-new', 1), moment);
  expect(enqueueGroupDelivery(db, b, delivery('event-b'), moment)).toBe(false);
  expect(enqueueGroupDelivery(db, b, { ...delivery('event-b'), factKey: 'revision:2' }, moment)).toBe(true);
  expect(db.prepare('SELECT target FROM bot_outbox WHERE group_id=? ORDER BY id').all(groupB)).toEqual([{ target: 'qq-b' }, { target: 'qq-b-new' }]);
  expect(() => db.prepare('UPDATE bot_outbox SET target=? WHERE group_id=?').run('qq-a', groupB)).toThrow('immutable');
  expect(() => db.prepare('UPDATE group_delivery_contracts SET binding_revision=2 WHERE group_id=?').run(groupB)).toThrow('append-only');
  expect(db.prepare('SELECT * FROM bot_outbox WHERE id=1').get()).toEqual(original);
  expect(db.prepare('SELECT 1 FROM group_delivery_contracts WHERE outbox_id=1').get()).toBeUndefined();
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rolls back work without its delivery contract and refuses unrelated policy destinations', () => {
  const { db, a } = setup();
  db.exec("CREATE TRIGGER fail_contract BEFORE INSERT ON group_delivery_contracts BEGIN SELECT RAISE(ABORT,'unit failure'); END");
  expect(() => enqueueGroupDelivery(db, a, delivery('event-a'), moment)).toThrow();
  expect(db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({ n: 1 });
  db.exec('DROP TRIGGER fail_contract');
  db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify(defaultBotPolicy({ enabled: true,
    groups: [{ id: 'qq-other', name: '', replies: true, broadcast: true }] })), groupA);
  expect(() => readGroupBotPolicy(db, a)).toThrow('綁定');
  expect(() => enqueueGroupDelivery(db, a, delivery('event-a'), moment)).toThrow();
});

it('keeps group pacing independent while enforcing the shared platform interval', () => {
  const { db, groupB } = setup(), a = requireBotGroup(db, 'app', 'qq-a'), b = requireBotGroup(db, 'app', 'qq-b');
  expect(() => reserveGroupBotSend(db, a, moment)).toThrow('transaction');
  const reserve = (context: typeof a, time: Date) => db.transaction(() => reserveGroupBotSend(db, context, time)).immediate();
  expect(reserve(a, moment)).toBeNull();
  const originalA = db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(groupA);
  expect(reserve(b, moment)).toBe('2026-12-06T10:00:05.000Z');
  expect(db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(groupA)).toEqual(originalA);
  expect(reserve(b, new Date(moment.getTime() + 5000))).toBeNull();
  db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify(defaultBotPolicy({ enabled: false })), groupB);
  const platformBefore = db.prepare('SELECT last_attempt_at FROM bot_runtime WHERE id=1').get();
  expect(() => reserve(b, new Date(moment.getTime() + 10000))).toThrow('停用');
  expect(db.prepare('SELECT last_attempt_at FROM bot_runtime WHERE id=1').get()).toEqual(platformBefore);
  expect(reserve(a, new Date(moment.getTime() + 10000))).toBeNull();
});
