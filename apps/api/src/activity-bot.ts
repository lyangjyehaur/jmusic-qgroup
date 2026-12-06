import { readBotPolicy, type DB } from '@qgroup/database';
import { BOT_KINDS } from '@qgroup/contracts';
import { botLocalTime, botRosterName } from '@qgroup/domain';
import { composeActivityBotMessage, rosterKinds, activityBotPayload, activityReminderPlan, activityPersonalText, formatActivityBotRoster, type ActivityBotKind } from './activity-bot-message';
import { botShareable } from './activity-bot-message';
export { botShareable } from './activity-bot-message';
export { renderActivityBot, botRegistrationLabel } from './activity-bot-message';
import { eventRow, legacyStamp, type EventRow } from './activity-arrangements';
import { hash } from './security';
import { settlementDetail, settlementVersion } from './settlement-context';

type Kind=ActivityBotKind;
const reminders=['deadline_reminder','estimated_over_reminder'] as const;
export interface ActivityBotDefaults {enabled?:boolean;scheduleEnabled?:boolean;broadcastKinds?:string[];baseURL?:string;keyboard?:boolean;personalQueue?:boolean}
export function activityBotPolicy(db: DB, defaults: ActivityBotDefaults = {}) {
  return readBotPolicy(db, {
    enabled: defaults.enabled ?? false,
    schedule_enabled: defaults.scheduleEnabled ?? true,
    ...(defaults.broadcastKinds ? {
      broadcast_kinds: defaults.broadcastKinds.filter((kind): kind is keyof typeof BOT_KINDS => Object.hasOwn(BOT_KINDS, kind)),
    } : {}),
  });
}
type Policy=ReturnType<typeof activityBotPolicy>['config'];
export function botActivityURL(id:string,action:string|undefined,defaults:ActivityBotDefaults={}){
  return (defaults.baseURL??'https://kanban.danndann.cn').replace(/\/+$/,'')+'/?event='+id+(action?'&action='+encodeURIComponent(action):'');
}
function counts(db:DB,id:string){return db.prepare(`SELECT COALESCE(SUM(status='confirmed'),0) AS confirmed,COALESCE(SUM(status='waiting'),0) AS waiting,COALESCE(SUM(confirmation_state='pending' AND status IN ('confirmed','waiting','tentative')),0) AS pending FROM attendees WHERE event_id=?`).get(id) as {confirmed:number;waiting:number;pending:number};}
export function botRosterLines(db:DB,event:EventRow,options:{ids?:Set<string>;prefix?:string;groups?:[string,string][]}={}){
  if(event.visibility!=='public'||event.lifecycle==='draft'||event.status==='deleted')return [];
  const groups=options.groups??[['confirmed','正式报名'],['waiting','候补']];
  const people=db.prepare(`SELECT a.id,COALESCE(u.nickname,a.name) AS nickname,a.status FROM attendees a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.id=a.party_id WHERE a.event_id=? AND a.status IN (${groups.map(()=>'?').join(',')}) ORDER BY p.seq,a.seq`).all(event.id,...groups.map(([status])=>status)) as {id:string;nickname:string;status:string}[];
  return formatActivityBotRoster(people,options);
}
export function buildActivityBotMessage(db:DB,event:EventRow,kind:Kind,config:Policy,now:Date,defaults:ActivityBotDefaults={},attendeeIds?:string[],creationPreview?:{joinOwner:boolean;ownerName:string;url:string}){
  if(creationPreview&&kind!=='activity_published')throw Error('Only a new activity publication has planned roster facts');
  if(!botShareable(event))return null;
  let previousStartsAt='';
  if(!creationPreview)try{
    const row=db.prepare('SELECT snapshot_json FROM event_conditions WHERE event_id=? AND version<? ORDER BY version DESC LIMIT 1').get(event.id,event.conditions_version) as {snapshot_json:string}|undefined;
    const prior=row?JSON.parse(row.snapshot_json):null;previousStartsAt=prior?.starts_at?botLocalTime(prior.starts_at,event.timezone):'';
  }catch{/* Optional old comparison history never breaks composition. */}
  return composeActivityBotMessage(event,kind,config,now,{
    counts:creationPreview?{confirmed:Number(creationPreview.joinOwner),waiting:0,pending:0}:counts(db,event.id),
    settlement:kind==='settlement_updated'?settlementDetail(db,event.id):null,
    settlementVersion:kind==='settlement_updated'?settlementVersion(db,event.id):0,
    previousStartsAt,
    roster:rosterKinds.has(kind)?creationPreview?['正式报名（'+Number(creationPreview.joinOwner)+' 人）：'+(creationPreview.joinOwner?botRosterName(creationPreview.ownerName):'暂无'),'候补（0 人）：暂无']:botRosterLines(db,event):[],
    ...(attendeeIds?.length?{changedRoster:botRosterLines(db,event,kind==='registration_changed'?{ids:new Set(attendeeIds),groups:[['withdrawn','本次退出'],['confirmed','递补为正式']]}:{ids:new Set(attendeeIds),prefix:'本次'})}:{}),
  },action=>creationPreview?.url??botActivityURL(event.id,action,defaults));
}
export function createActivityBot(db:DB,now:()=>Date,defaults:ActivityBotDefaults={}){
  function enqueue(event:EventRow,kind:Kind,planned:NonNullable<ReturnType<typeof buildActivityBotMessage>>,policy:Policy,options:{factKey:string;dueAt?:string;scheduleKey?:string;settlementVersion?:number;image?:{kind:string;name:string;digest:string}}){
    if(!policy.enabled||!policy.broadcast_kinds.includes(kind)||!botShareable(event))return false;
    const target=policy.groups===null?'':policy.groups.find(group=>group.broadcast)?.id;if(target===undefined)return false;
    const payload=activityBotPayload(event,planned,options,defaults.keyboard);
    const dedupe=hash(kind+'\ngroup\n'+target+'\n\n'+options.factKey).slice(0,32);
    return db.prepare("INSERT OR IGNORE INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,'group',?,?,?,'pending',?,NULL,NULL)").run(event.id,kind,dedupe,target,JSON.stringify(payload),options.dueAt??null,legacyStamp(now())).changes>0;
  }
  const reminderPlan=activityReminderPlan;
  function schedule(event:EventRow){
    const policy=activityBotPolicy(db,defaults);
    for(const kind of reminders){const plan=reminderPlan(event,kind,policy.config);let retained=false;
      const rows=db.prepare('SELECT id,payload_json,status,last_error,simulated_at FROM bot_outbox WHERE event_id=? AND kind=?').all(event.id,kind) as {id:number;payload_json:string;status:string;last_error:string;simulated_at:string|null}[];
      for(const row of rows){let key:unknown=null;try{key=JSON.parse(row.payload_json)?._schedule_key;}catch{/* Obsolete malformed work is skipped. */}
        if((!plan||key!==plan.key)&&['pending','sending'].includes(row.status))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='安排或群同步设置已变更，旧提醒作废' WHERE id=?").run(row.id);
        else if(plan&&key===plan.key&&(row.status!=='skipped'||row.last_error==='dry-run'||row.simulated_at))retained=true;
      }
      if(plan&&Date.parse(plan.due)>now().getTime()&&!retained){const planned=buildActivityBotMessage(db,event,kind,policy.config,now(),defaults);if(planned)enqueue(event,kind,planned,policy.config,{dueAt:plan.due,scheduleKey:plan.key,factKey:'schedule:'+plan.key+':revision:'+event.revision+':config:'+policy.revision});}
    }
  }
  function broadcast(event:EventRow,kind:Kind,attendeeIds?:string[]){const policy=activityBotPolicy(db,defaults);if(!policy.config.enabled)return false;const planned=buildActivityBotMessage(db,event,kind,policy.config,now(),defaults,attendeeIds);if(!planned)return false;const created=enqueue(event,kind,planned,policy.config,{factKey:kind==='conditions_changed'?String(event.conditions_version):kind==='settlement_updated'?String(settlementVersion(db,event.id)):'revision:'+event.revision,...(kind==='settlement_updated'?{settlementVersion:settlementVersion(db,event.id)}:{})});if(kind==='settlement_updated'){const invoice=settlementDetail(db,event.id),version=settlementVersion(db,event.id);if(invoice?.group_notice)for(const image of invoice.payment_codes)enqueue(event,kind,planned,policy.config,{factKey:version+':image:'+image.kind,settlementVersion:version,image});}if(created&&kind==='activity_published')schedule(event);return created;}
  function publication(id:string){const policy=activityBotPolicy(db,defaults);if(!policy.config.enabled)return;const event=eventRow(db,id);if(!event)return;
    if(!botShareable(event))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE event_id=? AND channel='group' AND status IN ('pending','sending')").run(id);
    schedule(event);if(event.lifecycle!=='draft')broadcast(event,'activity_published');
  }
  function personal(eventId:string,userId:string,kind:'promoted'|'conditions_declined'|'withdrawal_request'|'withdrawal_decision'|'removed'|'claim_requested'|'claim_decided'|'ownership_transferred'|'cohost_accepted'|'cohost_removed'|'finance_updated'){
    if(!defaults.personalQueue||!activityBotPolicy(db,defaults).config.enabled)return;
    const text=activityPersonalText(kind,botActivityURL(eventId,undefined,defaults));const dedupe=hash(kind+'\nprivate\n\n'+userId+'\n'+text).slice(0,32);
    db.prepare("INSERT OR IGNORE INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,'private','',?,NULL,'pending',?,?,NULL)").run(eventId,kind,dedupe,JSON.stringify({text,msg_type:0,...(defaults.keyboard?{keyboard:{content:{rows:[]}}}:{})}),legacyStamp(now()),userId);
  }
  function arrangementsUpdated(before:EventRow,promotedIds:string[]){
    if(!activityBotPolicy(db,defaults).config.enabled)return;
    const event=eventRow(db,before.id)!;
    if(!botShareable(event))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE event_id=? AND channel='group' AND status IN ('pending','sending')").run(event.id);
    schedule(event);
    if(promotedIds.length)broadcast(event,'registration_changed',promotedIds);
    if(event.conditions_version!==before.conditions_version)broadcast(event,'conditions_changed');
    if(!before.bot_enabled&&event.bot_enabled)broadcast(event,'activity_published');
  }
  function lifecycleUpdated(id:string,action:string,promotedIds:string[]){
    if(!activityBotPolicy(db,defaults).config.enabled)return;
    const event=eventRow(db,id)!;
    if(!botShareable(event))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE event_id=? AND channel='group' AND status IN ('pending','sending')").run(id);
    schedule(event);
    if(promotedIds.length)broadcast(event,'registration_changed',promotedIds);
    const kinds:Record<string,Kind>={formation:'formation_confirmed',start:'event_started',finish:'event_finished',cancel:'event_cancelled',pause:'registration_paused',resume:'registration_resumed'};
    if(kinds[action])broadcast(event,kinds[action]);
  }
  function rosterUpdated(id:string,action:string,before:{id:string;status:string}[],after:{id:string;status:string}[]){
    if(!activityBotPolicy(db,defaults).config.enabled)return;
    const event=eventRow(db,id)!,previous=new Map(before.map(person=>[person.id,person.status]));
    if(!botShareable(event))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE event_id=? AND channel='group' AND status IN ('pending','sending')").run(id);
    const changed=after.filter(person=>(person.status==='withdrawn'&&['confirmed','waiting'].includes(previous.get(person.id)??''))||(person.status==='confirmed'&&previous.get(person.id)==='waiting')).map(person=>person.id);
    if(changed.length)broadcast(event,'registration_changed',changed);
    if(['signup','attendee_confirm','invitation_accepted'].includes(action)){
      const added=after.filter(person=>['confirmed','waiting'].includes(person.status)&&!['confirmed','waiting'].includes(previous.get(person.id)??'')).map(person=>person.id);
      if(added.length)broadcast(event,'registration_added',added);
    }
  }
  return {schedule,broadcast,publication,reminderPlan,personal,promoted:(eventId:string,userId:string)=>personal(eventId,userId,'promoted'),arrangementsUpdated,lifecycleUpdated,rosterUpdated};
}
