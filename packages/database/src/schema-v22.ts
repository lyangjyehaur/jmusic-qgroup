import Database from 'better-sqlite3';
import type { DB } from './index';

export const groupAccessSchemaSQL = `
CREATE TABLE group_access_sources(source_id TEXT PRIMARY KEY,sequence INTEGER NOT NULL,updated_at TEXT NOT NULL,online INTEGER NOT NULL,gap INTEGER NOT NULL);
CREATE TABLE group_access_events(source_id TEXT NOT NULL,sequence INTEGER NOT NULL,group_ref TEXT NOT NULL,kind TEXT NOT NULL,event_at TEXT NOT NULL,member_ref TEXT NOT NULL,payload_hash TEXT NOT NULL,PRIMARY KEY(source_id,sequence));
CREATE TABLE group_access_members(group_ref TEXT NOT NULL,member_ref TEXT NOT NULL,present INTEGER NOT NULL,confirmed_at TEXT NOT NULL,event_at TEXT NOT NULL,PRIMARY KEY(group_ref,member_ref));
CREATE TABLE group_access_bindings(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,group_ref TEXT NOT NULL,member_ref TEXT NOT NULL,qq_tail TEXT NOT NULL,bound_at TEXT NOT NULL,revoked INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,group_ref),UNIQUE(group_ref,member_ref));
CREATE TABLE group_access_challenges(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,group_ref TEXT NOT NULL,code_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,member_ref TEXT,qq_tail TEXT,status TEXT NOT NULL);
CREATE TABLE group_access_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,group_ref TEXT NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE group_access_visits(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,subject TEXT NOT NULL,minute TEXT NOT NULL,kind TEXT NOT NULL,method TEXT NOT NULL,path TEXT NOT NULL,address TEXT NOT NULL,reason TEXT NOT NULL,first_at TEXT NOT NULL,last_at TEXT NOT NULL,count INTEGER NOT NULL,UNIQUE(subject,minute,kind,method,path,address,reason));
CREATE INDEX group_access_visits_time ON group_access_visits(last_at,id);
CREATE TABLE group_access_visit_index(id INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT NOT NULL,source_id INTEGER NOT NULL,UNIQUE(source,source_id));
INSERT INTO group_access_visit_index(id,source,source_id) SELECT id,'blacklist',id FROM panel_blocked_visits ORDER BY id;
CREATE TRIGGER group_access_blacklist_index AFTER INSERT ON panel_blocked_visits BEGIN INSERT INTO group_access_visit_index(source,source_id) VALUES('blacklist',NEW.id); END;
CREATE TRIGGER group_access_visit_index_insert AFTER INSERT ON group_access_visits BEGIN INSERT INTO group_access_visit_index(source,source_id) VALUES('group',NEW.id); END;
CREATE TRIGGER group_access_blacklist_index_delete AFTER DELETE ON panel_blocked_visits BEGIN DELETE FROM group_access_visit_index WHERE source='blacklist' AND source_id=OLD.id; END;
CREATE TRIGGER group_access_visit_index_delete AFTER DELETE ON group_access_visits BEGIN DELETE FROM group_access_visit_index WHERE source='group' AND source_id=OLD.id; END;
CREATE TRIGGER group_access_erasure AFTER INSERT ON privacy_requests BEGIN
 DELETE FROM group_access_members WHERE (group_ref,member_ref) IN (SELECT group_ref,member_ref FROM group_access_bindings WHERE user_id=NEW.user_id UNION SELECT c.group_ref,c.member_ref FROM group_access_challenges c WHERE c.user_id=NEW.user_id AND c.member_ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM group_access_bindings b WHERE b.group_ref=c.group_ref AND b.member_ref=c.member_ref AND b.user_id!=NEW.user_id));
 UPDATE group_access_events SET member_ref='' WHERE (group_ref,member_ref) IN (SELECT group_ref,member_ref FROM group_access_bindings WHERE user_id=NEW.user_id UNION SELECT c.group_ref,c.member_ref FROM group_access_challenges c WHERE c.user_id=NEW.user_id AND c.member_ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM group_access_bindings b WHERE b.group_ref=c.group_ref AND b.member_ref=c.member_ref AND b.user_id!=NEW.user_id));
 DELETE FROM group_access_challenges WHERE user_id=NEW.user_id;
 DELETE FROM group_access_bindings WHERE user_id=NEW.user_id;
 DELETE FROM group_access_audit WHERE user_id=NEW.user_id;
 UPDATE group_access_audit SET actor='anonymous' WHERE actor='account:'||NEW.user_id;
 DELETE FROM group_access_visits WHERE user_id=NEW.user_id;
END;
`;
export const schemaV22 = groupAccessSchemaSQL + 'UPDATE rebuild_schema SET version=22;';
export function assertGroupAccessSchema(db: DB) {
  const reference = new Database(':memory:');
  try {
    reference.exec('CREATE TABLE users(id TEXT PRIMARY KEY);CREATE TABLE privacy_requests(user_id TEXT);CREATE TABLE panel_blocked_visits(id INTEGER PRIMARY KEY);' + groupAccessSchemaSQL);
    const sql = "SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'group_access_%' AND sql IS NOT NULL ORDER BY name";
    if (JSON.stringify(db.prepare(sql).all()) !== JSON.stringify(reference.prepare(sql).all())) throw Error('Group access schema differs; explicit offline review required');
  } finally { reference.close(); }
}
