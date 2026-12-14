import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ServerResponse,type IncomingMessage} from 'node:http';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {CreateActivityDraft,SaveActivityDraft,PublishActivityDraft,RemoveActivityDraft} from '@qgroup/contracts';
import {createIntentKey} from './create-intents';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {fixture} from '../testsupport/fixture';

const origin='https://original-lifecycle.invalid',groupId='g_'+'a'.repeat(32),stamp='2026-12-10T03:37:10.000Z',key='aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const closes:(()=>Promise<void>)[]=[];
const nativeWriteHead=ServerResponse.prototype.writeHead;
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(stamp));
 // Compare Node's automatically generated HTTP Date at the same fixture time.
 // Keep explicit application Date headers and disabled defaults unchanged.
 vi.spyOn(ServerResponse.prototype,'writeHead').mockImplementation(function(this:ServerResponse,...args){
  if(this.sendDate&&!this.hasHeader('date'))this.setHeader('Date',new Date(stamp).toUTCString());
  return Reflect.apply(nativeWriteHead,this,args) as ServerResponse;
 });
});
afterEach(async()=>{try{for(const close of closes.splice(0).reverse())await close();}finally{vi.restoreAllMocks();vi.useRealTimers();}});
type Database=ReturnType<typeof openDatabase>;
const values=()=>({title:'草稿',category:'其他',location:'台北',startsAt:'2099-12-12T06:00:00+00:00',deadline:'2099-12-11T06:00:00+00:00',capacity:12,description:'注意事項',durationHours:3,withdrawalDeadline:null,visibility:'public',timezone:'Asia/Taipei',minimumParticipants:2,feePolicy:'',botEnabled:false,joinOwner:false});
const intent='bbbbbbbb-bbbb-4bbb-8bbb-000000000001',nextKey='aaaaaaaa-aaaa-4aaa-8aaa-000000000002';
const input=(action='save',revision=1)=>action==='create'?CreateActivityDraft.parse({values:values(),clientIntent:intent}):action==='save'?SaveActivityDraft.parse({revision,values:values()}):action==='publish'?PublishActivityDraft.parse({revision,confirm:true,acceptConditions:true}):RemoveActivityDraft.parse({revision,confirm:true});
const path=(action:string,id='draft')=>action==='create'?'/api/v2/activities/drafts':'/api/v2/activities/'+encodeURIComponent(id)+'/draft'+(action==='save'?'':'/'+action);
const method=(action:string)=>action==='save'?'PUT' as const:'POST' as const;
const signature=(action:string,id:string,payload:unknown)=>'activity-draft:'+hash('v2:'+method(action)+':'+path(action,id)+':'+JSON.stringify(payload));
const receipt=(db:Database,action='save',json='{"id":"draft","revision":2,"removed":false}',actor='alice')=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(actor,key,signature(action,'draft',input(action)),json,200,'before');
it('uses the same native HTTP default clock while retaining explicit Date headers and disabled defaults',()=>{
 const response=()=>new ServerResponse({method:'GET',httpVersionMajor:1,httpVersionMinor:1} as IncomingMessage);
 const automatic=response();automatic.writeHead(200);expect(automatic.getHeader('date')).toBe(new Date(stamp).toUTCString());
 const explicit=response(),different='Mon, 01 Jan 2024 00:00:00 GMT';explicit.setHeader('Date',different);explicit.writeHead(200);expect(explicit.getHeader('date')).toBe(different);
 const disabled=response();disabled.sendDate=false;disabled.writeHead(200);expect(disabled.getHeader('date')).toBeUndefined();
});
async function setup(before?:(db:Database)=>void,botEnabled=false){
 const old=openDatabase(':memory:');fixture(old);old.prepare('UPDATE events SET revision=1').run();old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('lifecycle-visitor'),'2026-12-11T03:37:10.000Z',stamp);before?.(old);
 const {default:SQLite}=await import('better-sqlite3');const db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-lifecycle-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const options=(database:Database)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-lifecycle-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:botEnabled,activityBot:{baseURL:origin,keyboard:botEnabled,personalQueue:botEnabled}});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(user:string|null='alice')=>{const credential=user?'fixture-'+user:'lifecycle-visitor',tokenHash=hash(credential),scope=user?accountScope(user):hash('kanban-visitor-v1:'+tokenHash),security=createSecurity(db,origin,()=>new Date(stamp),'original-lifecycle-unit'),device=user?{kind:'member' as const,id:user,nickname:user,tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+credential,'x-account-scope':scope,origin,'x-csrf-token':security.csrf(device),'idempotency-key':key};};
 const compare=async(action='save',payload:InjectOptions['payload']=input(action),id='draft',h:Record<string,string>=browser())=>{
  const options:InjectOptions={method:method(action),url:path(action,id),headers:h,payload};const real=crypto.randomBytes;let n=0;
  crypto.randomBytes=((size:number)=>Buffer.alloc(size,++n)) as typeof crypto.randomBytes;syncBuiltinESMExports();
  let a:Awaited<ReturnType<typeof reference.inject>>,b:Awaited<ReturnType<typeof app.inject>>;
  try{n=0;a=await reference.inject(options);n=0;b=await app.inject(options);}finally{crypto.randomBytes=real;syncBuiltinESMExports();}
  expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const view=async(kind='activity',clientIntent=intent,h:Record<string,string>=browser(),payload:InjectOptions['payload']={kind,intent:clientIntent})=>{
  const options={method:'POST' as const,url:'/api/v2/me/create-intents/view',headers:h,payload},a=await reference.inject(options),b=await app.inject(options);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const result=async(h:Record<string,string>=browser())=>{const opts={url:'/api/v2/activities/draft-results/'+key,headers:h},a=await reference.inject(opts),b=await app.inject(opts);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 const tables=()=>{const names=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[];for(const {name} of names){const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT '+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();};
 return {db,old,browser,compare,view,result,tables,restart,request:(opts:InjectOptions)=>app.inject(opts)};
}


it.each(['create','save','publish','remove'])('preserves new %s commands, exact global receipts and retry after restart',async action=>{
 const s=await setup();const first=await s.compare(action);expect(first.statusCode).toBe(200);s.tables();const before=s.db.serialize();
 expect((await s.compare(action)).body).toBe(first.body);expect(s.db.serialize()).toEqual(before);await s.result();await s.restart();expect((await s.compare(action)).body).toBe(first.body);s.tables();
 if(action==='create'){expect((await s.compare(action,input(action),'draft',{...s.browser(),'idempotency-key':nextKey})).body).toBe(first.body);await s.view();s.tables();}
});

it.each(['create','save','publish','remove'])('preserves migrated and unresolved frozen %s receipts without repeating business',async action=>{
 for(const extra of [false,true]){const json=JSON.stringify({id:'draft',revision:2,removed:false,...(extra?{extra:true}:{})}),s=await setup(db=>{receipt(db,action,json);db.prepare("UPDATE events SET lifecycle='ended',revision=9,archived_at='before' WHERE id='draft'").run();});
  expect((await s.compare(action)).body).toBe(json);s.tables();await s.result();await s.restart();expect((await s.compare(action)).body).toBe(json);s.tables();
  const link=s.db.prepare('SELECT operation FROM group_activity_operations WHERE group_id=? AND request_key=?').get(groupId,key);expect(link).toEqual({operation:extra?(action==='save'?'draft':action):'legacy_draft'});
 }
});

it('preserves UUID replay of a deleted create while a durable intent refuses recreation',async()=>{
 const s=await setup();const first=await s.compare('create'),id=first.json().id;
 const current=(s.old.prepare('SELECT revision FROM events WHERE id=?').get(id) as {revision:number}).revision;
 expect((await s.compare('remove',input('remove',current),id,{...s.browser(),'idempotency-key':nextKey})).statusCode).toBe(200);
 expect((await s.compare('create')).body).toBe(first.body);
 expect((await s.compare('create',input('create'),'draft',{...s.browser(),'idempotency-key':'aaaaaaaa-aaaa-4aaa-8aaa-000000000003'})).statusCode).toBe(404);expect((await s.view()).statusCode).toBe(404);s.tables();
});

it('checks target authority before changed create-intent contents and keeps view read-only',async()=>{
 const s=await setup();await s.compare('create');s.tables();const bytes=s.db.serialize();await s.view();expect(s.db.serialize()).toEqual(bytes);
 const changed={...input('create'),values:{...values(),title:'變更'}};expect((await s.compare('create',changed,'draft',{...s.browser(),'idempotency-key':nextKey})).statusCode).toBe(409);s.tables();
});

it('preserves creation without current membership and resource-only save and publish without enrolling',async()=>{
 const s=await setup();s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupId);
 const r=await s.compare('create');expect(r.statusCode).toBe(200);const id=r.json().id;
 expect((await s.compare('save',input('save',1),id,{...s.browser(),'idempotency-key':nextKey})).statusCode).toBe(200);
 const revision=(s.old.prepare('SELECT revision FROM events WHERE id=?').get(id) as {revision:number}).revision;
 expect((await s.compare('publish',input('publish',revision),id,{...s.browser(),'idempotency-key':'aaaaaaaa-aaaa-4aaa-8aaa-000000000003'})).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT status FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId,'alice')).toEqual({status:'suspended'});
});

for(const action of ['immediate','publish'])it.each(['active','suspended','left'])('preserves enabled original '+action+' publication for %s membership with account names',async status=>{
 const s=await setup(db=>{db.prepare("UPDATE users SET nickname='原帳號Alice' WHERE id='alice'").run();db.prepare("UPDATE events SET bot_enabled=1").run();db.prepare("UPDATE bot_settings SET config_json='{}'").run();},true);
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另名',revision=revision+1 WHERE group_id=?").run(groupId);
 s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const members=s.db.prepare('SELECT * FROM group_memberships ORDER BY user_id').all();
 const command=CreateActivityDraft.parse({values:{...values(),botEnabled:true},publish:true,confirm:true,acceptConditions:true,clientIntent:intent});
 const response=await s.compare(action==='immediate'?'create':'publish',action==='immediate'?command:input('publish'));
 expect(response.statusCode,response.body).toBe(200);s.tables();
 const id=response.json().id,jobs=s.db.prepare('SELECT payload_json FROM bot_outbox WHERE group_id=? AND event_id=? ORDER BY id').all(groupId,id) as {payload_json:string}[];
 expect(jobs.length).toBeGreaterThan(0);expect(jobs.map(row=>row.payload_json).join('\n')).toContain('原帳號Alice');
 expect(jobs.map(row=>row.payload_json).join('\n')).not.toContain('群內另名');
 expect(s.db.prepare('SELECT * FROM group_memberships ORDER BY user_id').all()).toEqual(members);
 const before=s.db.serialize();await s.compare(action==='immediate'?'create':'publish',action==='immediate'?command:input('publish'));expect(s.db.serialize()).toEqual(before);
 await s.restart();await s.compare(action==='immediate'?'create':'publish',action==='immediate'?command:input('publish'));s.tables();
});

it.each(['active','suspended','left'])('preserves publication promotion names and private jobs for %s membership',async status=>{
 const s=await setup(db=>{
  db.prepare("UPDATE users SET nickname='原帳號Bob' WHERE id='bob'").run();db.prepare("UPDATE events SET bot_enabled=1").run();db.prepare("UPDATE bot_settings SET config_json='{}'").run();
  db.prepare("INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('draft-waiting','draft','bob','individual','before')").run();
  db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES('draft-bob','draft','bob','bob','draft-waiting','原稱呼','','self','waiting','before','before',1,'accepted')").run();
 },true);
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另名',revision=revision+1 WHERE group_id=?").run(groupId);s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 expect((await s.compare('publish')).statusCode).toBe(200);s.tables();
 expect(s.db.prepare("SELECT message FROM notifications WHERE group_id=? AND event_id='draft' AND kind='promoted'").get(groupId)).toEqual({message:'原帳號Bob 已递补为正式报名'});
 expect(s.db.prepare("SELECT count(*) n FROM bot_outbox WHERE group_id=? AND event_id='draft' AND kind='promoted' AND channel='private'").get(groupId)).toEqual({n:1});
});

it.each(['immediate','publish'])('preserves native %s publication business and receipts after optional bot failure',async action=>{
 const s=await setup(db=>{db.prepare("UPDATE events SET bot_enabled=1").run();db.prepare("UPDATE bot_settings SET config_json='{}'").run();},true);
 for(const db of [s.old,s.db])db.exec("CREATE TRIGGER failed_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'controlled bot failure'); END");
 const command=CreateActivityDraft.parse({values:{...values(),botEnabled:true},publish:true,confirm:true,acceptConditions:true,clientIntent:intent});
 expect((await s.compare(action==='immediate'?'create':'publish',action==='immediate'?command:input('publish'))).statusCode).toBe(200);s.tables();
});

it.each(['active','disabled'])('keeps native publication out of another group with a %s reserved destination',async status=>{
 const s=await setup(db=>db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'reserved',name:'',broadcast:true,replies:true}]})),true);
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 s.db.prepare('DELETE FROM group_bot_bindings WHERE group_id=?').run(groupId);
 s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','other-app','reserved',NULL,?,1,?)").run(other,status,stamp);
 const names=(s.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {name:string}[])
  .filter(row=>(s.db.prepare('PRAGMA table_info("'+row.name+'")').all() as {name:string}[]).some(column=>column.name==='group_id'));
 const otherRows=()=>names.map(row=>({table:row.name,rows:s.db.prepare('SELECT * FROM "'+row.name+'" WHERE group_id=?').all(other)}));
 const before=otherRows(),command=CreateActivityDraft.parse({values:{...values(),botEnabled:true},publish:true,confirm:true,acceptConditions:true,clientIntent:intent});
 const response=await s.request({method:'POST',url:path('create'),headers:{...s.browser(),'x-group-id':other},payload:command});
 expect(response.statusCode,response.body).toBe(200);expect(otherRows()).toEqual(before);
 expect(s.db.prepare('SELECT group_id FROM events WHERE id=?').get(response.json().id)).toEqual({group_id:groupId});
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox WHERE group_id=? AND event_id=?').get(groupId,response.json().id)).toEqual({n:0});
});

it('preserves strict draft errors and authorization/UUID/body/account/CSRF order',async()=>{
 const s=await setup(db=>receipt(db));
 for(const action of ['save','publish','remove']){
  expect((await s.compare(action,input(action),'missing')).statusCode).toBe(404);
  expect((await s.compare(action,input(action),'listen')).statusCode).toBe(409);
  expect((await s.compare(action,input(action),'draft',s.browser('bob'))).statusCode).toBe(404);
  expect((await s.compare(action,{invalid:true},'draft',{})).statusCode).toBe(400);
  expect((await s.compare(action,input(action),'missing',{...s.browser(),'idempotency-key':'invalid'})).statusCode).toBe(400);
  expect((await s.compare(action,input(action),'draft',{...s.browser(),'x-account-scope':'old','idempotency-key':'invalid'})).statusCode).toBe(409);
  expect((await s.compare(action,input(action),'draft',{...s.browser(),'x-csrf-token':'old','idempotency-key':'invalid'})).statusCode).toBe(403);
 }s.tables();
});

it('preserves draft 20/minute and durable lookup 40/minute limits',async()=>{
 const s=await setup();for(let n=0;n<21;n++)expect((await s.compare()).statusCode).toBe(n<20?200:429);
 for(let n=0;n<41;n++)expect((await s.view()).statusCode).toBe(n<40?200:429);s.tables();
});

it('keeps durable lookup outside the activity music gate and memberWrite before body parsing',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp));
 expect((await s.view()).statusCode).toBe(200);expect((await s.view('poll')).statusCode).toBe(200);
 expect((await s.view('activity',intent,{},{})).statusCode).toBe(401);expect((await s.compare('create',{})).statusCode).toBe(403);s.tables();
});

it('preserves delegated schedule authorization and ignores other-group selectors',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO event_roles VALUES('helper','draft','bob','[\"schedule\"]','before')").run()),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 const h={...s.browser('bob'),'x-group-id':other,'x-original-group':other};expect((await s.compare('save',input('save'),'draft',h)).statusCode).toBe(200);s.tables();
 expect((await s.compare('remove',input('remove',2),'draft',{...h,'idempotency-key':nextKey})).statusCode).toBe(403);s.tables();
});

it.each(['pending','sending','sent','failed','skipped'])('preserves all bytes when removing a controlled %s delivery',async status=>{
 const s=await setup(db=>db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,status,attempts,last_error,claimed_at,created_at,sent_at,retry_at,simulated_at,delivered_payload_json,claim_token) VALUES('draft','controlled','controlled','private','controlled','{\"frozen\":true}',?,2,'before','before','before','before','before','before','{\"sent\":true}','controlled')").run(status));expect((await s.compare('remove')).statusCode).toBe(200);s.tables();
});

it.each(['create','save','publish','remove'].flatMap(action=>['request_results','group_request_results','group_request_result_scopes','group_activity_operations'].flatMap(table=>['ABORT','IGNORE'].map(failure=>[action,table,failure] as const))))('rolls back %s business when %s raises %s',async(action,table,failure)=>{
  const s=await setup();s.db.exec('CREATE TRIGGER controlled_failure BEFORE INSERT ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled'":'')+"); END");const before=s.db.serialize();
  const r=await s.request({method:method(action),url:path(action),headers:s.browser(),payload:input(action)});expect([409,500]).toContain(r.statusCode);expect(s.db.serialize()).toEqual(before);s.db.exec('DROP TRIGGER controlled_failure');s.tables();
});

it.each(['create','save','publish','remove'].flatMap(action=>['group_request_results','group_request_result_scopes','group_activity_operations'].flatMap(table=>['ABORT','IGNORE'].map(failure=>[action,table,failure] as const))))('rolls back frozen %s adoption when %s raises %s',async(action,table,failure)=>{
  const s=await setup(db=>receipt(db,action,' {"id":"draft","revision":2,"removed":false,"extra":true}'));
  s.db.exec('CREATE TRIGGER controlled_failure BEFORE '+(table==='group_request_result_scopes'?'UPDATE':'INSERT')+' ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled'":'')+"); END");const before=s.db.serialize();
  const r=await s.request({method:method(action),url:path(action),headers:s.browser(),payload:input(action)});expect([409,500]).toContain(r.statusCode);expect(s.db.serialize()).toEqual(before);s.tables();
});

it.each(['bad json','null','{"other":true}'])('preserves frozen draft JSON behavior for %s',async json=>{
 const s=await setup(db=>receipt(db,'save',json));await s.compare();s.tables();await s.result();s.tables();
});

it.each(['activity','poll'])('preserves frozen %s intent lookup, owner restrictions, deleted errors and read-only bytes',async kind=>{
 const s=await setup(db=>{
  const result=kind==='activity'?{id:'draft',revision:1,removed:false}:{id:'poll',revision:1,vote_revision:0,event_id:null,removed:false};
  if(kind==='poll')db.prepare("INSERT INTO time_polls(id,owner_id,title,category,location,description,timezone,time_mode,duration_hours,capacity,minimum_participants,fee_policy,deadline,status,revision,vote_revision,created_at,bot_enabled) VALUES('poll','alice','投票','其他','','','Asia/Taipei','exact',3,12,2,'','2099-12-11T06:00:00+00:00','open',1,0,'before',0)").run();
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',createIntentKey(kind as 'activity'|'poll',intent),(kind==='activity'?'activity':'poll')+'-create-intent:'+hash('controlled'),JSON.stringify(result),200,'before');
 });
 const before=s.db.serialize();expect((await s.view(kind)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);
 expect((await s.view(kind,intent,s.browser('bob'))).json()).toEqual({state:'missing'});await s.restart();expect((await s.view(kind)).statusCode).toBe(200);s.tables();
 if(kind==='poll'){
  s.old.prepare("UPDATE time_polls SET owner_id='bob' WHERE id='poll'").run();s.db.prepare("UPDATE time_polls SET owner_id='bob' WHERE group_id=? AND id='poll'").run(groupId);expect((await s.view(kind)).statusCode).toBe(403);
  s.old.prepare("UPDATE time_polls SET status='deleted' WHERE id='poll'").run();s.db.prepare("UPDATE time_polls SET status='deleted' WHERE group_id=? AND id='poll'").run(groupId);expect((await s.view(kind)).statusCode).toBe(404);
 }else{
  s.old.prepare("UPDATE events SET status='deleted' WHERE id='draft'").run();s.db.prepare("UPDATE events SET status='deleted' WHERE group_id=? AND id='draft'").run(groupId);expect((await s.view(kind)).statusCode).toBe(404);
 }s.tables();
});

it.each(['invalid','{"id":"draft"}','{"id":"draft","revision":1,"removed":false,"extra":true}'])('preserves original intent result validation for %s',async json=>{
 const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',createIntentKey('activity',intent),'activity-create-intent:'+hash('controlled'),json,200,'before'));
 const before=s.db.serialize();await s.view();expect(s.db.serialize()).toEqual(before);s.tables();
});

it.each(['request_results','group_request_results','group_request_result_scopes','group_activity_operations'])('rejects corrupted frozen draft %s proof without mutation',async table=>{
 const s=await setup(db=>receipt(db,'save',table==='group_activity_operations'?'{"id":"draft","revision":2,"removed":false,"extra":true}':'{"id":"draft","revision":2,"removed":false}'));
 if(table==='request_results')s.db.prepare("UPDATE request_results SET created_at='changed' WHERE request_key=?").run(key);
 if(table==='group_request_results')s.db.prepare("UPDATE group_request_results SET response_json='{}' WHERE request_key=?").run(key);
 if(table==='group_request_result_scopes')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='unresolved',group_id=NULL WHERE request_key=?").run(key);
 if(table==='group_activity_operations'){s.db.prepare('INSERT INTO group_request_results SELECT ?,user_id,request_key,signature,response_json,response_status,created_at FROM request_results').run(groupId);s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE request_key=?").run(groupId,key);s.db.prepare("INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation) VALUES(?,'alice',?,'listen','legacy_draft')").run(groupId,key);}
 const before=s.db.serialize(),r=await s.request({method:'PUT',url:path('save'),headers:s.browser(),payload:input()});
 expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
