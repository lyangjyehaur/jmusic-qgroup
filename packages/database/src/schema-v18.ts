/** Expand music uses without changing song identity, personal marks or delivery data. */
export const schemaV18 = `
CREATE TABLE anime_themes_next(entry_id TEXT NOT NULL REFERENCES anime_entries(id) ON DELETE CASCADE,song_id TEXT NOT NULL REFERENCES anime_songs(id),role TEXT NOT NULL CHECK(role IN('OP','ED','insert','character','image','soundtrack','other')),sequence INTEGER NOT NULL,note TEXT NOT NULL,source_url TEXT NOT NULL,PRIMARY KEY(entry_id,song_id,role,sequence));
INSERT INTO anime_themes_next SELECT * FROM anime_themes;
DROP TABLE anime_themes;
ALTER TABLE anime_themes_next RENAME TO anime_themes;
CREATE TABLE anime_poster_assets(digest TEXT PRIMARY KEY,size INTEGER NOT NULL,mime TEXT NOT NULL CHECK(mime IN('image/jpeg','image/png','image/webp')));
CREATE TABLE anime_poster_sources(source_url TEXT PRIMARY KEY,digest TEXT NOT NULL REFERENCES anime_poster_assets(digest));
UPDATE rebuild_schema SET version=18;
`;
