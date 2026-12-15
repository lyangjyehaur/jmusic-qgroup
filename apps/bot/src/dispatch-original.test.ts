import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {defaultBotPolicy} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {BotDispatchService} from './dispatch-business';
import {loadBotConfig} from './config';
import type {DispatchReplyAPI} from './dispatch-types';
import {createBotObserver} from './observability';

const original='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z');
const cleanup:(()=>void)[]=[];
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(moment);});
afterEach(context=>{const failed=context.task.result?.state==='fail';for(const close of cleanup.splice(0).reverse())close();if(!failed)for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});else roots.splice(0);vi.useRealTimers();});
const roots:string[]=[];
function setup(missing=false,originalDeployment?:string){
 const root=mkdtempSync(join(tmpdir(),'original-dispatch-'));roots.push(root);
 const oldPath=join(root,'old.sqlite3'),path=join(root,'candidate.sqlite3'),old=openDatabase(oldPath),db=openDatabase(path);
 cleanup.push(()=>old.close(),()=>db.close());fixture(old);fixture(db);
 const policy=defaultBotPolicy({enabled:true,dry_run:false,groups:null});
 for(const source of [old,db]){source.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(policy));if(missing)source.prepare('DELETE FROM bot_runtime').run();}
 if(originalDeployment)for(const source of [old,db])source.prepare('UPDATE bot_runtime SET deployment_group=? WHERE id=1').run(originalDeployment);
 migrateGroupIsolation(db,{sourceId:'original-dispatch-unit',groupId:original,name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_BOT_GROUP:'original-target',KANBAN_DB:path,KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_MARKDOWN:'1',KANBAN_BOT_KEYBOARD:'1'});
 const oldService=new BotDispatchService({...config,database:oldPath}),service=new BotDispatchService(config);
 cleanup.push(()=>oldService.close(),()=>service.close());
 const request={group:'original-target',command:'活动' as const,argument:'',msgId:'synthetic-message'};
 const capture=()=>{const calls:unknown[]=[];const api:DispatchReplyAPI={replyGroup:async(group,text,options)=>{await options?.beforeSend?.();calls.push({group,text,msgId:options?.msgId,eventId:options?.eventId,seq:options?.seq,markdown:options?.markdown,keyboard:options?.keyboard});return {ok:true,code:0,data:{id:'synthetic'},status:200,kind:'ok',platformTrace:null};}};return {calls,api};};
 return {root,old,db,policy,config,oldService,service,request,capture};
}
const signal=()=>new AbortController().signal;

it.each([false,true])('retains original public replies without a binding or invented runtime (missing=%s)',async missing=>{
 const s=setup(missing),before=s.db.prepare('SELECT * FROM group_bot_bindings').all();
 const old=s.capture(),candidate=s.capture();
 for(const command of ['活动','帮助','我的','报名','排行'] as const){
  await s.oldService.reply({...s.request,command},old.api,signal());await s.service.reply({...s.request,command},candidate.api,signal());
 }
 expect(candidate.calls).toEqual(old.calls);expect(candidate.calls).toHaveLength(5);
 expect(s.db.prepare('SELECT * FROM group_bot_bindings').all()).toEqual(before);
 expect(s.db.prepare('SELECT count(*) n FROM groups').get()).toEqual({n:1});
 if(missing)expect(s.db.prepare('SELECT * FROM bot_runtime').all()).toEqual([]);
});

it('retains original observation and ignore rows and mirrors the administration projection',()=>{
 const s=setup();s.oldService.observe('original-target','GROUP_ADD_ROBOT','duplicate',signal());s.service.observe('original-target','GROUP_ADD_ROBOT','duplicate',signal());
 expect(s.db.prepare('SELECT * FROM bot_groups ORDER BY group_id').all()).toEqual(s.old.prepare('SELECT * FROM bot_groups ORDER BY group_id').all());
 expect(s.db.prepare('SELECT * FROM bot_group_ignores ORDER BY id').all()).toEqual(s.old.prepare('SELECT * FROM bot_group_ignores ORDER BY id').all());
 expect(s.db.prepare('SELECT platform_group_id AS group_id,first_seen,last_seen,last_event,membership FROM group_bot_observations WHERE group_id=? ORDER BY platform_group_id').all(original))
  .toEqual(s.db.prepare('SELECT group_id,first_seen,last_seen,last_event,membership FROM bot_groups ORDER BY group_id').all());
 expect(s.db.prepare('SELECT platform_group_id AS group_id,reason,created_at FROM group_bot_ignore_history WHERE group_id=? ORDER BY id').all(original))
  .toEqual(s.db.prepare('SELECT group_id,reason,created_at FROM bot_group_ignores ORDER BY id').all());
});

it.each(['active','disabled'] as const)('requires scoped authority as soon as a second group exists (%s)',async status=>{
 const s=setup(),other=provisionGroup(s.db,{name:'Other',adminUserIds:['alice']},'offline:unit',moment).id;
 if(status==='disabled')s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(other);
 const before=s.db.prepare('SELECT * FROM bot_groups ORDER BY group_id').all(),candidate=s.capture();
 await expect(s.service.reply(s.request,candidate.api,signal())).rejects.toThrow();expect(candidate.calls).toEqual([]);
 expect(()=>s.service.observe('original-target','GROUP_ADD_ROBOT','duplicate',signal())).toThrow();
 expect(s.db.prepare('SELECT * FROM bot_groups ORDER BY group_id').all()).toEqual(before);
});

it.each(['disabled','foreign-app','replaced'] as const)('does not bypass a revoked or changed original binding (%s)',async change=>{
 const s=setup(),candidate=s.capture();
 s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq',?,?,NULL,?,1,'unit')").run(original,change==='foreign-app'?'other':'app',change==='replaced'?'replacement':'original-target',change==='disabled'?'disabled':'active');
 await expect(s.service.reply(s.request,candidate.api,signal())).rejects.toThrow();expect(candidate.calls).toEqual([]);
});

it('rechecks the original namespace between reply preparation and send',async()=>{
 const s=setup();let prepared=false,sent=0;
 const observer=createBotObserver(row=>{
  if(row.event!=='reply_prepared')return;
  prepared=true;const other=provisionGroup(s.db,{name:'Other',adminUserIds:['alice']},'offline:unit',moment).id;
  s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(other);
 });
 const service=new BotDispatchService(s.config,{}, {observer});cleanup.push(()=>service.close());
 const api:DispatchReplyAPI={replyGroup:async()=>{sent++;throw Error('Unexpected send');}};
 await expect(service.reply(s.request,api,signal())).rejects.toThrow('Original dispatch scope changed');
 expect(prepared).toBe(true);expect(sent).toBe(0);
});

it('preserves original suppression and does not synthesize dispatch or delivery authority',async()=>{
 const s=setup(),old=s.capture(),candidate=s.capture();
 for(const source of [s.old,s.db])source.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({...s.policy,replies_enabled:false}));
 await s.oldService.reply(s.request,old.api,signal());await s.service.reply(s.request,candidate.api,signal());
 expect(candidate.calls).toEqual(old.calls);expect(candidate.calls).toEqual([]);
 for(const table of ['group_bot_bindings','group_original_bot_handovers','group_delivery_contracts'])expect(s.db.prepare('SELECT count(*) n FROM '+table).get()).toEqual({n:0});
});

it.each(['disabled','foreign-app','replaced'] as const)('keeps a retained original deployment from bypassing a changed binding (%s)',async change=>{
 const s=setup(false,'original-target'),candidate=s.capture();
 expect(s.db.prepare('SELECT deployment_group FROM group_original_bot_sources WHERE group_id=?').get(original)).toEqual({deployment_group:'original-target'});
 s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq',?,?,NULL,?,1,'unit')").run(original,change==='foreign-app'?'other':'app',change==='replaced'?'replacement':'original-target',change==='disabled'?'disabled':'active');
 await expect(s.service.execute({kind:'authorize',group:'original-target'},candidate.api,signal())).rejects.toThrow();
 await expect(s.service.reply(s.request,candidate.api,signal())).rejects.toThrow();expect(candidate.calls).toEqual([]);
});

it('rechecks a retained original deployment when its binding changes after reply preparation',async()=>{
 const s=setup(false,'original-target');let prepared=false,sent=0;
 s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app','original-target',NULL,'active',1,'unit')").run(original);
 const observer=createBotObserver(row=>{
  if(row.event!=='reply_prepared')return;
  prepared=true;s.db.prepare("UPDATE group_bot_bindings SET platform_group_id='replacement',revision=revision+1 WHERE group_id=?").run(original);
 });
 const service=new BotDispatchService(s.config,{}, {observer});cleanup.push(()=>service.close());
 const api:DispatchReplyAPI={replyGroup:async()=>{sent++;throw Error('Unexpected send');}};
 await expect(service.reply(s.request,api,signal())).rejects.toThrow('Original dispatch scope changed');
 expect(prepared).toBe(true);expect(sent).toBe(0);
});
