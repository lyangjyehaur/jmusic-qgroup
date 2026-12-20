import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {botLocalTime} from '@qgroup/domain';
import {StoredSettlementSnapshot} from '@qgroup/contracts';
import {activityBotPayload,activityReminderPlan,activityPersonalText,botShareable,composeActivityBotMessage,formatActivityBotRoster,rosterKinds,type ActivityBotKind,type ActivityBotRosterOptions,type ActivityPrivateKind,type ActivityBotEnqueueOptions} from './activity-bot-message';
import {botActivityURL,type ActivityBotDefaults} from './activity-bot';
import {legacyStamp,type EventRow} from './activity-arrangements';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent} from './group-original-activity-access';
import {originalActivityBotPolicy} from './group-original-activity-bot';
import {hash} from './security';
import {storedFinance} from './finance-context';

type Kind=ActivityBotKind;
/** Original patch authorization is performed by its registrar. Every fact and
 * queue write stays in that private namespace, without adding membership rights. */
export function createOriginalActivityPatchBot(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,now:()=>Date,defaults:ActivityBotDefaults){
 const groupId=originalAdministrationGroup(db,binding,request);
 const bound=()=>{if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original patch bot namespace changed');};
 const policy=()=>{bound();return originalActivityBotPolicy(db,binding,request,defaults);};
 const event=(id:string)=>originalActivityAccessEvent(db,binding,request,id)!;
 const settlementVersion=(id:string)=>{bound();return (db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(groupId,id) as {version:number}).version;};
 const settlementDetail=(id:string)=>{bound();const row=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(groupId,id,settlementVersion(id)) as {snapshot_json:string}|undefined;return row?storedFinance(StoredSettlementSnapshot,row.snapshot_json):null;};
 function roster(current:EventRow,options:ActivityBotRosterOptions={}){
  bound();if(current.visibility!=='public'||current.lifecycle==='draft'||current.status==='deleted')return [];
  const groups=options.groups??[['confirmed','正式报名'],['waiting','候补']];
  const people=db.prepare(`SELECT a.id,COALESCE(u.nickname,a.name) AS nickname,a.status FROM attendees a
   LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
   WHERE a.group_id=? AND a.event_id=? AND a.status IN (${groups.map(()=>'?').join(',')}) ORDER BY p.seq,a.seq`)
   .all(groupId,current.id,...groups.map(([status])=>status)) as {id:string;nickname:string;status:string}[];
  return formatActivityBotRoster(people,options);
 }
 function build(current:EventRow,kind:Kind,config:ReturnType<typeof policy>['config'],attendeeIds?:string[]){
  bound();if(!botShareable(current))return null;
  let previousStartsAt='';
  try{const row=db.prepare('SELECT snapshot_json FROM event_conditions WHERE group_id=? AND event_id=? AND version<? ORDER BY version DESC LIMIT 1').get(groupId,current.id,current.conditions_version) as {snapshot_json:string}|undefined;
   const prior=row?JSON.parse(row.snapshot_json):null;previousStartsAt=prior?.starts_at?botLocalTime(prior.starts_at,current.timezone):'';
  }catch{/* Original optional history never blocks message composition. */}
  const counts=db.prepare(`SELECT COALESCE(SUM(status='confirmed'),0) AS confirmed,COALESCE(SUM(status='waiting'),0) AS waiting,
   COALESCE(SUM(confirmation_state='pending' AND status IN ('confirmed','waiting','tentative')),0) AS pending
   FROM attendees WHERE group_id=? AND event_id=?`).get(groupId,current.id) as {confirmed:number;waiting:number;pending:number};
  return composeActivityBotMessage(current,kind,config,now(),{counts,previousStartsAt,settlement:kind==='settlement_updated'?settlementDetail(current.id):null,settlementVersion:kind==='settlement_updated'?settlementVersion(current.id):0,
   roster:rosterKinds.has(kind)?roster(current):[],...(attendeeIds?.length?{changedRoster:roster(current,kind==='registration_changed'?{ids:new Set(attendeeIds),groups:[['withdrawn','本次退出'],['confirmed','递补为正式']]}:{ids:new Set(attendeeIds),prefix:'本次'})}:{})},action=>botActivityURL(current.id,action,defaults));
 }
 function enqueue(current:EventRow,kind:Kind,planned:NonNullable<ReturnType<typeof build>>,config:ReturnType<typeof policy>['config'],options:ActivityBotEnqueueOptions){
  bound();if(!config.enabled||!config.broadcast_kinds.includes(kind)||!botShareable(current))return false;
  const target=config.groups===null?'':config.groups.find(group=>group.broadcast)?.id;if(target===undefined)return false;
  if(db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id!=? AND platform_group_id=?').get(groupId,target))throw Error('Original bot destination belongs to another group');
  const payload=activityBotPayload(current,planned,options,defaults.keyboard),dedupe=hash(kind+'\ngroup\n'+target+'\n\n'+options.factKey).slice(0,32);
  return db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'group',?,?,?,'pending',?,NULL,NULL)")
   .run(groupId,current.id,kind,dedupe,target,JSON.stringify(payload),options.dueAt??null,legacyStamp(now())).changes>0;
 }
 function schedule(current:EventRow){
  const state=policy();
  for(const kind of ['deadline_reminder','estimated_over_reminder'] as const){const plan=activityReminderPlan(current,kind,state.config);let retained=false;
   const rows=db.prepare('SELECT id,payload_json,status,last_error,simulated_at FROM bot_outbox WHERE group_id=? AND event_id=? AND kind=?').all(groupId,current.id,kind) as {id:number;payload_json:string;status:string;last_error:string;simulated_at:string|null}[];
   for(const row of rows){let key:unknown=null;try{key=JSON.parse(row.payload_json)?._schedule_key;}catch{/* Obsolete malformed work is skipped. */}
    if((!plan||key!==plan.key)&&['pending','sending'].includes(row.status))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='安排或群同步设置已变更，旧提醒作废' WHERE group_id=? AND id=?").run(groupId,row.id);
    else if(plan&&key===plan.key&&(row.status!=='skipped'||row.last_error==='dry-run'||row.simulated_at))retained=true;
   }
   if(plan&&Date.parse(plan.due)>now().getTime()&&!retained){const planned=build(current,kind,state.config);if(planned)enqueue(current,kind,planned,state.config,{dueAt:plan.due,scheduleKey:plan.key,factKey:'schedule:'+plan.key+':revision:'+current.revision+':config:'+state.revision});}
  }
 }
 function broadcast(current:EventRow,kind:Kind,attendeeIds?:string[]){const state=policy();if(!state.config.enabled)return false;const planned=build(current,kind,state.config,attendeeIds);if(!planned)return false;
  const created=enqueue(current,kind,planned,state.config,{factKey:kind==='conditions_changed'?String(current.conditions_version):kind==='settlement_updated'?String(settlementVersion(current.id)):'revision:'+current.revision,...(kind==='settlement_updated'?{settlementVersion:settlementVersion(current.id)}:{})});
  if(kind==='settlement_updated'){const invoice=settlementDetail(current.id),version=settlementVersion(current.id);if(invoice?.group_notice)for(const image of invoice.payment_codes)enqueue(current,kind,planned,state.config,{factKey:version+':image:'+image.kind,settlementVersion:version,image});}
  if(created&&kind==='activity_published')schedule(current);return created;
 }
 function skipClosed(current:EventRow){if(!botShareable(current))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE group_id=? AND event_id=? AND channel='group' AND status IN ('pending','sending')").run(groupId,current.id);}
 function publication(id:string){if(!policy().config.enabled)return;const current=event(id);if(!current)return;skipClosed(current);schedule(current);if(current.lifecycle!=='draft')broadcast(current,'activity_published');}
 function personal(id:string,userId:string,kind:ActivityPrivateKind){if(!defaults.personalQueue||!policy().config.enabled)return;
  const text=activityPersonalText(kind,botActivityURL(id,undefined,defaults)),dedupe=hash(kind+'\nprivate\n\n'+userId+'\n'+text).slice(0,32);
  db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'private','',?,NULL,'pending',?,?,NULL)")
   .run(groupId,id,kind,dedupe,JSON.stringify({text,msg_type:0,...(defaults.keyboard?{keyboard:{content:{rows:[]}}}:{})}),legacyStamp(now()),userId);
 }
 function arrangementsUpdated(before:EventRow,promoted:string[]){if(!policy().config.enabled)return;const current=event(before.id);skipClosed(current);schedule(current);if(promoted.length)broadcast(current,'registration_changed',promoted);if(current.conditions_version!==before.conditions_version)broadcast(current,'conditions_changed');if(!before.bot_enabled&&current.bot_enabled)broadcast(current,'activity_published');}
 function lifecycleUpdated(id:string,action:string,promoted:string[]){if(!policy().config.enabled)return;const current=event(id);skipClosed(current);schedule(current);if(promoted.length)broadcast(current,'registration_changed',promoted);
  const kinds:Record<string,Kind>={formation:'formation_confirmed',start:'event_started',finish:'event_finished',cancel:'event_cancelled',pause:'registration_paused',resume:'registration_resumed'};if(kinds[action])broadcast(current,kinds[action]);
 }
 return {build,policy,schedule,broadcast,publication,personal,promoted:(id:string,userId:string)=>personal(id,userId,'promoted'),arrangementsUpdated,lifecycleUpdated,reminderPlan:activityReminderPlan};
}
