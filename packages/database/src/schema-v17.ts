import Database from 'better-sqlite3';
import { schemaV18 } from './schema-v18';

/** Anime preferences are account-owned. Existing music ranking and outbox contracts stay separate. */
export const animeSchemaSQL = `
CREATE TABLE anime_entries(id TEXT PRIMARY KEY,source_id INTEGER UNIQUE,identity_key TEXT NOT NULL UNIQUE,title TEXT NOT NULL,original_title TEXT NOT NULL,aliases_json TEXT NOT NULL,air_date TEXT NOT NULL,format TEXT NOT NULL,episodes INTEGER,summary TEXT NOT NULL,poster_url TEXT,creator_id TEXT REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
CREATE TABLE anime_related(entry_id TEXT NOT NULL REFERENCES anime_entries(id) ON DELETE CASCADE,source_id INTEGER NOT NULL,title TEXT NOT NULL,relation TEXT NOT NULL,PRIMARY KEY(entry_id,source_id));
CREATE TABLE anime_songs(id TEXT PRIMARY KEY,identity_key TEXT NOT NULL UNIQUE,title TEXT NOT NULL,artist TEXT NOT NULL,version TEXT NOT NULL,music_entry_id TEXT REFERENCES music_entries(id) ON DELETE SET NULL);
CREATE TABLE anime_themes(entry_id TEXT NOT NULL REFERENCES anime_entries(id) ON DELETE CASCADE,song_id TEXT NOT NULL REFERENCES anime_songs(id),role TEXT NOT NULL CHECK(role IN('OP','ED','insert')),sequence INTEGER NOT NULL,note TEXT NOT NULL,source_url TEXT NOT NULL,PRIMARY KEY(entry_id,song_id,role,sequence));
CREATE TABLE anime_preferences(user_id TEXT NOT NULL REFERENCES users(id),entry_id TEXT NOT NULL REFERENCES anime_entries(id),status TEXT NOT NULL CHECK(status IN('unknown','planned','watching','completed','paused','dropped')),liking INTEGER NOT NULL CHECK(liking BETWEEN 0 AND 3),progress INTEGER,revision INTEGER NOT NULL,PRIMARY KEY(user_id,entry_id));
CREATE TABLE anime_song_skills(user_id TEXT NOT NULL REFERENCES users(id),song_id TEXT NOT NULL REFERENCES anime_songs(id),level TEXT NOT NULL CHECK(level IN('unknown','yes','partial','no')),revision INTEGER NOT NULL,PRIMARY KEY(user_id,song_id));
CREATE TABLE anime_sharing(user_id TEXT PRIMARY KEY REFERENCES users(id),shared INTEGER NOT NULL CHECK(shared IN(0,1)),revision INTEGER NOT NULL);
CREATE TRIGGER anime_account_erasure AFTER INSERT ON privacy_requests BEGIN
  DELETE FROM anime_preferences WHERE user_id=NEW.user_id;
  DELETE FROM anime_song_skills WHERE user_id=NEW.user_id;
  DELETE FROM anime_sharing WHERE user_id=NEW.user_id;
  UPDATE anime_entries SET creator_id=NULL WHERE creator_id=NEW.user_id;
END;
`;
export const schemaV17 = animeSchemaSQL + 'UPDATE rebuild_schema SET version=17;';

/** A rollback may retain v17 tables. Resume only the exact reviewed schema. */
export function assertAnimeSchema(db: import('./index').DB) {
  const reference = new Database(':memory:');
  try {
    reference.exec("CREATE TABLE users(id TEXT PRIMARY KEY);CREATE TABLE music_entries(id TEXT PRIMARY KEY);CREATE TABLE privacy_requests(user_id TEXT);");
    reference.exec(animeSchemaSQL);
    const expected = reference.prepare("SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'anime_%' AND sql IS NOT NULL ORDER BY name").all();
    const actual = db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'anime_%' AND sql IS NOT NULL ORDER BY name").all();
    if (JSON.stringify(actual) === JSON.stringify(expected)) return 17;
    reference.exec('CREATE TABLE rebuild_schema(version INTEGER);' + schemaV18);
    const expanded = reference.prepare("SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'anime_%' AND sql IS NOT NULL ORDER BY name").all();
    if (JSON.stringify(actual) === JSON.stringify(expanded)) return 18;
    throw Error('Retained anime schema differs; explicit offline review required');
  } finally { reference.close(); }
}
