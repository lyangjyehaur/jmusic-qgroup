import type {DB} from '@qgroup/database';
import type {DispatchConfig} from './dispatch-types';
import {originalMaintenanceGroup} from './maintenance-original';

/** Original dispatch retains the platform-keyed observations. Mirror them into
 * the original administration namespace within the same guarded writer; no
 * binding, group, policy or delivery authority is created here. */
export function mirrorOriginalDispatchObservation(db:DB,config:Pick<DispatchConfig,'appId'|'group'>,
 platformGroup:string,event:string,reason:string|undefined,stamp:string) {
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get())return;
 const original=originalMaintenanceGroup(db,config);
 if(!db.inTransaction||!original)throw Error('Original dispatch transaction required');
 if(event){
  db.prepare(`INSERT INTO group_bot_observations(group_id,platform_group_id,first_seen,last_seen,last_event,membership)
   SELECT ?,group_id,first_seen,last_seen,last_event,membership FROM bot_groups WHERE group_id=?
   ON CONFLICT(group_id,platform_group_id) DO UPDATE SET first_seen=excluded.first_seen,
   last_seen=excluded.last_seen,last_event=excluded.last_event,membership=excluded.membership`).run(original,platformGroup);
  db.prepare(`DELETE FROM group_bot_observations WHERE group_id=? AND platform_group_id NOT IN
   (SELECT group_id FROM bot_groups ORDER BY last_seen DESC LIMIT 500)`).run(original);
 }
 if(reason&&['group_not_allowed','replies_disabled','dry_run','bot_author','duplicate'].includes(reason)){
  db.prepare('INSERT INTO group_bot_ignore_history(group_id,platform_group_id,reason,created_at) VALUES(?,?,?,?)')
   .run(original,platformGroup,reason,stamp);
  db.prepare(`DELETE FROM group_bot_ignore_history WHERE group_id=? AND id NOT IN
   (SELECT id FROM group_bot_ignore_history WHERE group_id=? ORDER BY id DESC LIMIT 100)`).run(original,original);
 }
}
