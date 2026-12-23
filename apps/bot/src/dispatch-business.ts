import Database from 'better-sqlite3';
import { assertDatabaseUsable, observeBotGroup, readBotPolicy, recordBotIgnore, reserveBotSend, type DB } from '@qgroup/database';
import { botContentProblem, botDryRun, botHasUnapprovedLink, botReplaceButtonLinks, botReplyAllowed, botWelcomeAllowed, renderBotWelcome, renderBotWelcomeText, renderBotWelcomeKeyboard, type BotPolicyDefaults } from '@qgroup/domain';
import { AbbreviationSendBlocked } from './send-policy';
import type { AbbreviationRequest } from './abbreviations';
import type { BotAbbreviationService } from './dispatch-abbreviations';
import type { BotDispatchReply, BotWelcomeRequest } from './dispatch';
import type { DispatchConfig, DispatchWork, DispatchReplyAPI } from './dispatch-types';
import {groupedDispatchDatabase} from './dispatch-source';
import {GroupBotDispatchService} from './group-dispatch-business';
import { abortable, checkAbort } from './lifecycle';
import { createBotObserver, type BotObserver } from './observability';
import { reference, validPlatformId, validReplyToken } from './protocol';
import { identityDiagnosticFields,type MessageObservation } from './identity-diagnostics';
import { answerPublicBotCommand,answerOriginalPublicBotCommand } from './replies';
import { readBotAuthorizationBlock, recordBotAuthorizationRejection } from './group-state';
import {originalMaintenanceGroup} from './maintenance-original';
import {mirrorOriginalDispatchObservation} from './dispatch-original';
/** Worker-thread business service. Never migrate/create a database or infer site identity. */
export class BotDispatchService {
  readonly #observer:BotObserver;readonly #abbreviationRequest?:AbbreviationRequest;
  readonly #now?:()=>Date;
  #abbreviations?:BotAbbreviationService;#loading?:Promise<BotAbbreviationService>;#closed=false;
  #groupService?:GroupBotDispatchService;
  constructor(readonly config:DispatchConfig,readonly defaults:BotPolicyDefaults={},options:{observer?:BotObserver;abbreviationRequest?:AbbreviationRequest;now?:()=>Date}={}){
    this.#observer=options.observer??createBotObserver();
    this.#abbreviationRequest=options.abbreviationRequest;
    this.#now=options.now;
  }
  close(){this.#closed=true;this.#abbreviations?.close();this.#groupService?.close();}
  #grouped(){
    if(this.#closed)throw Error('Business service closed');
    const db=new Database(this.config.database,{readonly:true,fileMustExist:true});
    try{
      db.pragma('busy_timeout=5000');db.pragma('query_only=ON');
      if(!db.transaction(()=>groupedDispatchDatabase(db)&&!originalMaintenanceGroup(db,this.config))())return null;
      return this.#groupService??=new GroupBotDispatchService(this.config,{observer:this.#observer,abbreviationRequest:this.#abbreviationRequest,now:this.#now});
    }finally{db.close();}
  }
  async #abbreviationService(signal:AbortSignal){
    checkAbort(signal);if(this.#closed)throw Error('Business service closed');
    // Keep dictionaries and masking code out of the public-query isolate.
    this.#loading??=import('./dispatch-abbreviations').then(({BotAbbreviationService})=>{
      if(this.#closed)throw Error('Business service closed');
      return this.#abbreviations=new BotAbbreviationService(this.config,{observer:this.#observer,request:this.#abbreviationRequest});
    }).catch(error=>{this.#loading=undefined;throw error;});
    const service=await abortable(this.#loading,signal);checkAbort(signal);
    if(this.#closed)throw Error('Business service closed');return service;
  }
  diagnose(observation:MessageObservation,signal:AbortSignal){
    checkAbort(signal);const fields=identityDiagnosticFields(this.config.database,observation);checkAbort(signal);
    this.#observer.event('message_received',fields);
  }
  #database<T>(readonly:boolean,work:(db:DB)=>T):T {
    const db=new Database(this.config.database,{readonly,fileMustExist:true});
    try{
      db.pragma('busy_timeout = 5000');if(readonly)db.pragma('query_only = ON');
      const transaction=db.transaction(()=>{
        if(groupedDispatchDatabase(db)){
          if(!originalMaintenanceGroup(db,this.config))throw Error('Original dispatch scope changed');
        }else assertDatabaseUsable(db);
        return work(db);
      });
      // Acquire the writer before taking a read snapshot. A deferred upgrade
      // can fail with SQLITE_BUSY_SNAPSHOT despite the configured busy timeout.
      return readonly?transaction():transaction.immediate();
    }
    finally{db.close();}
  }
  observe(group:string,event:string,reason:string|undefined,signal:AbortSignal) {
    checkAbort(signal);if(!validPlatformId(group))return;
    const grouped=this.#grouped();if(grouped){grouped.observe(group,event,reason,signal);return;}
    this.#database(false,db=>{const stamp=new Date().toISOString();if(event)observeBotGroup(db,group,event,stamp);if(reason)recordBotIgnore(db,group,reason,stamp);mirrorOriginalDispatchObservation(db,this.config,group,event,reason,stamp);});
  }
  #policy(){return this.#database(true,db=>readBotPolicy(db,this.defaults).config);}
  #allowed(group:string,signal:AbortSignal,realSend=false) {
    checkAbort(signal);const policy=this.#policy();checkAbort(signal);
    const reason=!botReplyAllowed(policy,group,this.config.group)?'group_not_allowed':!policy.replies_enabled?'replies_disabled':realSend&&botDryRun(policy,this.config.dryRun)?'dry_run':null;
    if(reason){this.#observer.event('reply_skipped',{reason,group_ref:reference(group)});this.observe(group,'',reason,signal);return false;}
    return true;
  }
  #welcomePolicy(group:string,signal:AbortSignal,realSend=false) {
    checkAbort(signal);const policy=this.#policy();checkAbort(signal);
    const reason=!botWelcomeAllowed(policy,group,this.config.group)?'welcome_disabled':realSend&&botDryRun(policy,this.config.dryRun)?'dry_run':null;
    if(reason){this.#observer.event('welcome_skipped',{reason,group_ref:reference(group)});return null;}
    return policy;
  }
  async welcome(request:BotWelcomeRequest,api:DispatchReplyAPI,signal:AbortSignal) {
    const {group,member,timestamp}=request;
    if(!validPlatformId(group)||!validPlatformId(member)||!Number.isSafeInteger(timestamp)||timestamp<1)return;
    const grouped=this.#grouped();if(grouped){await grouped.welcome(request,api,signal);return;}
    const policy=this.#welcomePolicy(group,signal);if(!policy)return;
    if(botDryRun(policy,this.config.dryRun)){this.#observer.event('welcome_simulated',{group_ref:reference(group)});return;}
    try{const block=readBotAuthorizationBlock(this.config.logDirectory,group,this.config.group);if(block){this.#observer.event('welcome_skipped',{reason:'push_not_authorized',group_ref:reference(group)});return;}}
    catch(error){this.#observer.event('group_state_unavailable',{error_type:error instanceof Error?error.name:'UnknownError'});}
    const mention=policy.welcome_mention?'<qqbot-at-user id="'+member+'" />':'';
    const text=renderBotWelcomeText(policy.welcome_message,mention,policy.welcome_title);
    const problem=botContentProblem(text,this.config.allowedLinkHosts);if(problem){this.#observer.event('welcome_skipped',{reason:'invalid_content'});return;}
    // Validate the destinations even when the visible links are replaced by buttons.
    const rich=renderBotWelcome(policy.welcome_message,this.config.baseURL,mention,{title:policy.welcome_title});
    const markdown=this.config.markdownReplies&&!botContentProblem(rich,this.config.allowedLinkHosts)?
      (this.config.keyboard?renderBotWelcome(policy.welcome_message,this.config.baseURL,mention,{title:policy.welcome_title,keyboard:true}):rich):undefined;
    const keyboard=this.config.keyboard&&markdown?renderBotWelcomeKeyboard(this.config.baseURL):undefined;
    const reserved=this.#database(false,db=>{
      const latest=readBotPolicy(db,this.defaults).config;
      if(!botWelcomeAllowed(latest,group,this.config.group)||botDryRun(latest,this.config.dryRun))return 'policy';
      return reserveBotSend(db,latest,new Date())??'';
    });
    if(reserved){this.#observer.event('welcome_skipped',{reason:reserved==='policy'?'policy_changed':'send_window',group_ref:reference(group)});return;}
    try{
      const result=await api.replyGroup(group,text,{seq:1,signal,markdown,keyboard});
      this.#observer.event(result.ok?'welcome_sent':'welcome_failed',{api_code:result.code,group_ref:reference(group)});
      if(result.kind==='authorization')recordBotAuthorizationRejection(this.config.logDirectory,group,result.code,new Date(),this.#observer);
    }catch(error){if(error instanceof AbbreviationSendBlocked)return;throw error;}
  }
  async reply(request:BotDispatchReply,api:DispatchReplyAPI,signal:AbortSignal) {
    const {group,command,argument,msgId,eventId}=request;
    if(!validPlatformId(group)||!(msgId!==undefined?validReplyToken(msgId):validReplyToken(eventId)))return;
    const grouped=this.#grouped();if(grouped){await grouped.reply(request,api,signal);return;}
    if(!this.#allowed(group,signal))return;
    const beforeSend=()=>{if(!this.#allowed(group,signal,true))throw new AbbreviationSendBlocked();};
    try {
      if(command==='缩写'){
        const service=await this.#abbreviationService(signal);
        await service.reply(request,api,signal,beforeSend);
      }else {
        const reply=this.#database(true,db=>groupedDispatchDatabase(db)
          ?answerOriginalPublicBotCommand(db,this.config,command,argument,{baseURL:this.config.baseURL,liveDatabase:this.config.liveDatabase,allowedLinkHosts:this.config.allowedLinkHosts})
          :answerPublicBotCommand(db,command,argument,{baseURL:this.config.baseURL,liveDatabase:this.config.liveDatabase,allowedLinkHosts:this.config.allowedLinkHosts}));checkAbort(signal);
        let markdown=this.config.markdownReplies&&reply.markdown&&!botContentProblem(reply.markdown,this.config.allowedLinkHosts)?reply.markdown:undefined;
        if(!markdown&&botHasUnapprovedLink(reply.text,this.config.allowedLinkHosts)){this.#observer.event('reply_skipped',{reason:'unreported_link_host'});return;}
        const keyboard=this.config.keyboard&&markdown?reply.keyboard??undefined:undefined;
        if(markdown&&keyboard)markdown=botReplaceButtonLinks(markdown,keyboard);
        this.#observer.event('reply_prepared',{command:command??'unknown',msg_type:markdown?2:0,text_hash:reference(markdown||reply.text)});
        beforeSend();const result=await api.replyGroup(group,reply.text,{msgId,eventId,seq:1,markdown,keyboard,signal});
        this.#observer.event(result.ok?'reply_sent':'reply_failed',{api_code:result.code});
        // Never retry a rejected Markdown reply as plain text: acceptance may be uncertain.
      }
    }catch(error){if(error instanceof AbbreviationSendBlocked)return;throw error;}
  }
  async execute(work:DispatchWork,api:DispatchReplyAPI,signal:AbortSignal) {
    if(work.kind==='authorize'||work.kind==='authorize-welcome'){
      const grouped=this.#grouped();if(grouped){grouped.authorize(work.group,work.authority,work.kind==='authorize-welcome',signal);return;}
      if(work.authority)throw new AbbreviationSendBlocked();
    }
    if(work.kind==='diagnose')this.diagnose(work.observation,signal);
    else if(work.kind==='observe')this.observe(work.group,work.event,work.reason,signal);
    else if(work.kind==='authorize'){if(!this.#allowed(work.group,signal,true))throw new AbbreviationSendBlocked();}
    else if(work.kind==='authorize-welcome'){if(!this.#welcomePolicy(work.group,signal,true))throw new AbbreviationSendBlocked();}
    else if(work.kind==='welcome')await this.welcome(work.request,api,signal);
    else await this.reply(work.request,api,signal);
  }
}
