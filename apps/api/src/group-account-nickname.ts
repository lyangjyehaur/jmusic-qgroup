import { optionalEffect } from './optional-effect';
import {z} from 'zod';
import {withGroupTransaction,readGroupAccountProfile,updateGroupNickname,type DB,type GroupContext} from '@qgroup/database';
import {groupActivityPeopleSnapshot} from './group-activity-arrangements';
import {readGroupEvent} from './group-activities-repository';
export function saveGroupRosterNickname(db:DB,context:GroupContext,nickname:string,now:()=>Date,enabledDefault=false,hookError:(id:string)=>void=()=>{},forceRevision=false){
 return withGroupTransaction(db,context,()=>{const before=readGroupAccountProfile(db,context);if(nickname===before.nickname&&!forceRevision)return before;
  const affected=db.prepare("SELECT DISTINCT event_id FROM attendees WHERE group_id=? AND (user_id=? OR manager_id=?) AND status!='withdrawn' ORDER BY event_id").all(context.groupId,context.actorId,context.actorId) as {event_id:string}[];
  const snapshots=affected.map(row=>({id:row.event_id,before:groupActivityPeopleSnapshot(db,context,row.event_id)})),time=now(),stamp=time.toISOString();
  const result=updateGroupNickname(db,context,{nickname,revision:before.revision},time);
  for(const event of snapshots){const after=groupActivityPeopleSnapshot(db,context,event.id),changed=[...new Set([...event.before.keys(),...after.keys()])].sort().filter(id=>JSON.stringify(event.before.get(id))!==JSON.stringify(after.get(id)));if(!changed.length)continue;
   const prior={participants:changed.filter(id=>event.before.has(id)).map(id=>event.before.get(id))},current={participants:changed.filter(id=>after.has(id)).map(id=>after.get(id))};
   db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(context.groupId,event.id);const revision=readGroupEvent(db,context,event.id).revision;
   db.prepare("INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,'nickname_changed',?,?,'',?)").run(context.groupId,event.id,revision,context.actorId,before.nickname,JSON.stringify(prior),JSON.stringify(current),stamp);
   optionalEffect(db,()=>{const row=db.prepare('SELECT config_json FROM bot_settings WHERE group_id=? AND id=1').get(context.groupId) as {config_json:string}|undefined;if(!row)return;const policy=z.object({enabled:z.boolean().optional()}).parse(JSON.parse(row.config_json));if(!(policy.enabled??enabledDefault))return;
    const value=readGroupEvent(db,context,event.id);if(value.visibility!=='public'||value.lifecycle==='draft'||value.status==='deleted'||!value.bot_enabled)db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE group_id=? AND event_id=? AND channel='group' AND status='pending'").run(context.groupId,event.id);
   },()=>{hookError(event.id);});
  }return result;
 },true);
}
