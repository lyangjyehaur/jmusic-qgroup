import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, readBotPolicy } from '@qgroup/database';
import { defaultBotPolicy } from '@qgroup/domain';
import { fixture } from '../../api/testsupport/fixture';
import { LiveStore, type Snapshot } from '../../api/src/live-store';
import { LIVE_NOTICE_TTL_MS } from '../../api/src/live-notifications-store';
import { BotOutboxWorker } from './outbox';
import { loadBotConfig } from './config';
import { answerLiveCommand, liveNoticeConfig, liveNoticeSkipReason, prepareLiveNotice } from './live';
import { readPublicBotReply } from './replies';
import { parseBotCommand } from './commands';
import type { OutboxRow } from './outbox-store';
import type { APIObject } from './protocol';
import type { BotAPIResult } from './api';
import { outboxBody } from './outbox-planning';

const cleanups:(()=>void)[]=[];
afterEach(()=>{for(const cleanup of cleanups.splice(0).reverse())cleanup();});
const result=(status=200):BotAPIResult=>({ok:status===200,code:status===200?0:500,status,data:status===200?{id:'synthetic-message'}:{},kind:status===200?'ok':'transient',platformTrace:null});
function setup(){
  const root=mkdtempSync(join(process.env.QGROUP_STAGE_DIR??tmpdir(),'live-bot-'));cleanups.push(()=>rmSync(root,{recursive:true,force:true}));
  const db=openDatabase(join(root,'board.sqlite3'));fixture(db);cleanups.push(()=>db.close());
  const policy=defaultBotPolicy({enabled:true,dry_run:false,groups:[{id:'synthetic-group',name:'',replies:true,broadcast:true}]});
  db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(policy));
  const config=loadBotConfig({KANBAN_DB:join(root,'board.sqlite3'),KANBAN_BOT_GROUP:'synthetic-group',KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_ALLOWED_HOSTS:'example.test,live.bilibili.com',KANBAN_BOT_LOG_DIR:join(root,'logs')});
  const file=join(root,'live-monitor.sqlite3');let store=new LiveStore(file);cleanups.push(()=>store.close());
  let now=Date.parse('2026-12-20T10:00:00.000Z');
  const snapshot=(status:0|1|2=0,roomId=5440):Snapshot=>({roomId,uid:1,name:'主播',title:'旧标题',coverSource:'',liveStatus:status,checkedAt:new Date(now).toISOString()});
  store.add(snapshot());store.lease('owner',now);store.bindNotificationTarget('synthetic-group');
  const advance=(ms:number)=>{now+=ms;store.lease('owner',now);};
  const notifications=(enabled:boolean)=>store.setNotifications('admin',randomUUID(),{enabled,revision:store.notifications().revision},now);
  const update=(status:0|1|2,title='旧标题',roomId=5440)=>store.update({...snapshot(status,roomId),title},'owner',store.get(roomId)!.revision,now);
  const rows=()=>{const read=new Database(file,{readonly:true,fileMustExist:true});try{return read.prepare('SELECT * FROM live_bot_outbox ORDER BY id').all() as (OutboxRow&{request_started:number;last_error:string;simulated_at:string|null})[];}finally{read.close();}};
  const post=vi.fn(async(_path:string,_body:APIObject,_signal?:AbortSignal,before?:()=>void)=>{before?.();return result();});
  const worker=()=>new BotOutboxWorker(db,config,{post},{now:()=>new Date(now),storage:store.outbox(),skipReason:(row,settings,time)=>liveNoticeSkipReason(store,row,settings,config,time),prepare:row=>prepareLiveNotice(store,row,config)});
  const restart=()=>{store.release('owner');store.close();store=new LiveStore(file,{existing:true});store.lease('owner',now);};
  return{db,config,file,store:()=>store,advance,notifications,update,rows,post,worker,restart,snapshot,now:()=>new Date(now),policy:()=>readBotPolicy(db).config};
}
describe('beta live bot queries and durable notifications',()=>{
  it('omits the body URL with a direct room button, preserves plain delivery and ignores unsafe covers',()=>{
    const s=setup();s.notifications(true);s.update(1);s.advance(10000);
    s.config.keyboard=true;s.config.markdownReplies=true;s.config.allowedLinkHosts=['example.test'];
    const prepare=(coverSource:string)=>{
      const room=s.store().get(5440)!;
      const get=vi.spyOn(s.store(),'get').mockReturnValueOnce({...room,snapshot:{...s.snapshot(1),coverSource}});
      try{return prepareLiveNotice(s.store(),s.rows()[0]!,s.config)!;}
      finally{get.mockRestore();}
    };
    const card=prepare('https://i0.hdslb.com/bfs/live/cover.jpg');
    expect(card.text).toBe('主播 开播了\n旧标题');
    expect(card.keyboard!.content.rows[0]!.buttons[0]!.action.data).toBe('https://live.bilibili.com/5440');
    expect(outboxBody(card,true,liveNoticeConfig(s.config).allowedLinkHosts).body?.msg_type).toBe(2);
    for(const cover of ['', 'https://evil.test/cover.jpg','https://i0.hdslb.com.evil.test/cover.jpg','https://user@i0.hdslb.com/cover.jpg'])expect(prepare(cover).markdown_text).toBe(card.text);
    const escaped=prepare('https://i0.hdslb.com/bfs/live/a(b).jpg');
    expect(escaped.markdown_text).toContain('a%28b%29.jpg');
    s.config.keyboard=false;s.config.markdownReplies=false;
    const plain=prepare('https://i0.hdslb.com/bfs/live/cover.jpg');
    expect(plain.text).toBe('主播 开播了\n旧标题\nhttps://live.bilibili.com/5440');
    expect(plain.markdown_text).toBe(plain.text);expect(plain.keyboard).toBeUndefined();
  });
  it('parses both aliases and gives a useful response without creating missing live storage',()=>{
    const s=setup(),missing=join(s.file,'missing.sqlite3');
    expect(parseBotCommand('<@BOT> ／直播')).toEqual(['直播','']);expect(parseBotCommand('/live 2')).toEqual(['直播','2']);
    expect(answerLiveCommand(missing,'','https://example.test',s.now()).text).toContain('暂时不可用');expect(existsSync(missing)).toBe(false);
  });
  it('queries only fresh live monitored rooms, supports pages and handles unknown status separately',()=>{
    const s=setup();s.update(1,'新标题');
    const reply=readPublicBotReply(s.config.database,'直播','',{baseURL:s.config.baseURL,now:s.now(),allowedLinkHosts:s.config.allowedLinkHosts});
    expect(reply.text).toContain('主播 · 新标题');expect(reply.text).toContain('https://live.bilibili.com/5440');expect(reply.keyboard).not.toBeNull();
    for(let id=6000;id<6008;id++)s.store().add(s.snapshot(1,id));
    expect(answerLiveCommand(s.file,'2',s.config.baseURL,s.now()).text).toContain('第 2/2 页');
    expect(answerLiveCommand(s.file,'3',s.config.baseURL,s.now()).text).toContain('共 2 页');
    expect(answerLiveCommand(s.file,'oops',s.config.baseURL,s.now()).text).toContain('/直播 页码');
    const fallback=answerLiveCommand(s.file,'',s.config.baseURL,s.now(),['example.test']);expect(fallback.text).not.toContain('live.bilibili.com');expect(fallback.text).toContain('/beta/live');
    s.advance(360001);const unknown=answerLiveCommand(s.file,'',s.config.baseURL,s.now());expect(unknown.text).toContain('状态待确认');expect(unknown.text).not.toContain('主播');
  });
  it('does not catch up on enable/add/restart, emits once per observed session and uses updated title',async()=>{
    const s=setup();s.update(1);s.notifications(true);expect(s.rows()).toHaveLength(0);
    s.store().add(s.snapshot(1,6000));s.restart();s.update(1);expect(s.rows()).toHaveLength(0);
    s.advance(1);s.update(0);s.advance(1);s.update(1);s.update(1);s.update(1,'最新标题');expect(s.rows()).toHaveLength(1);
    s.advance(10000);const worker=s.worker();expect((await worker.pollOnce()).sent).toBe(1);expect(s.post).toHaveBeenCalledOnce();expect(s.post.mock.calls[0]![1].content).toContain('最新标题');
    s.restart();s.update(1);await s.worker().pollOnce();expect(s.post).toHaveBeenCalledOnce();
    s.update(0);s.update(1);s.advance(10000);expect((await s.worker().pollOnce()).sent).toBe(1);expect(s.rows()).toHaveLength(2);
    expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toHaveLength(0);
  });
  it('baselines stale offline snapshots and never turns lookup errors or repeated live events into new sessions',()=>{
    const s=setup();s.notifications(true);s.advance(360001);s.update(1);expect(s.rows()).toHaveLength(0);
    s.store().state(5440,'owner',1,s.now().getTime(),'disconnected','unavailable');s.update(1);expect(s.rows()).toHaveLength(0);
    s.update(0);s.update(1);expect(s.rows()).toHaveLength(1);
    expect(s.store().update({...s.snapshot(1),title:'late'},'other',1,s.now().getTime())).toBe(false);expect(s.rows()).toHaveLength(1);
  });
  it.each(['disabled','room-disabled','expired','group-changed','new-session'] as const)('skips %s notices without platform requests',async mode=>{
    const s=setup();s.notifications(true);s.update(1);s.advance(10000);
    if(mode==='disabled')s.notifications(false);
    if(mode==='room-disabled')s.store().set(5440,1,false,0);
    if(mode==='expired')s.advance(LIVE_NOTICE_TTL_MS);
    if(mode==='group-changed')s.db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({...s.policy(),groups:[{id:'different-group',name:'',replies:true,broadcast:true}]}));
    if(mode==='new-session'){s.update(0);s.update(1);}
    expect((await s.worker().pollOnce()).skipped).toBe(1);expect(s.post).not.toHaveBeenCalled();expect(s.rows()[0]!.status).toBe('skipped');
  });
  it('keeps transient retry durable, simulates without delivery and never replays an uncertain response',async()=>{
    const s=setup();s.notifications(true);s.update(1);s.advance(10000);
    s.post.mockImplementationOnce(async(_path,_body,_signal,before)=>{before?.();return result(500);});
    expect((await s.worker().pollOnce()).claimed).toBe(1);expect(s.rows()[0]).toMatchObject({status:'pending',attempts:1,request_started:0});
    s.advance(16000);expect((await s.worker().pollOnce()).sent).toBe(1);
    s.update(0);s.update(1);s.advance(10000);s.config.dryRun=true;s.db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({...s.policy(),dry_run:true}));
    expect((await s.worker().pollOnce()).simulated).toBe(1);expect(s.rows()[1]!.simulated_at).not.toBeNull();expect(s.post).toHaveBeenCalledTimes(2);
    s.config.dryRun=false;s.db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({...s.policy(),dry_run:false}));s.update(0);s.update(1);s.advance(10000);
    s.post.mockImplementationOnce(async(_path,_body,_signal,before)=>{before?.();return{...result(202),code:null,kind:'unconfirmed',data:{_unconfirmed_http:202}};});
    expect((await s.worker().pollOnce()).skipped).toBe(1);s.restart();s.advance(16000);await s.worker().pollOnce();expect(s.post).toHaveBeenCalledTimes(3);
  });
  it('rechecks live settings at the final platform boundary and protects uncertain crash claims',async()=>{
    const s=setup();s.notifications(true);s.update(1);s.advance(10000);
    s.post.mockImplementationOnce(async(_path,_body,_signal,before)=>{s.notifications(false);before?.();return result();});
    expect((await s.worker().pollOnce()).skipped).toBe(1);expect(s.rows()[0]!.status).toBe('skipped');
    s.notifications(true);s.update(0);s.update(1);s.advance(10000);
    const storage=s.store().outbox(),claim=storage.claim(s.now(),30,10)[0]!;storage.beforeRequest(claim);s.restart();s.advance(31000);
    expect(s.store().outbox().claim(s.now(),30,10)).toHaveLength(0);expect(s.rows()[1]!.last_error).toContain('未確認');
    s.advance(31*86400000);s.store().pruneNotices(s.now().getTime());expect(s.rows()).toHaveLength(1);expect(s.rows()[0]!.last_error).toContain('未確認');
  });
  it('does not automatically retry a connection exception after a platform request began',async()=>{
    const s=setup();s.notifications(true);s.update(1);s.advance(10000);
    s.post.mockImplementationOnce(async(_path,_body,_signal,before)=>{before?.();throw Error('synthetic connection closed');});
    expect((await s.worker().pollOnce()).skipped).toBe(1);s.restart();s.advance(31000);await s.worker().pollOnce();expect(s.post).toHaveBeenCalledOnce();expect(s.rows()[0]!.last_error).toContain('未确认');
  });
  it('respects shared quiet hours and removes unsafe user markup and arbitrary URLs from messages',async()=>{
    const s=setup();s.notifications(true);s.update(1,'**标题** <qqbot-at-everyone /> https://evil.test/ @文本');s.advance(10000);
    const policy={...s.policy(),quiet_enabled:true,quiet_start:'00:00',quiet_end:'23:59',timezone:'UTC'};
    s.db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(policy));
    const prepared=prepareLiveNotice(s.store(),s.rows()[0]!,s.config)!;expect(prepared.text).not.toContain('evil.test');expect(prepared.text).not.toContain('qqbot-at');expect(prepared.text).not.toContain('**');
    expect((await s.worker().pollOnce()).deferred).toBe(1);expect(s.post).not.toHaveBeenCalled();
  });
});
