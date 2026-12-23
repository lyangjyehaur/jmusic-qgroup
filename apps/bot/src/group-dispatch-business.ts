import Database from 'better-sqlite3';
import {reserveGroupBotSend,observeGroupBotSource,recordGroupBotIgnore,type DB} from '@qgroup/database';
import {botContentProblem,botDryRun,botHasUnapprovedLink,botReplaceButtonLinks,renderBotWelcomeText,botReplyAllowed,botWelcomeAllowed,groupPagePath,renderBotWelcome,renderBotWelcomeKeyboard} from '@qgroup/domain';
import type {AbbreviationRequest} from './abbreviations';
import type {BotAbbreviationService} from './dispatch-abbreviations';
import type {BotDispatchReply,BotWelcomeRequest} from './dispatch';
import type {DispatchConfig,DispatchReplyAPI,GroupDispatchAuthority} from './dispatch-types';
import {abortable,checkAbort} from './lifecycle';
import type {BotObserver} from './observability';
import {reference,validPlatformId,validReplyToken} from './protocol';
import {readBotAuthorizationBlock,recordBotAuthorizationRejection} from './group-state';
import {answerGroupPublicBotCommand} from './group-replies';
import {assertDispatchAuthority,captureDispatchResources,groupDispatchSource,groupedDispatchDatabase} from './dispatch-source';
import {AbbreviationSendBlocked} from './send-policy';
import {isOriginalSiteGroup} from '../../api/src/group-legacy-identity';

/** Used by the production dispatch workers for schema 20. No gateway, source
 * group provisioning, credential lookup or outbox consumer starts here. */
export class GroupBotDispatchService {
 #abbreviations?:BotAbbreviationService;#loading?:Promise<BotAbbreviationService>;#closed=false;
 constructor(readonly config:DispatchConfig,readonly options:{observer:BotObserver;abbreviationRequest?:AbbreviationRequest;now?:()=>Date}){}
 #now(){return this.options.now?.()??new Date();}
 close(){this.#closed=true;this.#abbreviations?.close();}
 #database<T>(write:boolean,work:(db:DB)=>T):T {
  if(this.#closed)throw Error('Business service closed');
  const db=new Database(this.config.database,{readonly:!write,fileMustExist:true});
  try{
   db.pragma('busy_timeout=5000');db.pragma('foreign_keys=ON');if(!write)db.pragma('query_only=ON');
   const tx=db.transaction(()=>{if(!groupedDispatchDatabase(db))throw Error('Scoped dispatch requires group storage');return work(db);});
   return write?tx.immediate():tx();
  }finally{db.close();}
 }
 observe(group:string,event:string,reason:string|undefined,signal:AbortSignal) {
  checkAbort(signal);if(!validPlatformId(group))return;
  this.#database(true,db=>{
   const source=groupDispatchSource(db,this.config,group),stamp=this.#now().toISOString();
   if(event)observeGroupBotSource(db,source.context,event,stamp);
   if(reason)recordGroupBotIgnore(db,source.context,reason,stamp);
  });
 }
 #admit(source:ReturnType<typeof groupDispatchSource>,group:string,welcome:boolean,realSend:boolean) {
  const policy=source.config;
  const reason=welcome?!botWelcomeAllowed(policy,group)?'welcome_disabled':null:
   !botReplyAllowed(policy,group)?'group_not_allowed':!policy.replies_enabled?'replies_disabled':null;
  const blocked=reason??(realSend&&botDryRun(policy,this.config.dryRun)?'dry_run':null);
  if(blocked)this.options.observer.event(welcome?'welcome_skipped':'reply_skipped',{reason:blocked,group_ref:reference(group)});
  return !blocked;
 }
 authorize(group:string,expected:GroupDispatchAuthority|undefined,welcome:boolean,signal:AbortSignal) {
  checkAbort(signal);if(!expected)throw new AbbreviationSendBlocked();
  try{
   this.#database(welcome,db=>{
    const source=groupDispatchSource(db,this.config,group);assertDispatchAuthority(db,source,expected);
    if(!this.#admit(source,group,welcome,true))throw new AbbreviationSendBlocked();
    if(welcome){
     // The original unscoped authorization file is never a group fallback.
     if(readBotAuthorizationBlock(this.config.logDirectory,group,''))throw new AbbreviationSendBlocked();
     if(reserveGroupBotSend(db,source.context,this.#now()))throw new AbbreviationSendBlocked();
    }
   });checkAbort(signal);
  }catch{throw new AbbreviationSendBlocked();}
 }
 async #abbreviationService(signal:AbortSignal){
  this.#loading??=import('./dispatch-abbreviations').then(({BotAbbreviationService})=>{
   if(this.#closed)throw Error('Business service closed');
   return this.#abbreviations=new BotAbbreviationService(this.config,this.options);
  }).catch(error=>{this.#loading=undefined;throw error;});
  return abortable(this.#loading,signal);
 }
 async reply(request:BotDispatchReply,api:DispatchReplyAPI,signal:AbortSignal) {
  const {group,command,argument,msgId,eventId}=request;checkAbort(signal);
  if(!validPlatformId(group)||!(msgId!==undefined?validReplyToken(msgId):validReplyToken(eventId)))return;
  const prepared=this.#database(false,db=>{
   const source=groupDispatchSource(db,this.config,group);if(!this.#admit(source,group,false,false))return null;
   const ids=new Set<string>();
   const reply=command==='缩写'?null:answerGroupPublicBotCommand(db,source.context,command,argument,{baseURL:this.config.baseURL,now:this.#now(),liveDatabase:this.config.liveDatabase,allowedLinkHosts:this.config.allowedLinkHosts},id=>ids.add(id));
   return {reply,authority:captureDispatchResources(db,source.context,source.authority,ids,command==='排行')};
  });if(!prepared)return;checkAbort(signal);
  const beforeSend=()=>this.authorize(group,prepared.authority,false,signal);
  const fixedAPI:DispatchReplyAPI={replyGroup:(destination,text,options={})=>{
   if(destination!==group)throw new AbbreviationSendBlocked();
   return api.replyGroup(group,text,{...options,groupAuthority:prepared.authority,beforeSend});
  }};
  try{
   if(command==='缩写'){
    const service=await this.#abbreviationService(signal);
    const storageScope=JSON.stringify([this.config.appId,prepared.authority.groupId,prepared.authority.bindingRevision,group]);
    await service.reply(request,fixedAPI,signal,beforeSend,storageScope);
   }else{
    const reply=prepared.reply!;let markdown=this.config.markdownReplies&&reply.markdown&&!botContentProblem(reply.markdown,this.config.allowedLinkHosts)?reply.markdown:undefined;
    if(!markdown&&botHasUnapprovedLink(reply.text,this.config.allowedLinkHosts)){this.options.observer.event('reply_skipped',{reason:'unreported_link_host'});return;}
    const keyboard=this.config.keyboard&&markdown?reply.keyboard??undefined:undefined;
    if(markdown&&keyboard)markdown=botReplaceButtonLinks(markdown,keyboard);
    this.options.observer.event('reply_prepared',{command:command??'unknown',group_ref:reference(group),msg_type:markdown?2:0,text_hash:reference(markdown||reply.text)});
    beforeSend();const result=await fixedAPI.replyGroup(group,reply.text,{msgId,eventId,seq:1,markdown,keyboard,signal});
    this.options.observer.event(result.ok?'reply_sent':'reply_failed',{api_code:result.code,group_ref:reference(group)});
   }
  }catch(error){if(error instanceof AbbreviationSendBlocked)return;throw error;}
 }
 async welcome(request:BotWelcomeRequest,api:DispatchReplyAPI,signal:AbortSignal) {
  const {group,member,timestamp}=request;checkAbort(signal);
  if(!validPlatformId(group)||!validPlatformId(member)||!Number.isSafeInteger(timestamp)||timestamp<1)return;
  const source=this.#database(false,db=>{
   const source=groupDispatchSource(db,this.config,group);
   return {...source,site:isOriginalSiteGroup(db,source.context)?this.config.baseURL:this.config.baseURL.replace(/\/+$/,'')+groupPagePath(source.context.groupId,'/')};
  });
  if(!this.#admit(source,group,true,false))return;
  if(botDryRun(source.config,this.config.dryRun)){this.options.observer.event('welcome_simulated',{group_ref:reference(group)});return;}
  const mention=source.config.welcome_mention?'<qqbot-at-user id="'+member+'" />':'',text=renderBotWelcomeText(source.config.welcome_message,mention,source.config.welcome_title);
  if(botContentProblem(text,this.config.allowedLinkHosts)){this.options.observer.event('welcome_skipped',{reason:'invalid_content'});return;}
  const site=source.site;
  const rich=renderBotWelcome(source.config.welcome_message,site,mention,{title:source.config.welcome_title});
  const markdown=this.config.markdownReplies&&!botContentProblem(rich,this.config.allowedLinkHosts)?(this.config.keyboard?renderBotWelcome(source.config.welcome_message,site,mention,{title:source.config.welcome_title,keyboard:true}):rich):undefined;
  const keyboard=this.config.keyboard&&markdown?renderBotWelcomeKeyboard(site):undefined;
  try{
   const result=await api.replyGroup(group,text,{seq:1,signal,markdown,keyboard,groupAuthority:source.authority,beforeSend:()=>this.authorize(group,source.authority,true,signal)});
   this.options.observer.event(result.ok?'welcome_sent':'welcome_failed',{api_code:result.code,group_ref:reference(group)});
   if(result.kind==='authorization')recordBotAuthorizationRejection(this.config.logDirectory,group,result.code,this.#now(),this.options.observer);
  }catch(error){if(error instanceof AbbreviationSendBlocked)return;throw error;}
 }
}
