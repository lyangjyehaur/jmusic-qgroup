import {afterEach,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,configureGroupBotBinding,requirePlatformRole,requireBotGroup,observeBotGroup,observeGroupBotSource,recordBotIgnore,recordGroupBotIgnore,type DB} from '@qgroup/database';
import {BOT_KINDS} from '@qgroup/contracts';
import {defaultBotPolicy} from '@qgroup/domain';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {fixture} from '../testsupport/fixture';
import {hash} from './security';

const origin='https://original-bot.invalid',stamp='2026-12-10T03:37:10.000Z',groupId='g_'+'a'.repeat(32),credential='isolated-original-bot-'+'x'.repeat(40),closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const projected=(old:DB,next:DB)=>{for(const table of ['bot_settings','bot_settings_history','bot_outbox']){const cols=(old.prepare('PRAGMA table_info('+table+')').all() as {name:string}[]).map(r=>r.name).join(',');expect(next.prepare('SELECT '+cols+' FROM '+table+' WHERE group_id=? ORDER BY rowid').all(groupId)).toEqual(old.prepare('SELECT * FROM '+table+' ORDER BY rowid').all());}expect(next.prepare('SELECT * FROM auth_requests ORDER BY rowid').all()).toEqual(old.prepare('SELECT * FROM auth_requests ORDER BY rowid').all());};
async function setup(seed?:(db:DB)=>void,precutover?:(app:ReturnType<typeof createApp>,headers:Record<string,string>,db:DB)=>Promise<void>){
 const old=openDatabase(':memory:');fixture(old);old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,7,?)").run(stamp);
 old.prepare("UPDATE events SET bot_enabled=1,starts_at='2027-01-10T10:00:00+08:00',deadline='2027-01-09T10:00:00+08:00' WHERE id='listen'").run();
 old.prepare("UPDATE bot_runtime SET applied_revision=4,checked_at='prior',deployment_group='qq-a',last_attempt_at='prior-attempt' WHERE id=1").run();
 observeBotGroup(old,'qq-a','GROUP_ADD_ROBOT',stamp);recordBotIgnore(old,'qq-a','duplicate',stamp);seed?.(old);
 const options=(db:DB)=>({db,origin,now:()=>new Date(stamp),csrfSecret:'original-bot-unit',adminCredentialHash:()=>hash(credential),activityBot:{baseURL:origin,keyboard:true},activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const reference=createApp(options(old));await reference.ready();const cookie='kanban_session=fixture-alice',session=(await reference.inject({url:'/api/v2/session',headers:{cookie}})).json(),base={cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf},access=(await reference.inject({url:'/api/v2/admin/session',headers:base})).json(),headers={...base,'x-admin-csrf':access.adminCsrf};await precutover?.(reference,headers,old);
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-bot-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const app=createGroupRehearsalApp(options(db)).app;await app.ready();closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const get=(path='/admin/bot',patch:Record<string,string>={},target=app)=>target.inject({url:'/api/v2'+path,headers:{...headers,...patch}});
 const pairGet=async(path='/admin/bot',patch:Record<string,string>={})=>{const expected=await get(path,patch,reference),actual=await get(path,patch);expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);return actual;};
 const post=(path:string,input:object,key=randomUUID(),patch:Record<string,string>={},target=app)=>target.inject({method:'POST',url:'/api/v2'+path,headers:{...headers,'idempotency-key':key,...patch},payload:input});
 const pairPost=async(input:object,key=randomUUID(),patch:Record<string,string>={},path='/admin/bot')=>{const expected=await post(path,input,key,patch,reference),actual=await post(path,input,key,patch);expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);projected(old,db);return actual;};
 const save=async(patch:object={},key=randomUUID())=>{const before=(await pairGet()).json(),input={command:'save',revision:before.revision,config:{...before.config,...patch},confirm:true};return {input,key,response:await pairPost(input,key)};};
 return {old,db,app,reference,headers,get,post,pairGet,pairPost,save};
}

it('retains the original policy/history/runtime and scoped physical source observations without disabling policy',async()=>{
 const s=await setup(db=>db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,groups:null}))));
 expect((await s.pairGet()).json()).toMatchObject({config:{enabled:true,groups:null},runtime:{applied_revision:4,checked_at:'prior'},group_status:{inherited:true,groups:[{id:'qq-a',deployment_default:true}]}});
 expect(s.db.prepare('SELECT last_attempt_at FROM group_bot_runtime WHERE group_id=?').get(groupId)).toEqual({last_attempt_at:'prior-attempt'});
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 s.db.prepare("INSERT INTO group_bot_observations VALUES(?,'private-other','other','other','other','seen')").run(other);s.db.prepare("INSERT INTO group_bot_ignore_history(group_id,platform_group_id,reason,created_at) VALUES(?,'private-other','other','other')").run(other);
 await s.pairGet();expect((await s.get()).body).not.toContain('private-other');
 for(const path of ['/admin/bot?extra=1','/admin/bot?groupId='+other])expect((await s.pairGet(path)).statusCode).toBe(400);
 expect((await s.pairGet('/admin/bot',{'x-account-scope':'wrong'})).statusCode).toBe(409);
});

it('preserves the original missing-runtime error and fallback target without synthesizing a runtime row',async()=>{
 const s=await setup(db=>db.prepare('DELETE FROM bot_runtime WHERE id=1').run());
 expect((await s.pairGet()).statusCode).toBe(400);
 expect((await s.pairGet('/admin/bot?extra=1')).statusCode).toBe(400);
 const input={command:'save',revision:0,config:defaultBotPolicy({enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]}),confirm:true};
 expect((await s.pairPost(input)).statusCode).toBe(200);
 expect((await s.pairGet()).statusCode).toBe(400);
 expect(s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(groupId)).toBeUndefined();
 expect(s.db.prepare("SELECT count(*) n FROM bot_outbox WHERE group_id=? AND kind IN ('deadline_reminder','estimated_over_reminder')").get(groupId)).toEqual({n:2});
});

it('preserves original reminder names for closed accounts retained in historical rosters',async()=>{
 const s=await setup(db=>{
  db.prepare("UPDATE users SET nickname='已關閉帳號' WHERE id='bob'").run();
  db.prepare("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('closed-bob','bob','completed',?,?)").run(stamp,stamp);
  db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('closed-attendee','listen','alice','bob','歷史報名名稱','manager','confirmed',?,?)").run(stamp,stamp);
 });
 expect((await s.save({enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]})).response.statusCode).toBe(200);
 expect(s.db.prepare("SELECT payload_json FROM bot_outbox WHERE group_id=? AND kind='deadline_reminder'").get(groupId)).toMatchObject({payload_json:expect.stringContaining('已關閉帳號')});
});

it('matches all original previews, preserves template/welcome text and rejects malformed authority/body/kind',async()=>{
 const s=await setup(),config={...(await s.pairGet()).json().config,welcome_title:'本機原文',welcome_message:'第一行\n\n第二行',templates:{'activity_published@md':'## {title}\n{url}'}};
 for(const kind of Object.keys(BOT_KINDS))expect((await s.pairPost({config,kind},randomUUID(),{},'/admin/bot/preview')).statusCode).toBe(200);
 for(const [input,patch] of [[{},{}],[{config,kind:'invalid'},{}],[{config,kind:'activity_published'},{origin:'https://wrong.invalid'}],[{config,kind:'activity_published'},{'x-admin-csrf':'wrong'}]] as const)expect((await s.pairPost(input,randomUUID(),patch,'/admin/bot/preview')).statusCode).toBeGreaterThanOrEqual(400);
});

it('preserves no-op/save/revert revisions, exact acknowledgement replay and original unknown-result lookup',async()=>{
 const s=await setup(),first=await s.save({enabled:true,dry_run:true,groups:[{id:'qq-a',name:'原群',replies:true,broadcast:true}],templates:{deadline_reminder:'原提醒 {title}\n{url}'}});expect(first.response.statusCode).toBe(200);
 const second=await s.save({deadline_hours:12});expect(second.response.statusCode).toBe(200);expect((await s.pairPost(first.input,first.key)).statusCode).toBe(200);expect((await s.pairPost({...first.input,config:{...first.input.config,dry_run:false}},first.key)).statusCode).toBe(409);
 expect((await s.pairPost(first.input)).json().code).toBe('BOT_POLICY_CHANGED');expect((await s.pairPost({command:'revert',revision:2,confirm:true})).statusCode).toBe(200);
 expect((await s.save()).response.json()).toMatchObject({revision:3,changed:false});expect((await s.pairGet()).json().history.map((r:any)=>r.action)).toEqual(['revert','save','save','baseline']);
 const scope=(await s.get('/admin/session')).json().scope;expect((await s.pairGet('/admin/operations/'+first.key,{'x-admin-scope':scope})).json()).toEqual({committed:true});
});

it('preserves pending/sending invalidation, pacing-only reset and delivered/simulated/uncertain/private records',async()=>{
 const s=await setup(db=>{
  db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]})));
  for(const [n,status,error,simulated,channel] of [[0,'pending','等待允许发送的时间',null,'group'],[1,'pending','transport backoff',null,'group'],[2,'sending','',null,'group'],[3,'sent','',stamp,'group'],[4,'skipped','dry-run',stamp,'group'],[5,'skipped','平台返回异步结果，未确认送出，需人工核对',null,'group'],[6,'pending','',null,'private']] as const)db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,status,retry_at,last_error,simulated_at,delivered_payload_json,created_at) VALUES('listen','activity_published',?,?,'qq-a','{}',?,'later',?,?,?,'prior')").run(String(n),channel,status,error,simulated,simulated?'{}':null);
 });
 const frozen=s.db.prepare("SELECT * FROM bot_outbox WHERE dedupe_key IN ('3','4','5','6') ORDER BY id").all();
 expect((await s.save({min_interval_seconds:60,dry_run:false})).response.statusCode).toBe(200);expect(s.db.prepare("SELECT retry_at,last_error FROM bot_outbox WHERE dedupe_key='0'").get()).toEqual({retry_at:null,last_error:''});
 expect((await s.save({groups:[{id:'qq-b',name:'',replies:true,broadcast:true}]})).response.statusCode).toBe(200);
 for(const n of [0,1,2])expect(s.db.prepare('SELECT status,last_error FROM bot_outbox WHERE dedupe_key=?').get(String(n))).toEqual({status:'skipped',last_error:'通知目标群已变更，旧通知作废'});
 expect(s.db.prepare("SELECT * FROM bot_outbox WHERE dedupe_key IN ('3','4','5','6') ORDER BY id").all()).toEqual(frozen);
 expect(s.db.prepare("SELECT count(*) n FROM bot_outbox WHERE kind IN ('deadline_reminder','estimated_over_reminder')").get()).toMatchObject({n:2});
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('replays a locally acknowledged pre-cutover original bot write without rescheduling',async()=>{
 const key=randomUUID(),input={command:'save',revision:0,config:defaultBotPolicy({enabled:true,dry_run:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]}),confirm:true};
 const s=await setup(undefined,async(app,headers)=>expect((await app.inject({method:'POST',url:'/api/v2/admin/bot',payload:input,headers:{...headers,'idempotency-key':key}})).statusCode).toBe(200));
 const before=s.db.serialize();expect((await s.pairPost(input,key)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);
});

it.each(['bot_settings','bot_settings_history','bot_outbox','auth_requests'])('rolls policy/history/schedule and original receipt back if %s fails',async table=>{
 const s=await setup();s.db.exec('CREATE TRIGGER fail_original_bot BEFORE '+(table==='bot_settings'?'UPDATE':'INSERT')+' ON '+table+" BEGIN SELECT RAISE(ABORT,'isolated original bot failure'); END");
 const before=s.db.serialize(),config={...(await s.pairGet()).json().config,enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]};expect((await s.post('/admin/bot',{command:'save',revision:0,config,confirm:true})).statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);
});

it('keeps new group policy/jobs/observations unchanged and refuses a target already owned by that group',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 s.db.prepare("INSERT INTO platform_roles VALUES('bob','group_operations',1,1,'unit')").run();configureGroupBotBinding(s.db,requirePlatformRole(s.db,'bob','group_operations'),other,{provider:'qq',appId:'app',platformGroupId:'qq-other',qqGroupNumber:null,status:'active',revision:0},new Date(stamp));
 const before=s.db.prepare('SELECT * FROM bot_settings WHERE group_id=?').all(other);expect((await s.save({enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]})).response.statusCode).toBe(200);expect(s.db.prepare('SELECT * FROM bot_settings WHERE group_id=?').all(other)).toEqual(before);
 const input={command:'save',revision:1,config:{...(await s.pairGet()).json().config,groups:[{id:'qq-other',name:'',replies:true,broadcast:true}]},confirm:true};const bytes=s.db.serialize();expect((await s.post('/admin/bot',input)).statusCode).toBe(409);expect(s.db.serialize()).toEqual(bytes);
 configureGroupBotBinding(s.db,requirePlatformRole(s.db,'bob','group_operations'),other,{provider:'qq',appId:'app',platformGroupId:'qq-other',qqGroupNumber:null,status:'disabled',revision:1},new Date(stamp));
 const disabled=s.db.serialize();expect((await s.post('/admin/bot',input)).statusCode).toBe(409);expect(s.db.serialize()).toEqual(disabled);
 expect((await s.get('/admin/bot',{cookie:'kanban_session=fixture-bob','x-account-scope':hash('not-alice'),'x-group-id':other})).statusCode).toBeGreaterThanOrEqual(400);
});

it('updates only the verified original physical observation and preserves its original ignore retention',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')").run();configureGroupBotBinding(s.db,requirePlatformRole(s.db,'alice','group_operations'),groupId,{provider:'qq',appId:'app',platformGroupId:'qq-a',qqGroupNumber:null,status:'active',revision:0},new Date(stamp));
 const context=requireBotGroup(s.db,'app','qq-a');observeBotGroup(s.old,'qq-a','GROUP_DEL_ROBOT','later');observeGroupBotSource(s.db,context,'GROUP_DEL_ROBOT','later');
 for(let n=0;n<120;n++){recordBotIgnore(s.old,'qq-a','duplicate',String(n));recordGroupBotIgnore(s.db,context,'duplicate',String(n));}
 await s.pairGet();expect(s.db.prepare('SELECT count(*) n FROM group_bot_ignore_history WHERE group_id=?').get(groupId)).toEqual({n:100});
 expect(()=>s.db.prepare("UPDATE group_bot_observations SET platform_group_id='other'").run()).toThrow('immutable');expect(()=>recordGroupBotIgnore(s.db,requireGroupMember(s.db,groupId,'alice'),'duplicate','unit')).toThrow();
});


it('reads original delivery records with the retained policy before a new binding exists',async()=>{
 const s=await setup(db=>db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]}))));
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;
 s.db.prepare("UPDATE bot_settings SET config_json=? WHERE group_id=?").run(JSON.stringify(defaultBotPolicy({dry_run:true,groups:[{id:'private-other',name:'',replies:true,broadcast:true}]})),other);
 const result=await s.pairGet('/admin/bot/deliveries');expect(result.statusCode,result.body).toBe(200);expect(result.json()).toEqual({entries:[],nextBefore:null,mode:'live'});
 expect((await s.get('/groups/'+groupId+'/admin/bot/deliveries')).statusCode).toBe(409);
 expect((await s.pairGet('/admin/bot/deliveries?unexpected=1')).statusCode).toBe(400);
});


it('preserves original delivery review tokens and pre-switch completed retry receipts',async()=>{
 const s=await setup(db=>{
  db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]})));
  db.prepare("INSERT INTO bot_outbox(id,event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(1,'listen','activity_published','old-failed','group','qq-a','{\"text\":\"原通知\",\"msg_type\":0}','failed',?)").run(stamp);
 });
 const review=await s.pairGet('/activities/listen/bot-deliveries/1');expect(review.statusCode,review.body).toBe(200);expect(review.json()).toMatchObject({blocker:null,originalText:'原通知',preparedText:'原通知',mode:'live',reviewToken:expect.any(String)});
 expect((await s.pairGet('/admin/bot/deliveries/1')).json()).toMatchObject({blocker:'請從活動或投票的授權入口核對重送'});
 expect((await s.pairGet('/activities/listen/bot-deliveries?unexpected=1')).statusCode).toBe(400);
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;
 s.db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at) VALUES(?,'other-notice','alice','另一群','','','','',0,'',?)").run(other,stamp);
 s.db.prepare("INSERT INTO bot_outbox(id,group_id,event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(2,?,'other-notice','activity_published','other-failed','group','private-other','{\"text\":\"另一群私密通知\"}','failed',?)").run(other,stamp);
 expect((await s.pairGet('/activities/listen/bot-deliveries/2')).statusCode).toBe(404);
 expect((await s.get('/groups/'+groupId+'/activities/listen/bot-deliveries/1')).statusCode).toBe(409);
});


it('keeps a completed original retry result and replays its original review token after migration',async()=>{
 const key=randomUUID();let input:{reviewToken:string;confirm:true};
 const s=await setup(db=>{
  db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]})));
  db.prepare("INSERT INTO bot_outbox(id,event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(1,'listen','activity_published','failed','group','qq-a','{\"text\":\"原通知\",\"msg_type\":0}','failed',?)").run(stamp);
 },async(app,headers)=>{
  const read=await app.inject({url:'/api/v2/activities/listen/bot-deliveries/1',headers});expect(read.statusCode,read.body).toBe(200);input={reviewToken:read.json().reviewToken,confirm:true};expect(input.reviewToken).toBeTypeOf('string');
  const result=await app.inject({method:'POST',url:'/api/v2/activities/listen/bot-deliveries/1/retry',headers:{...headers,'idempotency-key':key},payload:input});expect(result.statusCode,result.body).toBe(200);
 });
 const result=await s.pairGet('/bot-delivery-results/'+key);expect(result.json()).toEqual({state:'completed',result:{originalId:'1',queuedId:'2',entity:'activity',entityId:'listen'}});
 const replay=await s.pairPost(input!,key,{},'/activities/listen/bot-deliveries/1/retry');expect(replay.statusCode,replay.body).toBe(200);expect(s.db.prepare('SELECT count(*) n FROM bot_outbox WHERE group_id=?').get(groupId)).toEqual({n:2});
 const conflict=await s.pairPost({reviewToken:'0'.repeat(64),confirm:true},key,{},'/activities/listen/bot-deliveries/1/retry');expect(conflict.statusCode).toBe(409);
});


it('records a new original retry once and keeps all terminal delivery blockers',async()=>{
 const s=await setup(db=>{
  db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,groups:[{id:'qq-a',name:'',replies:true,broadcast:true}]})));
  db.prepare("INSERT INTO bot_outbox(id,event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(1,'listen','activity_published','failed','group','qq-a','{\"text\":\"原通知\",\"msg_type\":0}','failed',?)").run(stamp);
 });
 const review=await s.pairGet('/activities/listen/bot-deliveries/1'),key=randomUUID(),input={reviewToken:review.json().reviewToken,confirm:true};
 const result=await s.post('/activities/listen/bot-deliveries/1/retry',input,key);expect(result.statusCode,result.body).toBe(200);expect(result.json()).toEqual({originalId:'1',queuedId:'2',entity:'activity',entityId:'listen'});
 expect((await s.post('/activities/listen/bot-deliveries/1/retry',input,key)).rawPayload).toEqual(result.rawPayload);
 expect((await s.get('/bot-delivery-results/'+key)).json()).toEqual({state:'completed',result:result.json()});
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox WHERE group_id=?').get(groupId)).toEqual({n:2});expect(s.db.prepare('SELECT dedupe_key,target,payload_json,status FROM bot_outbox WHERE group_id=? AND id=2').get(groupId)).toMatchObject({dedupe_key:expect.stringMatching(/^retry:[a-f0-9]{32}$/),target:'qq-a',payload_json:'{\"text\":\"原通知\",\"msg_type\":0}',status:'pending'});
 for(const [status,last_error,sent_at]of [['sent','',stamp],['sending','',null],['pending','',null],['failed','uncertain',null],['skipped','not-applicable',null]]as const){
  for(const [db,scoped]of [[s.old,false],[s.db,true]]as const)db.prepare('UPDATE bot_outbox SET status=?,last_error=?,sent_at=? WHERE id=1'+(scoped?' AND group_id=?':'')).run(status,last_error,sent_at,...(scoped?[groupId]:[]));
  const read=await s.pairGet('/activities/listen/bot-deliveries/1');expect(read.json().reviewToken).toBeNull();expect(read.json().blocker).toBeTypeOf('string');
 }
});
