/** Panel access restrictions do not alter membership, music or delivery data. */
import Database from 'better-sqlite3';
import type { DB } from './index';
export const panelBlacklistSchemaSQL = `
CREATE TABLE panel_blacklist(user_id TEXT PRIMARY KEY REFERENCES users(id),blocked INTEGER NOT NULL CHECK(blocked IN(0,1)),revision INTEGER NOT NULL CHECK(revision>0),updated_at TEXT NOT NULL);
CREATE TABLE panel_blacklist_history(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL REFERENCES users(id),actor_ref TEXT NOT NULL,blocked INTEGER NOT NULL CHECK(blocked IN(0,1)),revision INTEGER NOT NULL,created_at TEXT NOT NULL);
`;
export const schemaV20 = panelBlacklistSchemaSQL + 'UPDATE rebuild_schema SET version=20;';
export function assertPanelBlacklistSchema(db: DB) {
  const reference = new Database(':memory:');
  try {
    reference.exec('CREATE TABLE users(id TEXT PRIMARY KEY);' + panelBlacklistSchemaSQL);
    const query = "SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'panel_blacklist%' AND sql IS NOT NULL ORDER BY name";
    if (JSON.stringify(db.prepare(query).all()) !== JSON.stringify(reference.prepare(query).all())) throw Error('Retained panel blacklist schema differs; explicit offline review required');
  } finally { reference.close(); }
}
