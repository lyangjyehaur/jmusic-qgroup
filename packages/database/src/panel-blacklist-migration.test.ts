import { describe, expect, it } from 'vitest';
import { migrateDatabase, openDatabase, REBUILD_SCHEMA_VERSION } from './index';
describe('panel blacklist storage', () => {
  it('upgrades v19 without changing existing rows and retains restrictions through a repeated migration', () => {
    const db = openDatabase(':memory:');
    try {
      db.exec("INSERT INTO users VALUES('u','synthetic-token','member','before'); DROP TABLE panel_blacklist_history; DROP TABLE panel_blacklist; UPDATE rebuild_schema SET version=19;");
      const before = db.prepare('SELECT * FROM users').all();
      migrateDatabase(db);
      expect(REBUILD_SCHEMA_VERSION).toBe(21); expect(db.prepare('SELECT * FROM users').all()).toEqual(before);
      db.exec("INSERT INTO panel_blacklist VALUES('u',1,1,'now'); UPDATE rebuild_schema SET version=19;");
      migrateDatabase(db);
      expect(db.prepare('SELECT * FROM panel_blacklist').get()).toMatchObject({ user_id: 'u', blocked: 1, revision: 1 });
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
  it('refuses mismatched retained extension tables without changing the schema version', () => {
    const db = openDatabase(':memory:');
    try {
      db.exec('ALTER TABLE panel_blacklist ADD COLUMN unexpected TEXT; UPDATE rebuild_schema SET version=19;');
      expect(() => migrateDatabase(db)).toThrow('Retained panel blacklist schema differs');
      expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 19 });
    } finally { db.close(); }
  });
});
