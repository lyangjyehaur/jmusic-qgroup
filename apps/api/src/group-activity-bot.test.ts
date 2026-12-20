import { afterEach, expect, it } from 'vitest';
import type { FastifyRequest } from 'fastify';
import Database from 'better-sqlite3';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requirePlatformRole, configureGroupBotBinding, type DB } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { nicknameFixture } from '../testsupport/nickname-fixture';
import { buildActivityBotMessage, activityBotPolicy, createActivityBot } from './activity-bot';
import { eventRow } from './activity-arrangements';
import { buildGroupActivityBotMessage, groupActivityBotPolicy, createGroupActivityBot } from './group-activity-bot';
import { createOriginalAdministrationBinding } from './group-original-admin-binding';
import { createOriginalActivityBot } from './group-original-activity-bot';

const groupA = 'g_' + 'a'.repeat(32), moment = new Date('2026-11-17T00:00:00Z'), databases: DB[] = [];
afterEach(() => { for (const db of databases.splice(0)) db.close(); });
const kinds = ['activity_published','formation_confirmed','conditions_changed','event_started','event_finished','event_cancelled','deadline_reminder',
  'estimated_over_reminder','registration_paused','registration_resumed','registration_added','registration_changed','finance_closed','finance_reopened','ownership_changed','settlement_updated'] as const;
function setup() {
  const db = openDatabase(':memory:'); databases.push(db); fixture(db); nicknameFixture(db);
  db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice', moment.toISOString());
  db.exec(`UPDATE events SET starts_at='2026-11-20T10:00:00+00:00',deadline='2026-11-19T10:00:00+00:00',revision=7,conditions_version=2,
    bot_enabled=1,change_summary='時間與地點已變更',minimum_participants=4,fee_policy='費用 <qqbot-at-everyone />',cancellation_reason='取消原因',title='活動 **標題** 𠀀' WHERE id='listen';
    INSERT INTO event_conditions VALUES('listen',1,'{"starts_at":"2026-11-19T10:00:00+00:00"}','初始安排','原發起者','before'); DELETE FROM bot_outbox;`);
  return db;
}
function migrate(db: DB) {
  migrateGroupIsolation(db, { sourceId: 'unit', groupId: groupA, name: 'A', membershipBasis: 'existing_site_accounts', actorRef: 'offline:unit' }, moment);
  db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,?)").run(moment.toISOString());
  const operator = requirePlatformRole(db, 'alice', 'group_operations');
  const bind = (groupId: string, target: string, revision = 0) => configureGroupBotBinding(db, operator, groupId,
    { provider:'qq', appId:'app', platformGroupId:target, qqGroupNumber:null, status:'active', revision }, moment);
  bind(groupA, 'qq-a');
  return { context: requireGroupMember(db, groupA, 'alice'), bind };
}

it.each([false, true])('preserves version-zero original settlement notifications when already queued=%s', async alreadyQueued => {
  const db = setup();
  db.prepare('UPDATE bot_settings SET config_json=?').run('{"enabled":true}');
  expect(db.prepare('SELECT count(*) AS n FROM settlement_history WHERE event_id=?').get('listen')).toEqual({ n:0 });
  const columns = (db.prepare('PRAGMA table_info(bot_outbox)').all() as { name:string }[]).map(row => row.name).join(',');
  const defaults = { enabled:true, baseURL:'https://cards.invalid', keyboard:true };
  const candidate = alreadyQueued ? db : new Database(db.serialize());
  if (candidate !== db) { candidate.pragma('foreign_keys=ON'); databases.push(candidate); }
  const reference = createActivityBot(db, () => moment, defaults);
  expect(reference.broadcast(eventRow(db, 'listen')!, 'settlement_updated')).toBe(true);
  const expected = db.prepare('SELECT ' + columns + ' FROM bot_outbox ORDER BY rowid').all();
  expect(expected).toHaveLength(1);
  const { context } = migrate(candidate);
  const binding = createOriginalAdministrationBinding(candidate, () => { throw Error('No policy mutation expected'); });
  const request = {} as FastifyRequest;
  await binding.onRequest(request);
  const bot = createOriginalActivityBot(candidate, binding, request, context, () => moment, defaults);
  const before = candidate.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all();
  expect(bot.broadcast('listen', 'settlement_updated')).toBe(!alreadyQueued);
  expect(candidate.prepare('SELECT ' + columns + ' FROM bot_outbox ORDER BY rowid').all()).toEqual(expected);
  if (alreadyQueued) expect(candidate.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all()).toEqual(before);
  expect(bot.broadcast('listen', 'settlement_updated')).toBe(false);
  expect(candidate.prepare('SELECT ' + columns + ' FROM bot_outbox ORDER BY rowid').all()).toEqual(expected);
});

it('retains every original activity message/template/button branch and exact original URLs', () => {
  for (const templates of [{}, { activity_published:'{heading}\n{details}\n{url}', 'activity_published@md':'## 自訂\n{title}\n{details}\n[活動]({url})',
    conditions_changed:'{previous_starts_at} → {starts_at}\n{url}', 'conditions_changed@md':'~~{previous_starts_at}~~ → **{starts_at}**\n[確認]({url})' }]) {
    const db = setup(); db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({ enabled:true, templates }));
    const defaults = { enabled:true, baseURL:'https://cards.invalid', keyboard:true };
    const prior = kinds.map(kind => buildActivityBotMessage(db, eventRow(db, 'listen')!, kind, activityBotPolicy(db, defaults).config, moment, defaults, ['self-listen','managed-listen']));
    const { context } = migrate(db), policy = groupActivityBotPolicy(db, context, defaults).config;
    for (let i = 0; i < kinds.length; i++) {
      expect(buildGroupActivityBotMessage(db, context, 'listen', kinds[i]!, policy, moment, defaults, ['self-listen','managed-listen']), kinds[i]).toEqual(prior[i]);
    }
    const b = provisionGroup(db, { name:'B', adminUserIds:['alice'] }, 'offline:unit', moment), wrong = requireGroupMember(db, b.id, 'alice');
    expect(() => buildGroupActivityBotMessage(db, wrong, 'listen', 'activity_published', policy, moment, defaults)).toThrow();
  }
});

it('does not replay imported sent/simulated/uncertain facts, or retarget facts after a binding changes', () => {
  const db = setup(); db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({ enabled:true }));
  const defaults = { enabled:true, baseURL:'https://cards.invalid', keyboard:true };
  createActivityBot(db, () => moment, defaults).publication('listen');
  db.exec("UPDATE bot_outbox SET status='sent',sent_at='original' WHERE kind='activity_published'; UPDATE bot_outbox SET status='skipped',last_error='dry-run',simulated_at='original' WHERE kind='deadline_reminder'; UPDATE bot_outbox SET status='sending',last_error='uncertain',claimed_at='original' WHERE kind='estimated_over_reminder'");
  const { context, bind } = migrate(db), before = db.prepare('SELECT * FROM bot_outbox ORDER BY id').all();
  const bot = createGroupActivityBot(db, context, () => moment, defaults);
  bot.publication('listen'); expect(db.prepare('SELECT * FROM bot_outbox ORDER BY id').all()).toEqual(before);
  expect(db.prepare('SELECT count(*) AS n FROM group_delivery_contracts').get()).toEqual({ n:0 });
  db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(groupA, 'listen');
  bot.publication('listen'); expect(db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({ n:4 });
  bind(groupA, 'qq-a-new', 1); bot.publication('listen'); expect(db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({ n:4 });
  expect(db.prepare('SELECT o.target FROM bot_outbox o JOIN group_delivery_contracts c ON c.group_id=o.group_id AND c.outbox_id=o.id').all()).toEqual([{ target:'qq-a' }]);
  const b = provisionGroup(db, { name:'B', adminUserIds:['alice'] }, 'offline:unit', moment);
  db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run('{"enabled":false}', b.id);
  expect(db.prepare('SELECT * FROM bot_outbox ORDER BY id LIMIT 3').all()).toEqual(before);
});

it('does not queue private activity data for an account with no relationship to that group resource', () => {
  const db = setup(); db.prepare('UPDATE bot_settings SET config_json=?').run('{"enabled":true}');
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('unrelated', 'invalid', '局外人', moment.toISOString());
  const { context } = migrate(db), bot = createGroupActivityBot(db, context, () => moment, { enabled:true, personalQueue:true });
  expect(() => bot.personal('listen', 'unrelated', 'finance_updated')).toThrow();
  expect(db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({ n:0 });
  expect(bot.personal('listen', 'alice', 'finance_updated')).toBe(true);
  expect(db.prepare('SELECT recipient_user_id FROM bot_outbox').get()).toEqual({ recipient_user_id:'alice' });
});
