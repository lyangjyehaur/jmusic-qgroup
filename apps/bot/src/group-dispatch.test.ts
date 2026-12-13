import {build} from 'esbuild';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterAll,afterEach,beforeAll,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,configureGroupBotBinding,requirePlatformRole,requireBotGroup,recordGroupBotIgnore,requireGroupMember} from '@qgroup/database';
import {defaultBotPolicy,renderBotWelcomeKeyboard,renderBotWelcome,renderBotWelcomeText} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {localPlatform,until} from '../testsupport/platform';
import {BotDispatchService} from './dispatch-business';
import {BotDispatchWorkers} from './dispatch-workers';
import {BotDispatcher} from './dispatch';
import {BotMaintenance} from './maintenance';
import {loadBotConfig} from './config';
import {QQBotAPI,type BotAPIResult} from './api';
import type {DispatchReplyAPI,GroupDispatchAuthority} from './dispatch-types';
import {createBotObserver,type LogFields} from './observability';
const a='g_'+'a'.repeat(32),moment=new Date('2026-12-06T10:00:00Z'),activity='a'.repeat(8)+'11111111';
const ok:BotAPIResult={ok:true,code:0,data:{id:'synthetic-sent'},status:200,kind:'ok',platformTrace:null};
let root:string,workerURL:URL,maintenanceWorkerURL:URL,hadFailure=false;
const cleanup:(()=>void|Promise<void>)[]=[];
beforeAll(async()=>{
 root=mkdtempSync(resolve(process.env.QGROUP_STAGE_DIR??'.','.group-dispatch-test-'));
 for(const name of ['dispatch-task','maintenance-task'])await build({entryPoints:['apps/bot/src/'+name+'.ts'],outfile:join(root,name+'.mjs'),bundle:true,platform:'node',format:'esm',external:['better-sqlite3'],logLevel:'silent'});
 workerURL=pathToFileURL(join(root,'dispatch-task.mjs'));maintenanceWorkerURL=pathToFileURL(join(root,'maintenance-task.mjs'));
});
afterEach(async context=>{if(context.task.result?.state==='fail')hadFailure=true;for(const close of cleanup.splice(0).reverse())await close();});
afterAll(()=>{if(!hadFailure)rmSync(root,{recursive:true,force:true});});
const signal=()=>new AbortController().signal;
function setup(){
 const folder=mkdtempSync(join(root,'data-')),path=join(folder,'candidate.sqlite3'),db=openDatabase(path);fixture(db);
 cleanup.push(()=>{db.close();if(!hadFailure)rmSync(folder,{recursive:true,force:true});});
 db.prepare("UPDATE events SET id=? WHERE id='listen'").run(activity);
 db.exec("UPDATE events SET starts_at='2099-12-12T08:00:00Z',deadline='2099-12-11T08:00:00Z'");
 const policy=defaultBotPolicy({enabled:false,dry_run:false,groups:null});
 db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(policy));
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')").run();
 const platform=requirePlatformRole(db,'alice','group_operations'),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
 const bind=(id:string,target:string,revision=0,appId='app',status:'active'|'disabled'='active')=>configureGroupBotBinding(db,platform,id,{provider:'qq',appId,platformGroupId:target,qqGroupNumber:null,status,revision},moment);
 bind(a,'qq-a');bind(b,'qq-b');
 db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify(policy),b);
 db.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
  VALUES(?,?,'alice','B only activity','其他','B location','2099-12-12T08:00:00Z','2099-12-11T08:00:00Z',10,'B private description','unit')`).run(b,'a'.repeat(8)+'22222222');
 const rows:LogFields[]=[],config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_DB:path,KANBAN_BOT_GROUP:'qq-a',KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_MARKDOWN:'1',KANBAN_BOT_KEYBOARD:'1',KANBAN_BOT_ALLOWED_HOSTS:'example.test'});
 const observer=createBotObserver(row=>rows.push(row)),service=new BotDispatchService(config,{}, {observer});cleanup.push(()=>service.close());
 const calls:{group:string;text:string;options:Parameters<DispatchReplyAPI['replyGroup']>[2]}[]=[],api:DispatchReplyAPI={replyGroup:async(group,text,options)=>{await options?.beforeSend?.();calls.push({group,text,options});return ok;}};
 const request=(group='qq-a',command:'活动'|'帮助'|'缩写'|'排行'='活动',argument='1')=>({group,command,argument,msgId:'message'});
 const setPolicy=(id:string,patch:Partial<typeof policy>)=>db.prepare('UPDATE bot_settings SET revision=revision+1,config_json=? WHERE group_id=?').run(JSON.stringify({...policy,...patch}),id);
 return {folder,path,db,platform,b,bind,policy,config,observer,rows,service,calls,api,request,setPolicy};
}

it('routes the actual worker public lane and button callbacks to the bound source group',async()=>{
 const s=setup(),workers=new BotDispatchWorkers(s.config,{workerURL,api:s.api,observer:s.observer});cleanup.push(()=>workers.close());
 await workers.reply(s.request('qq-a'),signal());await workers.reply(s.request('qq-b'),signal());
 expect(s.calls.map(c=>c.group)).toEqual(['qq-a','qq-b']);
 expect(JSON.stringify(s.calls[0]!.options?.keyboard)).toContain('https://example.test/?event='+activity);
 expect(s.calls[1]!.options?.markdown).toContain('B only activity');expect(JSON.stringify(s.calls[1]!.options?.keyboard)).toContain('/g/'+s.b+'/');
 expect(s.calls[0]!.options?.markdown).not.toContain('B only activity');
 let ack=0;const dispatcher=new BotDispatcher({api:{ackInteraction:async()=>{ack++;return ok;}},business:workers});cleanup.push(()=>dispatcher.close());
 await dispatcher.onDispatch({op:0,t:'INTERACTION_CREATE',s:1,id:'outer-event',d:{id:'button',type:11,group_openid:'qq-b',data:{resolved:{button_data:'/活动 1'}}}},signal());await dispatcher.drain();
 expect(ack).toBe(1);expect(s.calls.at(-1)?.group).toBe('qq-b');expect(s.calls.at(-1)?.options?.eventId).toBe('outer-event');
 expect(s.db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({n:0});
});

it('never admits an unknown, disabled or foreign-app source through the deployment group',async()=>{
 const s=setup();
 await expect(s.service.reply(s.request('unknown','帮助',''),s.api,signal())).rejects.toThrow();
 const foreign=new BotDispatchService({...s.config,appId:'other'});cleanup.push(()=>foreign.close());
 await expect(foreign.reply(s.request('qq-a','帮助',''),s.api,signal())).rejects.toThrow();
 s.bind(s.b,'qq-b',1,'app','disabled');
 await expect(s.service.reply(s.request('qq-b','帮助',''),s.api,signal())).rejects.toThrow();
 expect(s.calls).toEqual([]);await s.service.reply(s.request('qq-a','帮助',''),s.api,signal());expect(s.calls).toHaveLength(1);
});

it('keeps observations and ignore retention within their sealed group',()=>{
 const s=setup();s.service.observe('qq-b','GROUP_ADD_ROBOT',undefined,signal());
 const bBefore=s.db.prepare('SELECT * FROM bot_groups WHERE group_id=?').get(s.b),context=requireBotGroup(s.db,'app','qq-a');
 for(let i=0;i<120;i++)recordGroupBotIgnore(s.db,context,'duplicate','unit');
 expect(s.db.prepare('SELECT * FROM bot_groups WHERE group_id=?').get(s.b)).toEqual(bBefore);
 expect(s.db.prepare('SELECT count(*) AS n FROM bot_group_ignores WHERE group_id=?').get(a)).toEqual({n:100});
 expect(s.db.prepare('SELECT group_id FROM bot_groups WHERE group_id=?').get(s.b)).toEqual({group_id:s.b});
 expect(()=>recordGroupBotIgnore(s.db,requireGroupMember(s.db,a,'alice'),'duplicate','unit')).toThrow();
 expect(()=>s.service.observe('unknown','GROUP_ADD_ROBOT',undefined,signal())).toThrow();
});

it('rechecks the captured group and resource authority after delayed token acquisition',async()=>{
 for(const change of ['policy','binding','private','group'] as const){
  const s=setup();let tokenRequested=false,posts=0,release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
  const platform=await localPlatform((request,response)=>{
   if(request.url==='/app/getAppAccessToken'){tokenRequested=true;void held.then(()=>response.end('{"access_token":"synthetic","expires_in":7200}'));return;}
   if(request.url?.endsWith('/messages'))posts++;response.end('{}');
  });cleanup.push(()=>platform.close());
  const api=new QQBotAPI({...s.config,apiBase:platform.base},{tokenHosts:[platform.base]});cleanup.push(()=>api.close());
  const workers=new BotDispatchWorkers(s.config,{workerURL,api,observer:s.observer});cleanup.push(()=>workers.close());
  const work=workers.reply(s.request(),signal());void work.catch(()=>{});await until(()=>tokenRequested,5000);
  if(change==='policy')s.setPolicy(a,{replies_enabled:false});
  else if(change==='binding')s.bind(a,'qq-a',1);
  else if(change==='private')s.db.prepare("UPDATE events SET visibility='invite' WHERE group_id=? AND id=?").run(a,activity);
  else s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(a);
  release();await work;expect(posts,change).toBe(0);
  await s.service.reply(s.request('qq-b','帮助',''),s.api,signal());expect(s.calls).toHaveLength(1);
 }
},20000);

it('requires a preparation authority for group sends and refuses policy and binding ABA',async()=>{
 const s=setup();let authority:GroupDispatchAuthority|undefined;
 await s.service.reply(s.request(),{replyGroup:async(_group,_text,options)=>{authority=options?.groupAuthority;return ok;}},signal());
 expect(authority?.resources).toEqual([{id:activity,revision:expect.any(Number)}]);
 await expect(s.service.execute({kind:'authorize',group:'qq-a'},s.api,signal())).rejects.toThrow();
 await expect(s.service.execute({kind:'authorize',group:'qq-b',authority},s.api,signal())).rejects.toThrow();
 s.setPolicy(a,{replies_enabled:false});s.setPolicy(a,{});
 await expect(s.service.execute({kind:'authorize',group:'qq-a',authority},s.api,signal())).rejects.toThrow();
 const copy={...authority!,resources:[]};s.bind(a,'qq-a',1);
 await expect(s.service.execute({kind:'authorize',group:'qq-a',authority:copy},s.api,signal())).rejects.toThrow();
});

it('carries source-group ranking keyboards and blocks stale aggregates after delayed token acquisition',async()=>{
 for(const change of ['selection','name','catalog-policy'] as const){
  const s=setup(),profile='m_'+'d'.repeat(32);
  s.db.prepare("INSERT INTO music_profiles VALUES(?,?,NULL,0,'unit',NULL)").run(a,profile);
  s.db.prepare('INSERT INTO music_selections VALUES(?,?,?,?,?)').run(a,profile,'sub-0',4,0);
  await s.service.reply(s.request('qq-a','排行',''),s.api,signal());
  expect(s.calls[0]!.options?.groupAuthority?.catalogDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(s.calls[0]!.options?.keyboard).toMatchObject({content:{rows:[{buttons:[{action:{data:'https://example.test/music?explorer=popular'}}]}]}});
  let tokenRequested=false,posts=0,release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
  const platform=await localPlatform((request,response)=>{
   if(request.url==='/app/getAppAccessToken'){tokenRequested=true;void held.then(()=>response.end('{"access_token":"synthetic","expires_in":7200}'));return;}
   if(request.url?.endsWith('/messages'))posts++;response.end('{}');
  });cleanup.push(()=>platform.close());
  const api=new QQBotAPI({...s.config,apiBase:platform.base},{tokenHosts:[platform.base]});cleanup.push(()=>api.close());
  const workers=new BotDispatchWorkers(s.config,{workerURL,api,observer:s.observer});cleanup.push(()=>workers.close());
  const work=workers.reply(s.request('qq-a','排行',''),signal());void work.catch(()=>{});await until(()=>tokenRequested,5000);
  if(change==='selection')s.db.prepare('DELETE FROM music_selections WHERE group_id=? AND profile_id=?').run(a,profile);
  else if(change==='name')s.db.prepare('UPDATE music_entries SET name=? WHERE group_id=? AND id=?').run('changed',a,'sub-0');
  else{const row=s.db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(a) as {policy_json:string};s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify({...JSON.parse(row.policy_json),publicMusicCatalog:false}),a);}
  release();await work;expect(posts,change).toBe(0);
 }
},20000);

it('retains the exact original welcome reply and keeps new-group welcome links scoped',async()=>{
 const s=setup();s.setPolicy(a,{enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:false,welcome:true}],welcome_message:'A welcome'});
 const workers=new BotDispatchWorkers(s.config,{workerURL,api:s.api,observer:s.observer});cleanup.push(()=>workers.close());
 await workers.welcome({group:'qq-a',member:'member',timestamp:1785600000},signal());
 expect(s.calls).toHaveLength(1);
 const mention=s.policy.welcome_mention?'<qqbot-at-user id="member" />':'';
 expect(s.calls[0]!.text).toBe(renderBotWelcomeText('A welcome',mention,s.policy.welcome_title));
 expect(s.calls[0]!.options?.markdown).toBe(renderBotWelcome('A welcome','https://example.test',mention,{title:s.policy.welcome_title,keyboard:true}));
 expect(s.calls[0]!.options?.keyboard).toEqual(renderBotWelcomeKeyboard('https://example.test'));
});

it('renders new-group welcome links and reserves platform and per-group pacing before the POST',async()=>{
 const s=setup();s.setPolicy(a,{enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:false,welcome:true}],welcome_message:'A welcome'});
 s.setPolicy(s.b,{enabled:true,groups:[{id:'qq-b',name:'',replies:true,broadcast:false,welcome:true}],welcome_title:'B title',welcome_message:'B welcome'});
 s.db.prepare('UPDATE bot_platform_pacing SET min_interval_seconds=3600 WHERE id=1').run();
 const workers=new BotDispatchWorkers(s.config,{workerURL,api:s.api,observer:s.observer});cleanup.push(()=>workers.close());
 await workers.welcome({group:'qq-b',member:'member',timestamp:1785600000},signal());
 expect(s.calls).toHaveLength(1);expect(s.calls[0]!.text).toContain('B title');expect(s.calls[0]!.text).toContain('B welcome');expect(s.calls[0]!.options?.markdown).toContain('## B title');expect(JSON.stringify(s.calls[0]!.options?.keyboard)).toContain('/g/'+s.b+'/welcome');
 expect(s.calls[0]!.options?.keyboard).toEqual(renderBotWelcomeKeyboard('https://example.test/g/'+s.b));
 const bBefore=s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(s.b);
 await workers.welcome({group:'qq-a',member:'member',timestamp:1785600001},signal());expect(s.calls).toHaveLength(1);
 expect(s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(s.b)).toEqual(bBefore);
 expect(s.db.prepare('SELECT last_attempt_at FROM group_bot_runtime WHERE group_id=?').get(a)).toEqual({last_attempt_at:null});
});

it('fences abbreviation continuations by app, internal group and binding revision',async()=>{
 const s=setup(),service=new BotDispatchService({...s.config,abbreviationPageBytes:8}, {},{observer:s.observer,abbreviationRequest:async()=>Buffer.from('[{"name":"long","trans":["abcdefghijklmnopqrstuv"]}]')});cleanup.push(()=>service.close());
 const sent:string[]=[],api:DispatchReplyAPI={replyGroup:async(_group,text,options)=>{await options?.beforeSend?.();sent.push(text);return {...ok,ok:false,code:40054007,kind:'permanent'};}};
 await service.reply(s.request('qq-a','缩写','long'),api,signal());
 const token=sent.map(t=>/\/缩写 继续 ([a-f0-9]{24})/.exec(t)?.[1]).find(Boolean);expect(token).toBeDefined();
 const files=readdirSync(join(s.folder,'bot-abbreviation-results')),before=files.map(file=>readFileSync(join(s.folder,'bot-abbreviation-results',file)));
 const n=sent.length;await service.reply(s.request('qq-b','缩写','继续 '+token),s.api,signal());
 expect(s.calls[0]!.text).toContain('不属于本群');expect(sent).toHaveLength(n);
 s.bind(a,'qq-a',1);await service.reply(s.request('qq-a','缩写','继续 '+token),s.api,signal());
 expect(s.calls[1]!.text).toContain('不属于本群');
 expect(files.map(file=>readFileSync(join(s.folder,'bot-abbreviation-results',file)))).toEqual(before);
});

it('starts the integrated schema 20 worker with bound group policies without claiming or delivering pending work',async()=>{
 const s=setup();let posts=0;
 s.db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,created_at) VALUES(? ,?,'event_published','startup-pending','qq-a','{}','unit')").run(a,activity);
 const pending=s.db.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all(),settings=s.db.prepare('SELECT * FROM bot_settings ORDER BY group_id').all();
 const maintenance=new BotMaintenance(s.config,{workerURL:maintenanceWorkerURL,api:{post:async()=>{posts++;throw Error('External delivery forbidden');}}});cleanup.push(async()=>{await maintenance.close(1000);});
 const policy=await maintenance.init(signal());
 expect(policy).toMatchObject({dryRun:true,groups:[{groupId:a,revision:0,state:'disabled'},{groupId:s.b,revision:0,state:'disabled'}].sort((left,right)=>left.groupId.localeCompare(right.groupId))});
 expect(policy).not.toHaveProperty('group');
 expect(s.db.prepare('SELECT group_id,deployment_group FROM group_bot_runtime ORDER BY group_id').all()).toEqual([{group_id:a,deployment_group:'qq-a'},{group_id:s.b,deployment_group:'qq-b'}].sort((left,right)=>left.group_id.localeCompare(right.group_id)));
 expect(s.db.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all()).toEqual(pending);
 expect(s.db.prepare('SELECT * FROM bot_settings ORDER BY group_id').all()).toEqual(settings);
 expect(posts).toBe(0);expect(s.calls).toEqual([]);
});
