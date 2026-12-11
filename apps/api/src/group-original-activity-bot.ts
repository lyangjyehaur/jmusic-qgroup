import type {FastifyRequest} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {BOT_KINDS} from '@qgroup/contracts';
import {defaultBotPolicy,validateBotPolicy} from '@qgroup/domain';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {createGroupActivityBot} from './group-activity-bot';
import {activityBotPayload,activityPersonalText} from './activity-bot-message';
import {botActivityURL,type ActivityBotDefaults} from './activity-bot';
import {legacyStamp} from './activity-arrangements';
import {hash} from './security';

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
