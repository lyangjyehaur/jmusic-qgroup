import {answerGroupBotMusicRanking} from './music-ranking';
import {DomainError} from '@qgroup/domain';
import Database from 'better-sqlite3';
import {resolve} from 'node:path';
import {requireBotGroup,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {groupPagePath} from '@qgroup/domain';
import {groupBotActivityLink,groupBotRosterLines} from '../../api/src/group-activity-bot';
import {isOriginalSiteGroup} from '../../api/src/group-legacy-identity';
import type {PublicBotCommand} from './commands';
import { answerLiveCommand, liveDatabasePath } from './live';
import {composePublicBotReply,type BotReplyOptions} from './replies';
import {currentGroupBotEvent,groupBotCandidates,groupBotPublicCounts,groupBotPublicTasks,groupBotTogetherWaiting,groupBotAttendanceCounts,groupBotSettlement} from './group-public-queries';

/** A coherent source-group snapshot uses the exact same command templates,
 * aliases and sanitizers as the retained bot, without inferring user identity. */
export function answerGroupPublicBotCommand(db:DB,context:GroupContext,command:PublicBotCommand|null,argument='',options:BotReplyOptions={},onActivity?:(id:string)=>void) {
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='bot')throw Error('Public bot replies require a sealed QQ group binding');
  const originalSite=isOriginalSiteGroup(db,context);
  if(command==='直播')return originalSite
    ?answerLiveCommand(liveDatabasePath(db.name,options.liveDatabase),argument,options.baseURL??'https://kanban.danndann.cn',options.now??new Date(),options.allowedLinkHosts)
    :{text:'本群尚未啟用直播監控。',markdown:null,keyboard:null};
  return composePublicBotReply({
   rankingScope:originalSite?undefined:'group',
   navigation:(site,kind)=>originalSite?site+(kind==='activities'?'/activities':'/music?explorer=popular'):site+groupPagePath(context.groupId,kind==='activities'?'/activities':'/music')+(kind==='ranking'?'?explorer=popular':''),
   ranking:(argument,site)=>{try{return answerGroupBotMusicRanking(db,context,argument,site);}catch(error){if(error instanceof DomainError&&error.code==='GROUP_NOT_FOUND')return {text:'本群尚未開放詞條目錄。',markdown:null,keyboard:null};throw error;}},
   current:(argument,command,now)=>{const event=currentGroupBotEvent(db,context,argument,command,now);if(event)onActivity?.(event.id);return event;},
   candidates:(command,now)=>{const events=groupBotCandidates(db,context,command,now);for(const event of events)onActivity?.(event.id);return events;},
   counts:id=>groupBotPublicCounts(db,context,id),
   roster:event=>groupBotRosterLines(db,context,event.id),
   tasks:(event,now)=>groupBotPublicTasks(db,context,event,now),
   togetherWaiting:id=>groupBotTogetherWaiting(db,context,id),
   attendance:id=>groupBotAttendanceCounts(db,context,id),
   settlement:event=>groupBotSettlement(db,context,event.id),
   activityURL:(site,event,action)=>groupBotActivityLink(db,context,event.id,action,{baseURL:site}),
   homeURL:(site,action)=>originalSite?site+'/'+(action?'?action='+action:''):site+groupPagePath(context.groupId,'/activities')+(action?'?action='+encodeURIComponent(action):''),
  },command,argument,options);
 });
}

/** An explicit app/source-group binding is mandatory. Never create or migrate
 * a database, consult deployment_group, or fall back to an unscoped query. */
export function readGroupPublicBotReply(path:string,appId:string,platformGroupId:string,command:PublicBotCommand|null,argument='',options:BotReplyOptions={}) {
 const db=new Database(resolve(path),{readonly:true,fileMustExist:true});
 try{
  db.pragma('query_only = ON');db.pragma('busy_timeout = 5000');
  return answerGroupPublicBotCommand(db,requireBotGroup(db,appId,platformGroupId),command,argument,options);
 }finally{db.close();}
}
