/** Event playlists are additive; no roster, music preference or outbox changes. */
export const schemaV16 = `
CREATE TABLE activity_playlists(event_id TEXT PRIMARY KEY REFERENCES events(id),enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN(0,1)),revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE activity_songs(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),title TEXT NOT NULL,artist TEXT NOT NULL,version TEXT NOT NULL,source_id TEXT,duration_ms INTEGER,status TEXT NOT NULL CHECK(status IN('selected','proposed','removed')),position INTEGER NOT NULL,submitted_by TEXT REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX activity_songs_event ON activity_songs(event_id,status,position);
CREATE TABLE activity_song_replies(song_id TEXT NOT NULL REFERENCES activity_songs(id) ON DELETE CASCADE,attendee_id TEXT NOT NULL REFERENCES attendees(id) ON DELETE CASCADE,level TEXT NOT NULL CHECK(level IN('unknown','yes','partial','no')),wants INTEGER NOT NULL CHECK(wants IN(0,1)),revision INTEGER NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(song_id,attendee_id));
CREATE TRIGGER activity_playlist_account_erasure AFTER INSERT ON privacy_requests BEGIN
  DELETE FROM activity_song_replies WHERE attendee_id IN(SELECT id FROM attendees WHERE user_id=NEW.user_id OR (user_id IS NULL AND manager_id=NEW.user_id));
  UPDATE activity_songs SET submitted_by=NULL WHERE submitted_by=NEW.user_id;
END;
UPDATE rebuild_schema SET version=16;
`;
