import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { openDatabase, migrateDatabase, migrateGroupIsolation, assertGroupSchema, GROUP_SCHEMA_VERSION } from './index';
import { fixture } from '../../../apps/api/testsupport/fixture';

const groupId = 'g_' + 'a'.repeat(32), now = new Date('2026-12-14T00:00:00.000Z');
const input = { sourceId: 'single-group-schema20', groupId, name: '原群', membershipBasis: 'existing_site_accounts' as const, actorRef: 'offline:synthetic' };
function source() {
  const db = openDatabase(':memory:'); fixture(db);db.exec('DROP TRIGGER panel_blocked_visits_erasure;DROP TABLE panel_blocked_visits;UPDATE rebuild_schema SET version=20;');
  db.exec(`INSERT INTO user_admin_roles VALUES('alice',1,7,'before');
    INSERT INTO panel_blacklist(rowid,user_id,blocked,revision,updated_at) VALUES(19,'bob',1,3,'before');
    INSERT INTO panel_blacklist_history(id,user_id,actor_ref,blocked,revision,created_at) VALUES(41,'bob','account:alice',1,3,'before');
    INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,status,created_at)
      VALUES('listen','activity_published','uncertain','synthetic-target','{"unchanged":true}','sending','before');
    UPDATE sqlite_sequence SET seq=9007199254740993 WHERE name='bot_outbox';
    UPDATE sqlite_sequence SET seq=9000 WHERE name='panel_blacklist_history';`);
  return db;
}

it('preserves every original table, rowid, session, uncertain delivery and sequence across schema20 to schema22', () => {
  const db = source();
  try {
    expect(GROUP_SCHEMA_VERSION).toBe(22);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
    const before = tables.map(({ name }) => {
      const columns = (db.prepare('PRAGMA table_info("' + name + '")').all() as { name: string }[]).map(r => '"' + r.name + '"').join(',');
      const sql = 'SELECT rowid AS original_rowid,' + columns + ' FROM "' + name + '" ORDER BY rowid';
      return { name, sql, rows: db.prepare(sql).safeIntegers(true).all() as Record<string, unknown>[] };
    });
    const sequences = db.prepare('SELECT name,seq,typeof(seq) storage FROM sqlite_sequence ORDER BY name').safeIntegers(true).all() as { name: string; seq: bigint; storage: string }[];
    const result = migrateGroupIsolation(db, input, now);
    expect(result).toMatchObject({ schema: 22, migratedTables: 72, releaseEligible: false });
    for (const table of before) {
      const actual = db.prepare(table.sql).safeIntegers(true).all() as Record<string, unknown>[];
      // Only the explicit schema marker/its INTEGER primary-key rowid changes.
      if (table.name === 'rebuild_schema') for (const row of actual) { expect(row.version).toBe(22n); expect(row.original_rowid).toBe(22n); row.version = 20n; row.original_rowid = 20n; }
      expect(actual, table.name).toEqual(table.rows);
    }
    for (const row of sequences) expect(db.prepare('SELECT seq,typeof(seq) storage FROM sqlite_sequence WHERE name=?').safeIntegers(true).get(row.name)).toEqual({ seq: row.seq, storage: row.storage });
    expect(db.prepare('SELECT group_id,status,payload_json FROM bot_outbox').get()).toEqual({ group_id: groupId, status: 'sending', payload_json: '{"unchanged":true}' });
    expect(db.prepare('PRAGMA table_info(panel_blacklist)').all()).not.toContainEqual(expect.objectContaining({ name: 'group_id' }));
    expect(db.prepare('INSERT INTO panel_blacklist_history(user_id,actor_ref,blocked,revision,created_at) VALUES(?,?,?,?,?)').run('bob','account:alice',0,4,'after').lastInsertRowid).toBe(9001);
    expect(() => migrateDatabase(db)).toThrow('unscoped runtime refused');
    assertGroupSchema(db); expect(db.pragma('foreign_key_check')).toEqual([]);
  } finally { db.close(); }
});

it('supports historical schema19 both without restriction tables and with already retained restriction data', () => {
  for (const retained of [false, true]) {
    const db = source();
    try {
      if (!retained) db.exec('DROP TABLE panel_blacklist_history; DROP TABLE panel_blacklist;');
      db.exec('UPDATE rebuild_schema SET version=19;');
      const originalUsers = db.prepare('SELECT rowid,* FROM users ORDER BY rowid').all();
      const blacklist = retained ? db.prepare('SELECT rowid,* FROM panel_blacklist ORDER BY rowid').all() : [];
      migrateGroupIsolation(db, input, now);
      expect(db.prepare('SELECT rowid,* FROM users ORDER BY rowid').all()).toEqual(originalUsers);
      expect(db.prepare('SELECT rowid,* FROM panel_blacklist ORDER BY rowid').all()).toEqual(blacklist);
      expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 22 });
      assertGroupSchema(db);
    } finally { db.close(); }
  }
});

it('rejects missing, altered or partially retained restriction schemas before any source mutation', () => {
  for (const ddl of ['DROP TABLE panel_blacklist_history;', 'ALTER TABLE panel_blacklist ADD COLUMN unexpected TEXT;', 'DROP TABLE panel_blacklist; UPDATE rebuild_schema SET version=19;']) {
    const db = source();
    try {
      db.exec(ddl); const original = db.serialize();
      expect(() => migrateGroupIsolation(db, input, now)).toThrow();
      expect(db.serialize()).toEqual(original);
      expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name='groups'").get()).toBeUndefined();
    } finally { db.close(); }
  }
});

it('never treats unscoped schema20 as a group database or migrates schema22 twice', () => {
  const old = source(), candidate = new Database(old.serialize());
  try {
    expect(() => assertGroupSchema(old)).toThrow();
    migrateGroupIsolation(candidate, input, now);
    const original = candidate.serialize();
    expect(() => migrateGroupIsolation(candidate, input, now)).toThrow('reviewed single-group');
    expect(candidate.serialize()).toEqual(original);
    expect(old.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 20 });
  } finally { old.close(); candidate.close(); }
});
