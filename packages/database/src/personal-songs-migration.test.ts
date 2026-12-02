import { describe, expect, it } from 'vitest';
import { openDatabase, migrateDatabase, REBUILD_SCHEMA_VERSION } from './index';
import { fixture } from '../../../apps/api/testsupport/fixture';
describe('personal songs additive migration', () => {
  it('upgrades v18 without modifying existing business, identity, history or delivery data', () => {
    const db = openDatabase(':memory:');
    try {
      fixture(db);
      db.exec('DROP TRIGGER personal_songs_account_erasure;DROP TABLE personal_songs;DROP TABLE personal_song_libraries;UPDATE rebuild_schema SET version=18;');
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name!='rebuild_schema' ORDER BY name").all() as { name: string }[]).map(row => row.name);
      const before = tables.map(table => db.prepare('SELECT * FROM "' + table + '"').all());
      migrateDatabase(db); migrateDatabase(db);
      expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: REBUILD_SCHEMA_VERSION });
      expect(tables.map(table => db.prepare('SELECT * FROM "' + table + '"').all())).toEqual(before);
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
  it('preserves retained songs across rollback markers and refuses damaged retained structure', () => {
    const db = openDatabase(':memory:');
    try {
      fixture(db); db.exec("INSERT INTO personal_song_libraries VALUES('alice',7);INSERT INTO personal_songs VALUES('song','alice','本機歌曲','歌手','',NULL,NULL,'key','yes','now','now');UPDATE rebuild_schema SET version=18;");
      migrateDatabase(db); expect(db.prepare('SELECT title FROM personal_songs').get()).toEqual({ title: '本機歌曲' });
      expect(db.prepare('SELECT revision FROM personal_song_libraries').get()).toEqual({ revision: 7 });
      db.exec('UPDATE rebuild_schema SET version=18;DROP INDEX personal_songs_user;');
      expect(() => migrateDatabase(db)).toThrow(/Retained personal songs schema differs/);
      expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 18 });
      expect(db.prepare('SELECT title FROM personal_songs').get()).toEqual({ title: '本機歌曲' });
    } finally { db.close(); }
  });
});
