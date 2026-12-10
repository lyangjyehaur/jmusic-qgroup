import type {FastifyRequest} from 'fastify';
import {BOT_KINDS,type BotPolicy} from '@qgroup/contracts';
import {composeBotGroupStatus,type DB,type BotGroupObservation} from '@qgroup/database';
import {defaultBotPolicy,validateBotPolicy,botBroadcastTarget,botLocalTime} from '@qgroup/domain';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {activityReminderKinds,activityReminderPlan,activityBotPayload,composeActivityBotMessage,rosterKinds,formatActivityBotRoster} from './activity-bot-message';
import {botActivityURL,botShareable,type ActivityBotDefaults} from './activity-bot';
import {legacyStamp,type EventRow} from './activity-arrangements';
import {hash} from './security';

/** Original policy storage is not the explicit-group disabled recovery projection.
 * Its provenance selects one namespace; it never creates a QQ binding or a sender. */
export function originalBotStorage(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,defaults:ActivityBotDefaults={}){
 const group=()=>originalAdministrationGroup(db,binding,request);
 function policy(){
  const row=db.prepare('SELECT revision,config_json,updated_at FROM bot_settings WHERE group_id=? AND id=1').get(group()) as {revision:number;config_json:string;updated_at:string};
  const raw:unknown=JSON.parse(row.config_json);if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Bot policy document invalid');
  const config=validateBotPolicy({...defaultBotPolicy({enabled:defaults.enabled??false,schedule_enabled:defaults.scheduleEnabled??true,
   ...(defaults.broadcastKinds?{broadcast_kinds:defaults.broadcastKinds.filter((kind):kind is keyof typeof BOT_KINDS=>Object.hasOwn(BOT_KINDS,kind))}:{})}),...raw});
  return {revision:row.revision,config,updated_at:row.updated_at};
 }
 function deployment(){return (db.prepare('SELECT deployment_group FROM group_bot_runtime WHERE group_id=?').get(group()) as {deployment_group:string}|undefined)?.deployment_group||'';}
 function status(config:BotPolicy){
  const id=group(),observations=db.prepare('SELECT platform_group_id AS group_id,first_seen,last_seen,last_event,membership FROM group_bot_observations WHERE group_id=? ORDER BY last_seen DESC LIMIT 200').all(id) as BotGroupObservation[],
   ignores=db.prepare('SELECT platform_group_id AS group_id,reason,created_at FROM group_bot_ignore_history WHERE group_id=? ORDER BY id DESC LIMIT 20').all(id);
  return composeBotGroupStatus(config,deployment(),observations,ignores);
 }
 function schedule(eventId:string,now:()=>Date){
  if(!db.inTransaction)throw Error('Original bot schedule requires the authorized writer transaction');
  const id=group(),event=db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(id,eventId) as EventRow|undefined;
  if(!event)throw Error('Original bot activity is outside its namespace');
  const state=policy();
  for(const kind of activityReminderKinds){
   const plan=activityReminderPlan(event,kind,state.config);let retained=false;
   const rows=db.prepare('SELECT id,payload_json,status,last_error,simulated_at FROM bot_outbox WHERE group_id=? AND event_id=? AND kind=?').all(id,eventId,kind) as {id:number;payload_json:string;status:string;last_error:string;simulated_at:string|null}[];
   for(const row of rows){let key:unknown=null;try{key=JSON.parse(row.payload_json)?._schedule_key;}catch{/* Preserve the original malformed-work invalidation. */}
    if((!plan||key!==plan.key)&&['pending','sending'].includes(row.status))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='安排或群同步设置已变更，旧提醒作废' WHERE group_id=? AND id=?").run(id,row.id);
    else if(plan&&key===plan.key&&(row.status!=='skipped'||row.last_error==='dry-run'||row.simulated_at))retained=true;
   }
   if(!plan||Date.parse(plan.due)<=now().getTime()||retained||!state.config.enabled||!state.config.broadcast_kinds.includes(kind)||!botShareable(event))continue;
   const target=state.config.groups===null?'':state.config.groups.find(g=>g.broadcast)?.id;if(target===undefined)continue;
   const counts=db.prepare("SELECT COALESCE(SUM(status='confirmed'),0) AS confirmed,COALESCE(SUM(status='waiting'),0) AS waiting,COALESCE(SUM(confirmation_state='pending' AND status IN ('confirmed','waiting','tentative')),0) AS pending FROM attendees WHERE group_id=? AND event_id=?").get(id,eventId) as {confirmed:number;waiting:number;pending:number};
   let previousStartsAt='';try{const row=db.prepare('SELECT snapshot_json FROM event_conditions WHERE group_id=? AND event_id=? AND version<? ORDER BY version DESC LIMIT 1').get(id,eventId,event.conditions_version) as {snapshot_json:string}|undefined;const previous=row?JSON.parse(row.snapshot_json):null;previousStartsAt=previous?.starts_at?botLocalTime(previous.starts_at,event.timezone):'';}catch{/* Optional old history never breaks composition. */}
   // Closed accounts have no group profile. Retain only their existing tombstone
   // name for this original roster; unrelated active accounts never supply a name.
   const people=rosterKinds.has(kind)?db.prepare(`SELECT a.id,COALESCE(u.nickname,closed.nickname,a.name) AS nickname,a.status FROM attendees a
    LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id
    LEFT JOIN users closed ON closed.id=a.user_id AND EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=closed.id)
    LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
    WHERE a.group_id=? AND a.event_id=? AND a.status IN ('confirmed','waiting') ORDER BY p.seq,a.seq`).all(id,eventId) as {id:string;nickname:string;status:string}[]:[];
   const planned=composeActivityBotMessage(event,kind,state.config,now(),{counts,settlement:null,settlementVersion:0,previousStartsAt,roster:rosterKinds.has(kind)?formatActivityBotRoster(people):[]},action=>botActivityURL(eventId,action,defaults));
   if(!planned)continue;
   const payload=activityBotPayload(event,planned,{dueAt:plan.due,scheduleKey:plan.key,factKey:'schedule:'+plan.key+':revision:'+event.revision+':config:'+state.revision},defaults.keyboard),
    dedupe=hash(kind+'\ngroup\n'+target+'\n\n'+'schedule:'+plan.key+':revision:'+event.revision+':config:'+state.revision).slice(0,32);
   // Retain the original pending intent bytes. Adoption by a verified sender is
   // a separate, still-blocked cutover step; no transport runs in this registrar.
   db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'group',?,?,?,'pending',?,NULL,NULL)").run(id,eventId,kind,dedupe,target,JSON.stringify(payload),plan.due,legacyStamp(now()));
  }
 }
 return {group,policy,status,schedule,target:(config:BotPolicy)=>botBroadcastTarget(config,deployment())};
}
