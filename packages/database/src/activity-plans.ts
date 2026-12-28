import type {DB} from './index';
import {assertGroupSchema} from './groups';

// Additive, opt-in extension. Only an offline operator installs it. An API read
// or service startup must never migrate existing group storage.
export function hasActivityPlans(db:DB){
 const count=(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN ('activity_plans','activity_plan_answers','activity_plan_notices')").get() as {n:number}).n;
 if(count!==0&&count!==3)throw Error('Incomplete activity planning extension');
 return count===3;
}
/** Account tombstones remain shared owners, but never retain private replies.
 * Replay also handles older snapshots whose closure marker already exists. */
export function eraseActivityPlanAccount(db:DB,userId:string,stamp:string){
 if(!hasActivityPlans(db))return;
 db.prepare('DELETE FROM activity_plan_answers WHERE user_id=?').run(userId);
 db.prepare('DELETE FROM activity_plan_notices WHERE user_id=?').run(userId);
 db.prepare('UPDATE activity_plans SET closed_at=?,revision=revision+1 WHERE owner_id=? AND closed_at IS NULL AND event_id IS NULL').run(stamp,userId);
}
export function installActivityPlans(db:DB){
 assertGroupSchema(db);
 db.transaction(()=>{db.exec(`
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
  CREATE TRIGGER IF NOT EXISTS activity_plan_account_erasure AFTER INSERT ON privacy_requests BEGIN
   DELETE FROM activity_plan_answers WHERE user_id=NEW.user_id;
   DELETE FROM activity_plan_notices WHERE user_id=NEW.user_id;
   UPDATE activity_plans SET closed_at=NEW.created_at,revision=revision+1
    WHERE owner_id=NEW.user_id AND closed_at IS NULL AND event_id IS NULL;
  END;
  CREATE TRIGGER IF NOT EXISTS activity_plan_closed_owner_insert BEFORE INSERT ON activity_plans
   WHEN EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=NEW.owner_id)
   BEGIN SELECT RAISE(ABORT,'Account is closed'); END;
  CREATE TRIGGER IF NOT EXISTS activity_plan_closed_owner_update BEFORE UPDATE ON activity_plans
   WHEN NEW.closed_at IS NULL AND NEW.event_id IS NULL AND EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=NEW.owner_id)
   BEGIN SELECT RAISE(ABORT,'Account is closed'); END;
  ${['activity_plan_answers','activity_plan_notices'].flatMap(table=>['INSERT','UPDATE'].map(operation=>`
   CREATE TRIGGER IF NOT EXISTS ${table}_closed_account_${operation.toLowerCase()} BEFORE ${operation} ON ${table}
    WHEN EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=NEW.user_id)
    BEGIN SELECT RAISE(ABORT,'Account is closed'); END;`)).join('')}
 `);
 for(const row of db.prepare('SELECT user_id,created_at FROM privacy_requests').all() as {user_id:string;created_at:string}[])eraseActivityPlanAccount(db,row.user_id,row.created_at);
 }).immediate();
}
