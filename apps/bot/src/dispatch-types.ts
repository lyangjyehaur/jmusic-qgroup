import type { BotPolicyDefaults } from '@qgroup/domain';
import type { BotConfig } from './config';
import type { BotDispatchReply, BotWelcomeRequest } from './dispatch';
import type { LogFields } from './observability';
import type { BotAPIResult, QQBotAPI } from './api';
import type { APIObject } from './protocol';
import type { MessageObservation } from './identity-diagnostics';
export type DispatchConfig=Pick<BotConfig,'appId'|'database'|'liveDatabase'|'group'|'dryRun'|'markdownReplies'|'keyboard'|'allowedLinkHosts'|'baseURL'|'sensitiveWordsFile'|'abbreviationPageBytes'|'logDirectory'>;
export type GroupDispatchAuthority=Readonly<{groupId:string;groupRevision:number;bindingRevision:number;policyRevision:number;botPolicyRevision:number;policyDigest:string;catalogDigest?:string;resources:readonly {id:string;revision:number}[]}>;
export interface DispatchReplyAPI {
 replyGroup(group:string,text:string,options?:Parameters<QQBotAPI['replyGroup']>[2]&{groupAuthority?:GroupDispatchAuthority}):Promise<BotAPIResult>;
}
export type DispatchWork={kind:'diagnose';observation:MessageObservation}|{kind:'authorize';group:string;authority?:GroupDispatchAuthority}|{kind:'authorize-welcome';group:string;authority?:GroupDispatchAuthority}|{kind:'observe';group:string;event:string;reason?:string}|{kind:'reply';request:BotDispatchReply}|{kind:'welcome';request:BotWelcomeRequest};
export type DispatchWorkerInput={qgroupDispatch:true;config:DispatchConfig;defaults:BotPolicyDefaults;lane:'public'|'abbreviation'};
export type DispatchToWorker={type:'work';id:number;work:DispatchWork}|{type:'cancel';id:number}|{type:'send-result';id:number;call:number;result?:BotAPIResult;failed?:true;blocked?:true};
export type DispatchFromWorker={type:'done';id:number;failed?:true}|{type:'log';id:number;row:LogFields}|{type:'send';id:number;call:number;group:string;text:string;authority?:GroupDispatchAuthority;options:{msgId?:string;eventId?:string;seq?:number;markdown?:string;keyboard?:APIObject}};
