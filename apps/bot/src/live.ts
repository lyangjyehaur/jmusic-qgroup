import { dirname, resolve } from 'node:path';
import { botBroadcastTarget, botExcerpt, botHasUnapprovedLink, botPlainText, renderBotLinkKeyboard } from '@qgroup/domain';
import type { BotPolicy } from '@qgroup/contracts';
import { LiveStore } from '../../api/src/live-store';
import { liveView } from '../../api/src/live-monitor';
import { noticeOf } from '../../api/src/live-notifications-store';
import { liveCoverSource } from '../../api/src/bilibili-provider';
import type { BotConfig } from './config';
import type { PublicBotReply } from './replies';
import type { OutboxRow } from './outbox-store';

export const liveDatabasePath = (database:string,configured?:string) => configured || resolve(dirname(database),'live-monitor.sqlite3');
export const BOT_LIVE_HELP='/直播  查看监控名单中正在直播的直播间（支持 /live）';
const label=(text:string,limit:number)=>botExcerpt(botPlainText(text.replace(/https?:\/\/\S+/gi,'').replace(/<@!?[^>]*>/g,'')),limit);
const roomURL=(roomId:number,site:string,hosts:readonly string[])=>{
  const direct='https://live.bilibili.com/'+roomId;
  return botHasUnapprovedLink(direct,hosts)?site+'/beta/live':direct;
};
const liveCoverHosts=['i0.hdslb.com','i1.hdslb.com','i2.hdslb.com'];
/** These fixed destinations apply only to live notices, not other bot messages. */
export function liveNoticeConfig(config:BotConfig):BotConfig {
  return {...config,allowedLinkHosts:[...new Set([...config.allowedLinkHosts,'live.bilibili.com',...liveCoverHosts])]};
}
const noticeCover=(source:string)=>{
  const url=liveCoverSource(source);
  if(!url||!liveCoverHosts.includes(new URL(url).hostname))return '';
  return url.replace(/[()[\]\\]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
};
/** Existing web snapshots only. Reading a command never starts or migrates a monitor. */
export function answerLiveCommand(path:string,argument:string,site:string,now:Date,hosts:readonly string[]=[]):PublicBotReply {
  const entrance=site+'/beta/live',links:[string,string][]=[];
  const reply=(text:string):PublicBotReply=>({text,markdown:text,keyboard:renderBotLinkKeyboard([...links,['查看直播列表',entrance]])});
  if(argument&&!/^[1-9]\d{0,3}$/.test(argument))return reply('请发送 /直播 查看正在直播的列表，或 /直播 页码。');
  let store:LiveStore|undefined;
  try {
    store=new LiveStore(path,{readonly:true,existing:true});
    const view=liveView(store,false,now.getTime());
    if(!view.monitoring)return reply('直播监控暂时未连接，无法确认开播状态。\n'+entrance);
    if(!view.items.length)return reply((view.unavailable?'目前没有已确认正在直播的直播间；'+view.unavailable+' 个直播间状态待确认。':'目前没有正在直播的监控直播间。')+'\n'+entrance);
    const page=Number(argument||'1'),pages=Math.ceil(view.items.length/8);
    if(page>pages)return reply('目前共 '+pages+' 页，请发送 /直播 1 重新查询。');
    const lines=['正在直播（'+view.items.length+'）'];
    for(const room of view.items.slice((page-1)*8,page*8)){
      const name=label(room.name,60)||'直播间 '+room.roomId,title=label(room.title,120)||'未取得标题',url=roomURL(room.roomId,site,hosts);
      lines.push(name+' · '+title,url);if(url!==entrance)links.push([name,url]);
    }
    if(view.unavailable)lines.push(view.unavailable+' 个直播间状态待确认。');
    if(pages>1)lines.push('第 '+page+'/'+pages+' 页'+(page<pages?'；下一页：/直播 '+(page+1):''));
    return reply(lines.join('\n'));
  }catch{return reply('直播监控暂时不可用，请稍后重试。\n'+entrance);}
  finally{store?.close();}
}
export function liveNoticeSkipReason(store:LiveStore,row:OutboxRow,policy:BotPolicy,config:BotConfig,now:Date):string|null {
  if(row.kind!=='live_started'||row.channel!=='group'||row.event_id||row.poll_id)return '直播通知格式无效';
  const target=botBroadcastTarget(policy,config.group);
  if(!policy.enabled)return '后台已关闭群通知';
  if(!target||!row.target||row.target!==target)return '直播通知目标群已变更或未设置';
  const settings=store.notifications();
  let notice;try{notice=noticeOf(row);}catch{return '直播通知格式无效';}
  if(!settings.enabled||settings.revision!==notice.notificationRevision)return '直播通知已关闭或设置已变更';
  if(now.getTime()<notice.startedAt||now.getTime()>notice.expiresAt)return '开播通知已过期';
  if(store.session(notice.roomId)!==notice.sessionId||!liveView(store,false,now.getTime()).items.some(room=>room.roomId===notice.roomId))return '直播已结束、停用或状态未确认';
  return null;
}
export function prepareLiveNotice(store:LiveStore,row:OutboxRow,config:BotConfig) {
  const notice=noticeOf(row),snapshot=store.get(notice.roomId)?.snapshot;if(!snapshot)return null;
  const name=label(snapshot.name,60)||'直播间 '+notice.roomId,title=label(snapshot.title,120)||'未取得标题';
  const url='https://live.bilibili.com/'+notice.roomId;
  const text=name+' 开播了\n'+title+(config.keyboard?'':'\n'+url);
  const cover=config.markdownReplies?noticeCover(snapshot.coverSource):'';
  const markdown_text=(cover?'![直播封面 #640px #360px]('+cover+')\n':'')+text;
  return {text,msg_type:0,markdown_text,...(config.keyboard?{keyboard:renderBotLinkKeyboard([['进入直播',url]])}:{})};
}
