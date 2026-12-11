import type {FastifyRequest} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {createGroupActivityBot} from './group-activity-bot';
import {BOT_KINDS} from '@qgroup/contracts';
import {defaultBotPolicy,validateBotPolicy,botLocalTime} from '@qgroup/domain';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {activityBotPayload,activityPersonalText,botShareable,composeActivityBotMessage,formatActivityBotRoster,type ActivityPrivateKind} from './activity-bot-message';
import {botActivityURL,type ActivityBotDefaults} from './activity-bot';
import {legacyStamp,type EventRow} from './activity-arrangements';
import {hash} from './security';

function originalActivityBotRoster(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,options:Parameters<typeof formatActivityBotRoster>[1]={}){
 const groupId=originalAdministrationGroup(db,binding,request),groups=options.groups??[['confirmed','正式报名'],['waiting','候补']];
 const people=db.prepare(`SELECT a.id,COALESCE(u.nickname,a.name) AS nickname,a.status FROM attendees a
  LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
  WHERE a.group_id=? AND a.event_id=? AND a.status IN (${groups.map(()=>'?').join(',')}) ORDER BY p.seq,a.seq`)
  .all(groupId,id,...groups.map(([status])=>status)) as {id:string;nickname:string;status:string}[];
 return formatActivityBotRoster(people,options);
}

export function originalActivityBotPolicy(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,defaults:ActivityBotDefaults={}){
 const groupId=originalAdministrationGroup(db,binding,request),row=db.prepare('SELECT revision,config_json,updated_at FROM bot_settings WHERE group_id=? AND id=1').get(groupId) as {revision:number;config_json:string;updated_at:string}|undefined;
 if(!row)throw Error('Bot policy row missing');
 const raw:unknown=JSON.parse(row.config_json);if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Bot policy document invalid');
 return {revision:row.revision,config:validateBotPolicy({...defaultBotPolicy({enabled:defaults.enabled??false,schedule_enabled:defaults.scheduleEnabled??true,
  ...(defaults.broadcastKinds?{broadcast_kinds:defaults.broadcastKinds.filter((kind):kind is keyof typeof BOT_KINDS=>Object.hasOwn(BOT_KINDS,kind))}:{})}),...raw}),updated_at:row.updated_at};
}

/** Called after the retained business operation's original authorization, inside
 * its optional savepoint. Membership is not an additional original permission.
 * The private source/request proof seals every query to the immutable original
 * namespace; explicit group routes keep their own sealed context protocol. */
export function createOriginalRegistrationBot(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,now:()=>Date,defaults:ActivityBotDefaults={}){
 const groupId=originalAdministrationGroup(db,binding,request);
 function bound(){
  if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original bot namespace mismatch');
 }
 const policy=()=>{bound();return originalActivityBotPolicy(db,binding,request,defaults);};
 function roster(id:string,options:Parameters<typeof formatActivityBotRoster>[1]={}){
  bound();return originalActivityBotRoster(db,binding,request,id,options);
 }
 function broadcast(event:EventRow,kind:'registration_changed'|'registration_added',attendeeIds:string[]){
  const config=policy().config;if(!config.enabled||!botShareable(event))return false;
  const counts=db.prepare(`SELECT COALESCE(SUM(status='confirmed'),0) AS confirmed,COALESCE(SUM(status='waiting'),0) AS waiting,
   COALESCE(SUM(confirmation_state='pending' AND status IN ('confirmed','waiting','tentative')),0) AS pending
   FROM attendees WHERE group_id=? AND event_id=?`).get(groupId,event.id) as {confirmed:number;waiting:number;pending:number};
  let previousStartsAt='';
  try{const row=db.prepare('SELECT snapshot_json FROM event_conditions WHERE group_id=? AND event_id=? AND version<? ORDER BY version DESC LIMIT 1').get(groupId,event.id,event.conditions_version) as {snapshot_json:string}|undefined;
   const prior=row?JSON.parse(row.snapshot_json):null;previousStartsAt=prior?.starts_at?botLocalTime(prior.starts_at,event.timezone):'';
  }catch{/* Original optional comparison history never blocks composition. */}
  const planned=composeActivityBotMessage(event,kind,config,now(),{counts,settlement:null,settlementVersion:0,previousStartsAt,roster:[],
   ...(attendeeIds.length?{changedRoster:roster(event.id,kind==='registration_changed'?{ids:new Set(attendeeIds),groups:[['withdrawn','本次退出'],['confirmed','递补为正式']]}:{ids:new Set(attendeeIds),prefix:'本次'})}:{})},action=>botActivityURL(event.id,action,defaults));
  if(!planned||!config.broadcast_kinds.includes(kind))return false;
  const target=config.groups===null?'':config.groups.find(group=>group.broadcast)?.id;if(target===undefined)return false;
  if(db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id!=? AND platform_group_id=?').get(groupId,target))throw Error('Original bot destination belongs to another group');
  const options={factKey:'revision:'+event.revision},payload=activityBotPayload(event,planned,options,defaults.keyboard),dedupe=hash(kind+'\ngroup\n'+target+'\n\n'+options.factKey).slice(0,32);
  return db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'group',?,?,NULL,'pending',?,NULL,NULL)")
   .run(groupId,event.id,kind,dedupe,target,JSON.stringify(payload),legacyStamp(now())).changes>0;
 }
 function personal(id:string,userId:string,kind:ActivityPrivateKind){
  bound();if(!defaults.personalQueue||!policy().config.enabled)return;
  const text=activityPersonalText(kind,botActivityURL(id,undefined,defaults)),dedupe=hash(kind+'\nprivate\n\n'+userId+'\n'+text).slice(0,32);
  db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'private','',?,NULL,'pending',?,?,NULL)")
   .run(groupId,id,kind,dedupe,JSON.stringify({text,msg_type:0,...(defaults.keyboard?{keyboard:{content:{rows:[]}}}:{})}),legacyStamp(now()),userId);
 }
 function rosterUpdated(id:string,action:string,before:{id:string;status:string}[],after:{id:string;status:string}[]){
  if(!policy().config.enabled)return;
  const event=db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(groupId,id) as EventRow;
  if(!botShareable(event))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步' WHERE group_id=? AND event_id=? AND channel='group' AND status IN ('pending','sending')").run(groupId,id);
  const previous=new Map(before.map(person=>[person.id,person.status]));
  const changed=after.filter(person=>(person.status==='withdrawn'&&['confirmed','waiting'].includes(previous.get(person.id)??''))||(person.status==='confirmed'&&previous.get(person.id)==='waiting')).map(person=>person.id);
  if(changed.length)broadcast(event,'registration_changed',changed);
  if(['signup','attendee_confirm','invitation_accepted'].includes(action)){
   const added=after.filter(person=>['confirmed','waiting'].includes(person.status)&&!['confirmed','waiting'].includes(previous.get(person.id)??'')).map(person=>person.id);
   if(added.length)broadcast(event,'registration_added',added);
  }
 }
 return {personal,promoted:(id:string,userId:string)=>personal(id,userId,'promoted'),rosterUpdated};
}

/** Preserve the original queue bytes inside only its privately bound namespace.
 * New groups continue to require their explicit binding and delivery contracts. */
export function createOriginalActivityBot(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,context:GroupContext,now:()=>Date,defaults:ActivityBotDefaults={}){
 const groupId=originalAdministrationGroup(db,binding,request);
 function bound(){
  if(originalAdministrationGroup(db,binding,request)!==context.groupId||context.groupId!==groupId)throw Error('Original bot namespace mismatch');
 }
 bound();
 const policy=()=>withGroupTransaction(db,context,()=>{
  bound();const row=db.prepare('SELECT revision,config_json FROM bot_settings WHERE group_id=? AND id=1').get(groupId) as {revision:number;config_json:string};
  const raw:unknown=JSON.parse(row.config_json);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid bot policy');
  const config=validateBotPolicy({...defaultBotPolicy({enabled:defaults.enabled??false,schedule_enabled:defaults.scheduleEnabled??true,...(defaults.broadcastKinds?{broadcast_kinds:defaults.broadcastKinds.filter((kind):kind is keyof typeof BOT_KINDS=>Object.hasOwn(BOT_KINDS,kind))}:{})}),...raw});
  // Even a disabled binding reserves its destination for its own namespace.
  for(const target of config.groups??[])if(db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id!=? AND platform_group_id=?').get(groupId,target.id))throw Error('Original bot destination belongs to another group');
  return {revision:row.revision,config};
 });
 return createGroupActivityBot(db,context,now,defaults,{
  policy,
  roster(id,options){bound();return originalActivityBotRoster(db,binding,request,id,options);},
  enqueue(current,kind,planned,options){
   bound();const config=policy().config;
   if(!config.enabled||!config.broadcast_kinds.includes(kind))return false;
   const target=config.groups===null?'':config.groups.find(group=>group.broadcast)?.id;if(target===undefined)return false;
   const payload=activityBotPayload(current,planned,options,defaults.keyboard),dedupe=hash(kind+'\ngroup\n'+target+'\n\n'+options.factKey).slice(0,32);
   return db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'group',?,?,?,'pending',?,NULL,NULL)")
    .run(groupId,current.id,kind,dedupe,target,JSON.stringify(payload),options.dueAt??null,legacyStamp(now())).changes>0;
  },
  personal(id,userId,kind){
   bound();const text=activityPersonalText(kind,botActivityURL(id,undefined,defaults)),dedupe=hash(kind+'\nprivate\n\n'+userId+'\n'+text).slice(0,32);
   db.prepare("INSERT OR IGNORE INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id,poll_id) VALUES(?,?,?,?,'private','',?,NULL,'pending',?,?,NULL)")
    .run(groupId,id,kind,dedupe,JSON.stringify({text,msg_type:0,...(defaults.keyboard?{keyboard:{content:{rows:[]}}}:{})}),legacyStamp(now()),userId);
  },
 });
}
