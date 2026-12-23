import Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { openDatabase, migrateGroupIsolation, requirePlatformRole, configureGroupBotBinding, recordBotDeployment, confirmOriginalBotHandover } from '@qgroup/database';
import { defaultBotPolicy } from '@qgroup/domain';
import { fixture } from '../../api/testsupport/fixture';
import { LiveStore } from '../../api/src/live-store';
import { LiveBotConsumer } from './live-consumer';
import { loadBotConfig } from './config';
import {createBotObserver} from './observability';
import type { BotAPIResult } from './api';

const cleanup:(()=>void)[]=[];
afterEach(()=>{for(const close of cleanup.splice(0).reverse())close();});
function setup(uncertain=false,rich=false) {
 const root=mkdtempSync(join(tmpdir(),'sealed-live-')),path=join(root,'board.sqlite3'),db=openDatabase(path),group='g_'+'a'.repeat(32),now=Date.now()-10000;
 fixture(db);db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false,groups:null,min_interval_seconds:10})));
 recordBotDeployment(db,'original-target');
 migrateGroupIsolation(db,{sourceId:'sealed-live-unit',groupId:group,name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date());
 db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')").run();
 const admin=requirePlatformRole(db,'alice','group_operations');
 configureGroupBotBinding(db,admin,group,{provider:'qq',appId:'app',platformGroupId:'original-target',qqGroupNumber:null,status:'active',revision:0},new Date());
 const source=db.prepare('SELECT source_id,source_digest,config_json,deployment_group FROM group_original_bot_sources WHERE group_id=?').get(group) as {source_id:string;source_digest:string;config_json:string;deployment_group:string};
 confirmOriginalBotHandover(db,admin,{groupId:group,sourceId:source.source_id,sourceDigest:source.source_digest,appId:'app',platformGroupId:'original-target',bindingRevision:1,sourcePolicyDigest:createHash('sha256').update(source.config_json).digest('hex'),sourceDeploymentGroup:source.deployment_group},new Date());
 const config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_DB:path,KANBAN_BOT_GROUP:'original-target',KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_ALLOWED_HOSTS:'example.test',KANBAN_BOT_MARKDOWN:rich?'1':'0',KANBAN_BOT_KEYBOARD:rich?'1':'0'});
 const store=new LiveStore(join(root,'live-monitor.sqlite3'));
 const snapshot={roomId:5440,uid:1,name:'Streamer',title:'Title',coverSource:rich?'https://i0.hdslb.com/bfs/live/cover.jpg':'',liveStatus:0 as const,checkedAt:new Date(now-1).toISOString()};
 store.add(snapshot);store.lease('owner',now);store.bindNotificationTarget('original-target');
 store.setNotifications('admin',randomUUID(),{enabled:true,revision:1},now);
 store.update({...snapshot,liveStatus:1,checkedAt:new Date(now).toISOString()},'owner',1,now);
 const result:BotAPIResult={ok:true,code:0,status:200,data:{id:'isolated'},kind:'ok',platformTrace:null};
 const post=vi.fn(async(_path:string,_body:Record<string,unknown>,_signal?:AbortSignal,before?:()=>void)=>{before?.();if(uncertain)throw Error('Unknown platform result');return result;});
 const events:Record<string,unknown>[]=[];const consumer=new LiveBotConsumer(db,config,{post},{},createBotObserver(row=>events.push(row)));
 cleanup.push(()=>db.close(),()=>store.close(),()=>consumer.close());
 const rows=()=>{const read=new Database(join(root,'live-monitor.sqlite3'),{readonly:true});try{return read.prepare('SELECT status,request_started FROM live_bot_outbox ORDER BY id').all();}finally{read.close();}};
 return {db,store,consumer,post,rows,group,admin,events,config};
}
it('sends a cover and a direct room button without a visible URL while keeping the global host setting',async()=>{
 const s=setup(false,true);
 expect(await s.consumer.poll(new AbortController().signal),JSON.stringify(s.events)).toMatchObject({sent:1});
 const body=s.post.mock.calls[0]![1] as {msg_type:number;markdown:{content:string};keyboard:{content:{rows:{buttons:{action:{data:string}}[]}[]}}};
 expect(body.msg_type).toBe(2);
 expect(body.markdown.content).toContain('![直播封面 #640px #360px](https://i0.hdslb.com/bfs/live/cover.jpg)');
 expect(body.markdown.content.replace(/!\[[^\]]*\]\([^)]*\)/g,'')).toBe('\nStreamer 开播了\nTitle');
 expect(body.keyboard.content.rows[0]!.buttons[0]!.action.data).toBe('https://live.bilibili.com/5440');
 expect(s.config.allowedLinkHosts).toEqual(['example.test']);
 expect(s.rows()).toEqual([{status:'sent',request_started:1}]);
});
it('delivers once through the original sealed binding and leaves activity work unchanged',async()=>{
 const s=setup(),before=s.db.prepare('SELECT * FROM bot_outbox').all();
 expect(await s.consumer.poll(new AbortController().signal),JSON.stringify(s.events)).toMatchObject({sent:1});
 expect(s.post).toHaveBeenCalledOnce();expect(s.post.mock.calls[0]![0]).toBe('/v2/groups/original-target/messages');
 expect(s.rows()).toEqual([{status:'sent',request_started:1}]);
 await s.consumer.poll(new AbortController().signal);expect(s.post).toHaveBeenCalledOnce();
 expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(before);
});
it('preserves an uncertain platform result and never automatically retries it',async()=>{
 const s=setup(true);await s.consumer.poll(new AbortController().signal);
 expect(s.rows()).toEqual([{status:'skipped',request_started:1}]);
 await s.consumer.poll(new AbortController().signal);expect(s.post).toHaveBeenCalledOnce();
});
it('does not forward queued notices after rebinding the original group',async()=>{
 const s=setup();
 configureGroupBotBinding(s.db,s.admin,s.group,{provider:'qq',appId:'app',platformGroupId:'changed-target',qqGroupNumber:null,status:'active',revision:1},new Date());
 await s.consumer.poll(new AbortController().signal);expect(s.post).not.toHaveBeenCalled();
 expect(s.rows()).toEqual([{status:'pending',request_started:0}]);
});

it('shares original activity pacing without spending a failed live attempt',async()=>{
 const s=setup();s.db.prepare('UPDATE bot_runtime SET last_attempt_at=? WHERE id=1').run(new Date().toISOString());
 const before=s.db.prepare('SELECT * FROM bot_runtime').get();
 expect(await s.consumer.poll(new AbortController().signal),JSON.stringify(s.events)).toMatchObject({deferred:1});
 expect(s.post).not.toHaveBeenCalled();expect(s.rows()).toEqual([{status:'pending',request_started:0}]);
 expect(s.db.prepare('SELECT * FROM bot_runtime').get()).toEqual(before);
});
