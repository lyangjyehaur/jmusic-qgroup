import { describe, expect, it } from 'vitest';
import { migrateDatabase, openDatabase, REBUILD_SCHEMA_VERSION } from './index';
describe('blocked visit storage', () => {
  it('adds v21 to v20 without changing existing data and retains records on repeated migration', () => {
    const db = openDatabase(':memory:'); try {
      for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'group_access_%' AND type IN ('trigger','table') ORDER BY type DESC").all() as {name:string;type:string}[]) db.exec(`DROP ${row.type} "${row.name}"`);
      db.exec("INSERT INTO users VALUES('u','synthetic','Member','before');INSERT INTO panel_blacklist VALUES('u',1,1,'before');DROP TRIGGER panel_blocked_visits_erasure;DROP TABLE panel_blocked_visits;UPDATE rebuild_schema SET version=20;");
      const before = ['users','panel_blacklist','panel_blacklist_history'].map(table => db.prepare('SELECT * FROM ' + table).all()); migrateDatabase(db);
      expect(REBUILD_SCHEMA_VERSION).toBe(22); expect(['users','panel_blacklist','panel_blacklist_history'].map(table => db.prepare('SELECT * FROM ' + table).all())).toEqual(before);
      db.exec("INSERT INTO panel_blocked_visits(user_id,minute,kind,method,path,address,first_at,last_at,count) VALUES('u','now','status','GET','/api/v2/session','127.0.0.1','now','now',1);UPDATE rebuild_schema SET version=20;");
      migrateDatabase(db); expect(db.prepare('SELECT user_id,count FROM panel_blocked_visits').all()).toEqual([{ user_id: 'u', count: 1 }]); expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
  it('refuses mismatched retained storage without advancing the marker', () => {
    const db = openDatabase(':memory:'); try { db.exec('ALTER TABLE panel_blocked_visits ADD COLUMN unexpected TEXT;UPDATE rebuild_schema SET version=20;'); expect(() => migrateDatabase(db)).toThrow('Retained blocked visits schema differs'); expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 20 }); } finally { db.close(); }
  });
  it('removes private visit records when the account is closed', () => {
    const db = openDatabase(':memory:'); try {
      for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'group_access_%' AND type IN ('trigger','table') ORDER BY type DESC").all() as {name:string;type:string}[]) db.exec(`DROP ${row.type} "${row.name}"`);
      db.exec("INSERT INTO users VALUES('u','synthetic','Member','before');INSERT INTO panel_blocked_visits(user_id,minute,kind,method,path,address,first_at,last_at,count) VALUES('u','now','status','GET','/api/v2/session','127.0.0.1','now','now',1);INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('request','u','completed','now','now');");
      expect(db.prepare('SELECT count(*) n FROM panel_blocked_visits').get()).toEqual({ n: 0 });
    } finally { db.close(); }
  });
});
