import Database from 'better-sqlite3';

/** Private repertoire is independent of event songs, anime marks and delivery work. */
export const personalSongsSchemaSQL = `
CREATE TABLE personal_song_libraries(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0));
CREATE TABLE personal_songs(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES personal_song_libraries(user_id) ON DELETE CASCADE,title TEXT NOT NULL,artist TEXT NOT NULL,version TEXT NOT NULL,source_id TEXT,duration_ms INTEGER,match_key TEXT NOT NULL,level TEXT NOT NULL CHECK(level IN('yes','partial')),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(user_id,match_key));
CREATE INDEX personal_songs_user ON personal_songs(user_id,created_at,id);
CREATE TRIGGER personal_songs_account_erasure AFTER INSERT ON privacy_requests BEGIN
  DELETE FROM personal_song_libraries WHERE user_id=NEW.user_id;
END;
`;
export const schemaV19 = personalSongsSchemaSQL + 'UPDATE rebuild_schema SET version=19;';

/** Rollback markers may retain data; never replace a mismatched retained table. */
export function assertPersonalSongsSchema(db: import('./index').DB) {
  const reference = new Database(':memory:');
  try {
    reference.exec('CREATE TABLE users(id TEXT PRIMARY KEY);CREATE TABLE privacy_requests(user_id TEXT);');
    reference.exec(personalSongsSchemaSQL);
    const query = "SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'personal_song%' AND sql IS NOT NULL ORDER BY name";
    if (JSON.stringify(db.prepare(query).all()) !== JSON.stringify(reference.prepare(query).all())) {
      throw Error('Retained personal songs schema differs; explicit offline review required');
    }
  } finally { reference.close(); }
}
