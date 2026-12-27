import type {DB} from './index';
import {assertGroupSchema} from './groups';

// Additive, opt-in extension. Only an offline operator installs it. An API read
// or service startup must never migrate existing group storage.
export function hasActivityPlans(db:DB){
 return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='activity_plans'").get();
}
export function installActivityPlans(db:DB){
 assertGroupSchema(db);
 db.transaction(()=>db.exec(`
  CREATE TABLE IF NOT EXISTS activity_plans(
   group_id TEXT NOT NULL REFERENCES groups(id), id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL REFERENCES users(id),
   created_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, current_json TEXT NOT NULL CHECK(json_valid(current_json)),
   previous_json TEXT CHECK(json_valid(previous_json)), closed_at TEXT, event_id TEXT CHECK(event_id IS NULL OR event_id=id),
   PRIMARY KEY(group_id,id), FOREIGN KEY(group_id,event_id) REFERENCES events(group_id,id));
  CREATE INDEX IF NOT EXISTS activity_plan_feed ON activity_plans(group_id,event_id,created_at,id);
  CREATE TABLE IF NOT EXISTS activity_plan_answers(
   group_id TEXT NOT NULL, plan_id TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('interest','poll')),
   user_id TEXT NOT NULL REFERENCES users(id), ballot INTEGER NOT NULL, choices TEXT CHECK(json_valid(choices) OR choices IS NULL),
   updated_at TEXT NOT NULL, PRIMARY KEY(group_id,plan_id,mode,user_id),
   FOREIGN KEY(group_id,plan_id) REFERENCES activity_plans(group_id,id));
  CREATE TABLE IF NOT EXISTS activity_plan_notices(
   group_id TEXT NOT NULL, plan_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
   id INTEGER NOT NULL UNIQUE, message TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT,
   PRIMARY KEY(group_id,plan_id,user_id), FOREIGN KEY(group_id,plan_id) REFERENCES activity_plans(group_id,id));
 `)).immediate();
}
