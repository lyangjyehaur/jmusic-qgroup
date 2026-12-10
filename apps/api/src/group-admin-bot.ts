import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {BOT_KINDS,BotPolicyCommand,BotPolicyResult,GroupBotPolicyView,PreviewBotPolicy,EmptyHttpQuery,type BotPolicy} from '@qgroup/contracts';
import {GroupPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {readGroupBotPolicy,readGroupBotBinding,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {botBroadcastTarget,defaultBotPolicy,validateBotPolicy,DomainError,groupPagePath} from '@qgroup/domain';
import {withApiError} from './error-display';
import {hash,type Security} from './security';
import {groupMemberRead,groupMemberWrite,groupMutation,requireContextAdmin} from './group-security';
import {checkpointGroupAdministration} from './group-checkpoint';
import {createGroupActivityBot,groupActivityBotPolicy} from './group-activity-bot';
import {previewBotPolicy} from './admin-bot';
import {legacyStamp} from './activity-arrangements';
import type {ActivityBotDefaults} from './activity-bot';
import {isOriginalSiteGroup} from './group-legacy-identity';
const canonical=(value:unknown):string=>JSON.stringify(value&&typeof value==='object'&&!Array.isArray(value)
 ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>[key,JSON.parse(canonical(v))]))
 :Array.isArray(value)?value.map(v=>JSON.parse(canonical(v))):value??null);
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','操作回執與本群 bot 紀錄不符',409));
function validPolicy(db:DB,context:GroupContext,raw:unknown){
 const config=validateBotPolicy(raw),binding=readGroupBotBinding(db,context);
 if(config.groups?.some(group=>group.id!==binding?.platformGroupId))throw withApiError(new DomainError('GROUP_BOT_BINDING_REQUIRED','只能設定本群已驗證的 QQ bot 綁定',409));
 return config;
}
/** Administrative recovery is a disabled projection, never a delivery policy.
 * Old source IDs remain in private history; workers continue rejecting them. */
function adminSettings(db:DB,context:GroupContext,defaults:ActivityBotDefaults){
 requireContextAdmin(context);
 const row=db.prepare('SELECT revision,config_json,updated_at FROM bot_settings WHERE group_id=? AND id=1').get(context.groupId) as {revision:number;config_json:string;updated_at:string};
 const binding=readGroupBotBinding(db,context),raw=validateBotPolicy({...defaultBotPolicy({enabled:defaults.enabled??false,schedule_enabled:defaults.scheduleEnabled??true}),...JSON.parse(row.config_json)});
 const bindingReviewRequired=raw.groups!==null&&raw.groups.some(group=>group.id!==binding?.platformGroupId);
 if(bindingReviewRequired)return {revision:row.revision,updated_at:row.updated_at,config:{...raw,enabled:false,groups:[]},binding,bindingReviewRequired};
 return {...groupActivityBotPolicy(db,context,defaults),bindingReviewRequired};
}
export function groupAdminBotView(db:DB,context:GroupContext,defaults:ActivityBotDefaults={}){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const current=adminSettings(db,context,defaults);
  const history=db.prepare('SELECT revision,config_json,created_at,action FROM bot_settings_history WHERE group_id=? ORDER BY revision DESC LIMIT 21').all(context.groupId) as {revision:number;config_json:string;created_at:string;action:string}[];
  const observed=db.prepare('SELECT first_seen,last_seen,last_event,membership FROM bot_groups WHERE group_id=?').get(context.groupId) as {first_seen:string|null;last_seen:string|null;last_event:string;membership:string}|undefined;
  const binding=current.binding;
  return GroupBotPolicyView.parse({...current,history:history.slice(0,20).map((row,index)=>{const before=history[index+1]?JSON.parse(history[index+1]!.config_json):{},after=JSON.parse(row.config_json);return {revision:row.revision,created_at:row.created_at,action:row.action,changes:[...new Set([...Object.keys(before),...Object.keys(after)])].filter(key=>canonical(before[key])!==canonical(after[key])).sort()};}),
   runtime:db.prepare('SELECT applied_revision,checked_at FROM group_bot_runtime WHERE group_id=?').get(context.groupId),
   group_status:{inherited:false,groups:binding?[{id:binding.platformGroupId,name:current.config.groups?.[0]?.name??'',replies:current.config.groups?.[0]?.replies??false,broadcast:current.config.groups?.[0]?.broadcast??false,welcome:current.config.groups?.[0]?.welcome??false,configured:!!current.config.groups?.length,reference:hash(binding.platformGroupId).slice(0,20),deployment_default:false,...(observed??{first_seen:null,last_seen:null,last_event:'',membership:'unknown'})}]:[],
    ignores:(db.prepare('SELECT reason,created_at FROM bot_group_ignores WHERE group_id=? ORDER BY id DESC LIMIT 100').all(context.groupId) as {reason:string;created_at:string}[]).map(row=>({group_id:binding?.platformGroupId??context.groupId,...row}))}});
 });
}
export function readGroupBotPolicyResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);
  const row=db.prepare('SELECT o.result_revision,o.command,o.changed,r.response_json,r.response_status FROM group_bot_policy_operations o JOIN group_request_results r USING(group_id,user_id,request_key) WHERE o.group_id=? AND o.user_id=? AND o.request_key=?').get(context.groupId,context.actorId,key) as {result_revision:number;command:string;changed:number;response_json:string;response_status:number}|undefined;
  if(!row)return undefined;const result=BotPolicyResult.parse(JSON.parse(row.response_json));
  if(row.response_status!==200||result.revision!==row.result_revision||result.command!==row.command||result.changed!==!!row.changed)throw conflict();return result;
 });
}
export function registerGroupAdminBot(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}){
 const options={bodyLimit:512*1024,config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
 app.get('/api/v2/groups/:groupId/admin/bot',async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);return groupAdminBotView(db,groupMemberRead(db,security,request,groupId).context,defaults);});
 app.post('/api/v2/groups/:groupId/admin/bot/preview',options,async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId}=GroupPath.parse(request.params),{context}=groupMemberWrite(db,security,request,groupId),input=PreviewBotPolicy.parse(request.body);
  return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const config=validPolicy(db,context,input.config),kind=z.enum(Object.keys(BOT_KINDS) as [keyof typeof BOT_KINDS,...(keyof typeof BOT_KINDS)[]]).parse(input.kind),view=previewBotPolicy(config,kind,now(),defaults),base=(defaults.baseURL??'https://kanban.danndann.cn').replace(/\/+$/,'');
   if(isOriginalSiteGroup(db,context))return view;
   const url=(value:string|null)=>value?.replaceAll(base+'/?event=preview',base+groupPagePath(groupId,'/activities/preview')).replaceAll(base+'/?poll=preview',base+groupPagePath(groupId,'/time-polls/preview')).replaceAll(base+'/time-polls/preview',base+groupPagePath(groupId,'/time-polls/preview')).replaceAll('/activities/preview&action=','/activities/preview?action=')??null;
   return {text:url(view.text)!,markdown:url(view.markdown)};
  });
 });
 app.post('/api/v2/groups/:groupId/admin/bot',options,async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId}=GroupPath.parse(request.params),input=BotPolicyCommand.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();
  return db.transaction(()=>{
   let saved=false;const result=groupMutation(db,security,request,reply,groupId,'bot-policy',input,context=>{
    const before=adminSettings(db,context,defaults);if(before.revision!==input.revision)throw withApiError(new DomainError('BOT_POLICY_CHANGED','bot 設定已有更新，請核對最新版後重新確認',409));
    let raw:BotPolicy;
    if(input.command==='revert'){const previous=db.prepare('SELECT config_json FROM bot_settings_history WHERE group_id=? AND revision=?').get(groupId,input.revision-1) as {config_json:string}|undefined;if(!previous)throw withApiError(new DomainError('BOT_NO_PREVIOUS','沒有可恢復的上一版設定',409));raw=validPolicy(db,context,{...defaultBotPolicy(),...JSON.parse(previous.config_json)});}
    else raw=validPolicy(db,context,input.config);
    const stored=db.prepare('SELECT config_json FROM bot_settings WHERE group_id=? AND id=1').get(groupId) as {config_json:string},changed=canonical(JSON.parse(stored.config_json))!==canonical(raw);
    if(changed){checkpointGroupAdministration(db,context,time);const stamp=legacyStamp(time),oldTarget=botBroadcastTarget(before.config);
     db.prepare('UPDATE bot_settings SET revision=revision+1,config_json=?,updated_at=? WHERE group_id=? AND id=1').run(canonical(raw),stamp,groupId);
     db.prepare('INSERT INTO bot_settings_history VALUES(?,?,?,?,?,?)').run(groupId,before.revision+1,canonical(raw),stamp,hash(context.actorId).slice(0,16),input.command==='revert'?'revert':'save');
     const after=readGroupBotPolicy(db,context).config,newTarget=botBroadcastTarget(after);
     if(oldTarget!==newTarget)db.prepare("UPDATE bot_outbox SET status='skipped',last_error='通知目标群已变更，旧通知作废' WHERE group_id=? AND channel='group' AND status='pending'").run(groupId);
     db.prepare("UPDATE bot_outbox SET retry_at=NULL,last_error='' WHERE group_id=? AND status='pending' AND last_error='等待允许发送的时间'").run(groupId);
     for(const kind of Object.keys(BOT_KINDS))if(!after.enabled||!after.broadcast_kinds.includes(kind as keyof typeof BOT_KINDS))db.prepare("UPDATE bot_outbox SET status='skipped',last_error='后台已关闭此类通知' WHERE group_id=? AND channel='group' AND kind=? AND status='pending'").run(groupId,kind);
     const keys=['enabled','broadcast_kinds','schedule_enabled','deadline_hours','estimated_over_delay_minutes'] as const;
     if(oldTarget!==newTarget||keys.some(key=>canonical(before.config[key])!==canonical(after[key]))){const bot=createGroupActivityBot(db,context,()=>time,defaults);for(const row of db.prepare("SELECT id FROM events WHERE group_id=? AND bot_enabled=1 AND lifecycle IN ('scheduled','ongoing')").all(groupId) as {id:string}[])bot.schedule(row.id);}
    }
    saved=true;return BotPolicyResult.parse({revision:readGroupBotPolicy(db,context).revision,command:input.command,changed});
   },time,requireContextAdmin,(context,result)=>{if(canonical(readGroupBotPolicyResult(db,context,key))!==canonical(result))throw conflict();});
   if(saved)db.prepare('INSERT INTO group_bot_policy_operations VALUES(?,?,?,?,?,?)').run(groupId,groupMemberRead(db,security,request,groupId).user.id,key,result.revision,result.command,Number(result.changed));return result;
  }).immediate();
 });
 app.get('/api/v2/groups/:groupId/admin/bot/operation-results/:requestId',async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId,requestId}=GroupRequestIdPath.parse(request.params);EmptyHttpQuery.parse(request.query);const result=readGroupBotPolicyResult(db,groupMemberRead(db,security,request,groupId).context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};});
}
