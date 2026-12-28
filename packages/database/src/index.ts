import Database from 'better-sqlite3';
import { schemaV20, assertPanelBlacklistSchema } from './schema-v20';
import { schemaV21, assertBlockedVisitsSchema } from './schema-v21';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { legacySchema } from './legacy-schema';
import { schemaV1 } from './schema-v1';
import { schemaV3 } from './schema-v3';
import { schemaV4 } from './schema-v4';
import { schemaV5 } from './schema-v5';
import { schemaV6 } from './schema-v6';
import { schemaV7 } from './schema-v7';
import { schemaV8 } from './schema-v8';
import { schemaV9 } from './schema-v9';
import { schemaV10 } from './schema-v10';
import { schemaV11 } from './schema-v11';
import { schemaV13 } from './schema-v13';
import { schemaV14 } from './schema-v14';
import { schemaV15 } from './schema-v15';
import { schemaV16, assertPlaylistSchema } from './schema-v16';
import { schemaV17, assertAnimeSchema } from './schema-v17';
import { schemaV18 } from './schema-v18';
import { schemaV19, assertPersonalSongsSchema } from './schema-v19';
import { seedWallpapers } from './wallpapers';
import { schemaV12 } from './schema-v12';
import { seedMusicShouts } from './music-shouts';
import { seedMusicFields } from './music-fields';
import {readMusicRetirements} from './music-retirements';

export type DB = Database.Database;
export const REBUILD_SCHEMA_VERSION = 21;
function migratePrivacy(db: DB) {
  // Rebuild only our own table. Child foreign keys retain the stable table name.
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(`CREATE TABLE music_profiles_next(id TEXT PRIMARY KEY,user_id TEXT UNIQUE REFERENCES users(id),revision INTEGER NOT NULL,updated_at TEXT NOT NULL,erased_at TEXT,
        CHECK(erased_at IS NULL OR user_id IS NULL));
        INSERT INTO music_profiles_next SELECT id,user_id,revision,updated_at,NULL FROM music_profiles;
        DROP TABLE music_profiles;
        ALTER TABLE music_profiles_next RENAME TO music_profiles;
        CREATE TABLE music_profile_receipts(user_id TEXT NOT NULL,request_key TEXT NOT NULL,profile_id TEXT NOT NULL REFERENCES music_profiles(id),
          PRIMARY KEY(user_id,request_key),FOREIGN KEY(user_id,request_key) REFERENCES request_results(user_id,request_key) ON DELETE CASCADE);
        INSERT INTO music_profile_receipts SELECT r.user_id,r.request_key,p.id FROM request_results r JOIN music_profiles p
          ON p.id=json_extract(CASE WHEN json_valid(r.response_json) THEN r.response_json ELSE '{}' END,'$.id');
        CREATE TABLE privacy_receipts(request_id TEXT PRIMARY KEY,secret_hash TEXT NOT NULL,signature TEXT NOT NULL,result_json TEXT NOT NULL);
        CREATE TABLE erasure_applied(request_id TEXT PRIMARY KEY);
        CREATE TABLE music_account_epochs(user_id TEXT PRIMARY KEY REFERENCES users(id),epoch INTEGER NOT NULL);
        DROP TRIGGER music_audit_no_delete;
        CREATE TRIGGER music_audit_no_delete BEFORE DELETE ON music_profile_audit
          WHEN NOT EXISTS(SELECT 1 FROM music_profiles WHERE id=OLD.profile_id AND erased_at IS NOT NULL)
          BEGIN SELECT RAISE(ABORT,'Music history is append-only'); END;
        UPDATE rebuild_schema SET version=2;`);
      if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Privacy migration foreign key check failed');
    }).immediate();
  } finally { db.pragma('foreign_keys = ON'); }
}
/** Recovery candidates require an offline review, including the Python bot. */
function assertUnscopedLineage(db: DB, requireActive:boolean) {
  // Unscoped services must never open an isolation candidate during the staged conversion.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get())
    throw new Error('Group isolation storage requires scoped services; unscoped runtime refused');
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rebuild_storage'").get()) {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rebuild_schema'").get() &&
      [14, 15, 16, 17, 18, 19, 20, REBUILD_SCHEMA_VERSION].includes((db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}|undefined)?.version ?? 0)) throw new Error('Missing storage lineage');
    return;
  }
  const storage = db.prepare('SELECT lineage_id,recovery_required FROM rebuild_storage WHERE id=1').get() as {lineage_id:string;recovery_required:number}|undefined;
  if (!storage || !/^[a-f0-9]{32}$/.test(storage.lineage_id)) throw new Error('Invalid storage lineage');
  if(![0,1].includes(storage.recovery_required))throw new Error('Invalid storage recovery state');
  if (requireActive&&storage.recovery_required !== 0) throw new Error('Recovery candidate requires offline review; service startup refused');
  if(requireActive)readMusicRetirements(db);
}
export function assertDatabaseUsable(db:DB){assertUnscopedLineage(db,true);}
/** Pure legacy erasure helpers may operate on offline candidates. They still
 * reject group storage; service construction always uses assertDatabaseUsable. */
export function assertUnscopedStorage(db:DB){assertUnscopedLineage(db,false);}
/** Upgrade an owned file or disposable memory image; never an arbitrary legacy DB. */
export function migrateDatabase(db: DB): DB {
  assertDatabaseUsable(db);
  const path = db.name;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
  // Never run replacement migrations on an arbitrary legacy/production DB.
  if (tables.length && !tables.some(t => t.name === 'rebuild_schema')) throw new Error('Refusing legacy database: use an explicit isolated migration copy');
  if (tables.length) {
    const versions = db.prepare('SELECT version,baseline FROM rebuild_schema').all() as { version: number; baseline: string }[];
    if (versions.length !== 1 || ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, REBUILD_SCHEMA_VERSION].includes(versions[0]?.version ?? 0) || versions[0]?.baseline !== '8da877857f163853c449474e168534e2e493121b') throw new Error('Unsupported rebuild schema');
  }
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('journal_mode = WAL');
  if (!tables.length) db.transaction(() => { db.exec(legacySchema); db.exec(schemaV1); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 1) migratePrivacy(db);
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 2) db.transaction(() => { db.exec(schemaV3); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Import migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 3) db.transaction(() => { db.exec(schemaV4); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Contact migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 4) db.transaction(() => { db.exec(schemaV5); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Claim migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 5) db.transaction(() => { db.exec(schemaV6); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Ownership migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 6) db.transaction(() => { db.exec(schemaV7); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('PIN migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 7) db.transaction(() => { db.exec(schemaV8); seedMusicFields(db); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Music field migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 8) db.transaction(() => { db.exec(schemaV9); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Bot baseline migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 9) db.transaction(() => { db.exec(schemaV10); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Music creation migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 10) db.transaction(() => { db.exec(schemaV11); seedMusicShouts(db); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Shout migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 11) db.transaction(() => { db.exec(schemaV12); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Catalog migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 12) db.transaction(() => { db.exec(schemaV13); if(path!==':memory:')seedWallpapers(db,dirname(path)+'/walls'); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Wallpaper migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 13) db.transaction(() => { db.exec(schemaV14); assertDatabaseUsable(db); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Storage lineage migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 14) db.transaction(() => { db.exec(schemaV15); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Consent migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 15) db.transaction(() => { if (db.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('activity_playlists','activity_songs','activity_song_replies','activity_songs_event','activity_playlist_account_erasure')").get()) { assertPlaylistSchema(db); db.exec('UPDATE rebuild_schema SET version=16'); } else db.exec(schemaV16); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Playlist migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 16) db.transaction(() => { if (db.prepare("SELECT 1 FROM sqlite_master WHERE name LIKE 'anime_%'").get()) { const retainedVersion = assertAnimeSchema(db); db.exec('UPDATE rebuild_schema SET version=' + retainedVersion); } else db.exec(schemaV17); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Anime migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 17) db.transaction(() => { const retainedVersion = assertAnimeSchema(db); if (retainedVersion === 17) db.exec(schemaV18); else db.exec('UPDATE rebuild_schema SET version=18'); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Anime music migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 18) db.transaction(() => { if (db.prepare("SELECT 1 FROM sqlite_master WHERE name LIKE 'personal_song%'").get()) { assertPersonalSongsSchema(db); db.exec('UPDATE rebuild_schema SET version=19'); } else db.exec(schemaV19); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Personal songs migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 19) db.transaction(() => { if (db.prepare("SELECT 1 FROM sqlite_master WHERE name LIKE 'panel_blacklist%'").get()) { assertPanelBlacklistSchema(db); db.exec('UPDATE rebuild_schema SET version=20'); } else db.exec(schemaV20); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Panel blacklist migration foreign key check failed'); }).immediate();
  if ((db.prepare('SELECT version FROM rebuild_schema').get() as { version: number }).version === 20) db.transaction(() => { if (db.prepare("SELECT 1 FROM sqlite_master WHERE name LIKE 'panel_blocked_visits%'").get()) { assertBlockedVisitsSchema(db); db.exec('UPDATE rebuild_schema SET version=21'); } else db.exec(schemaV21); if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Blocked visits migration foreign key check failed'); }).immediate();
  // The frozen export contains structure only; supply the legacy secure default.
  db.prepare('INSERT OR IGNORE INTO site_settings(id) VALUES(1)').run();
  return db;
}
export function openDatabase(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  try { return migrateDatabase(db); }
  catch (error) { db.close(); throw error; }
}

/** Runtime services never initialize, import or upgrade storage implicitly. */
export function openServiceDatabase(path:string):DB{
  const db=new Database(path,{fileMustExist:true});
  try{
    const versions=db.prepare('SELECT version,baseline FROM rebuild_schema').all() as {version:number;baseline:string}[];
    if(versions.length!==1||versions[0]?.version!==REBUILD_SCHEMA_VERSION||versions[0].baseline!=='8da877857f163853c449474e168534e2e493121b')throw Error('Storage requires explicit offline migration before service startup');
    assertDatabaseUsable(db);db.pragma('foreign_keys = ON');db.pragma('busy_timeout = 5000');db.pragma('journal_mode = WAL');return db;
  }catch(error){db.close();throw error;}
}

export { eraseLegacyProfile, detachLegacyAccount, retireLegacyProfileProofs } from './legacy-erasure';
export { legacyMusicFields, seedMusicFields, type StoredMusicFields } from './music-fields';
export { seedMusicShouts, removeMusicShout } from './music-shouts';
export { musicCreatedIds } from './music-creations';

export { seedWallpapers,wallpaperDigest,wallpaperFile } from './wallpapers';
export * from './bot-policy';
export * from './music-retirements';

export {musicSourceOrderSQL} from './music-source-order';
export * from './groups';
export * from './group-management';
export * from './group-original-login';
export * from './group-bot';
export * from './group-original-outbox';
export {originalOutboxIdentitySQL} from './group-original-outbox-schema';
export { migrateGroupIsolation, GroupMigrationInput } from './group-migration';
export { GROUP_SCHEMA_VERSION } from './group-schema';
export {openRuntimeStorage,RuntimeStorageSchemaError,type RuntimeStorage} from './runtime-storage';
export * from './activity-plans';
