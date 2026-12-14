import Database from 'better-sqlite3';
import type { DB } from './index';

export const blockedVisitsSchemaSQL = `
CREATE TABLE panel_blocked_visits(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  minute TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN('denied','status','login','page')),method TEXT NOT NULL CHECK(length(method)<=16),
  path TEXT NOT NULL CHECK(length(path)<=256),address TEXT NOT NULL CHECK(length(address)<=64),
  first_at TEXT NOT NULL,last_at TEXT NOT NULL,count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 1000000000),
  UNIQUE(user_id,minute,kind,method,path,address));
CREATE INDEX panel_blocked_visits_user ON panel_blocked_visits(user_id,id DESC);
CREATE INDEX panel_blocked_visits_time ON panel_blocked_visits(last_at);
CREATE TRIGGER panel_blocked_visits_erasure AFTER INSERT ON privacy_requests
  BEGIN DELETE FROM panel_blocked_visits WHERE user_id=NEW.user_id; END;
`;
export const schemaV21 = blockedVisitsSchemaSQL + 'UPDATE rebuild_schema SET version=21;';
export function assertBlockedVisitsSchema(db: DB) {
  const reference = new Database(':memory:');
  try {
    reference.exec('CREATE TABLE users(id TEXT PRIMARY KEY);CREATE TABLE privacy_requests(user_id TEXT);' + blockedVisitsSchemaSQL);
    const query = "SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'panel_blocked_visits%' AND sql IS NOT NULL ORDER BY name";
    if (JSON.stringify(db.prepare(query).all()) !== JSON.stringify(reference.prepare(query).all())) throw Error('Retained blocked visits schema differs; explicit offline review required');
  } finally { reference.close(); }
}
