import { describe,expect,it } from 'vitest';
import {openDatabase,migrateDatabase,REBUILD_SCHEMA_VERSION} from './index';
import {animeSchemaSQL} from './schema-v17';
describe('anime music use migration',()=>{
 it('preserves original associations, personal skills, source URLs, IDs and every other table when expanding v17 roles',()=>{
  const db=openDatabase(':memory:');try{
   db.exec("INSERT INTO users VALUES('u','hash','local','2026-11-29');INSERT INTO anime_entries VALUES('a',1,'key','番劇','', '[]','','',NULL,'',NULL,'u',0,'2026-11-29');INSERT INTO anime_songs VALUES('s','song','曲','角色（CV）','',NULL);INSERT INTO anime_song_skills VALUES('u','s','yes',2);");
   db.exec('DROP TABLE anime_poster_sources;DROP TABLE anime_poster_assets;DROP TABLE anime_themes;'+animeSchemaSQL.match(/CREATE TABLE anime_themes[^;]+;/)![0]+"INSERT INTO anime_themes VALUES('a','s','ED',1,'集數','https://bgm.tv/subject/1');UPDATE rebuild_schema SET version=17;");
   const tables=(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]).map(x=>x.name);
   const before=tables.map(t=>db.prepare('SELECT * FROM "'+t+'"').all());
   migrateDatabase(db);expect(REBUILD_SCHEMA_VERSION).toBe(19);expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: REBUILD_SCHEMA_VERSION });expect(tables.map(t=>db.prepare('SELECT * FROM "'+t+'"').all())).toEqual(before);
   for(const role of ['character','image','soundtrack','other','insert'])db.prepare('INSERT INTO anime_themes VALUES(?,?,?,?,?,?)').run('a','s',role,1,'','https://bgm.tv/subject/1');
   expect(db.prepare('SELECT * FROM anime_song_skills').get()).toEqual({user_id:'u',song_id:'s',level:'yes',revision:2});expect(db.pragma('foreign_key_check')).toEqual([]);
   db.exec("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('request','u','completed','now','now')");
   expect(db.prepare('SELECT * FROM anime_song_skills').all()).toEqual([]);
  }finally{db.close();}
 });
});
