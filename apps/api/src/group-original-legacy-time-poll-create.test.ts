import {afterEach,expect,it} from 'vitest';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember} from '@qgroup/database';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {CreateTimePoll,decodeLegacyPollCreation} from '@qgroup/contracts';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {originalRequestSignature} from './legacy-local';
import {pollBallotToken} from './time-poll-context';
import {readGroupPollResult} from './group-time-poll-results';
import {preparePollCreation,executePollCreation} from './time-poll-command';
import {createIntentKey} from './create-intents';

const groupId='g_'+'a'.repeat(32),origin='https://original-poll-create.invalid',stamp='2026-12-11T10:28:54.644Z';
const intent='11111111-2222-4333-8444-555555555555',nativeKey='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
type DB=ReturnType<typeof openDatabase>;
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
function input(mode='exact',patch:Record<string,unknown>={},key?:string){
 const data={title:' 原投票 ',category:'约K',location:' 原場地 ',capacity:8,deadline:'2099-12-10T00:00:00Z',time_mode:mode,
  options:mode==='date'?[{date:'2099-12-12'},{date:'2099-12-13'}]:[{starts_at:'2099-12-12T10:00:00Z'},{starts_at:'2099-12-13T10:00:00Z'}],client_intent:intent,...patch};
 return {method:'POST' as const,path:'/api/time-polls',data,requestKey:key??hash('create time-poll '+data.client_intent)};
}
async function entropy<T>(label:string,work:()=>Promise<T>){
 const bytes=crypto.randomBytes,uuid=crypto.randomUUID;let n=0;
 crypto.randomBytes=((size:number)=>{const buffers=[];for(let remaining=size;remaining>0;remaining-=32)buffers.push(crypto.createHash('sha256').update(label+':'+n++).digest());return Buffer.concat(buffers).subarray(0,size);}) as typeof bytes;
 crypto.randomUUID=(()=>{const h=crypto.createHash('sha256').update(label+':'+n++).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);}) as typeof uuid;syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=bytes;crypto.randomUUID=uuid;syncBuiltinESMExports();}
}
async function setup(before?:(db:DB)=>void,after?:(db:DB)=>void){
 const old=openDatabase(':memory:');fixture(old);
 old.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'offline-destination',name:'',broadcast:true,replies:true}]}));before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-poll-create-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 db.prepare("UPDATE group_member_profiles SET nickname='不同群內稱呼',revision=revision+1 WHERE group_id=?").run(groupId);after?.(db);
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-poll-create-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,activityBot:{enabled:true,baseURL:origin,keyboard:true}});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(actor='alice')=>{const token='fixture-'+actor,scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(stamp),'original-poll-create-unit');return {cookie:'kanban_session='+token,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:actor,tokenHash:hash(token),scope})};};
 const request=(body:Record<string,unknown>,mode='inspect',h:Record<string,string>=headers()):InjectOptions=>({method:'POST',url:'/api/v2/me/legacy-requests/time-poll-create/'+mode,headers:h,payload:body});
 const compare=async(req:InjectOptions)=>{const label=JSON.stringify(req),a=await entropy(label,()=>reference.inject(req)),b=await entropy(label,()=>app.inject(req));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 const pair=(body:Record<string,unknown>,mode='inspect',h:Record<string,string>=headers())=>compare(request(body,mode,h));
 const native=(body:Record<string,unknown>,key=nativeKey)=>compare({method:'POST',url:'/api/v2/time-polls',headers:{...headers(),'idempotency-key':key},payload:body});
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){
  const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(','),query='SELECT '+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);
  expect(db.prepare(query+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(query+' ORDER BY rowid').safeIntegers(true).all());
 }};
 const prepare=async(body:ReturnType<typeof input>)=>{const before=db.serialize(),r=await pair(body);expect(r.statusCode,r.body).toBe(200);expect(r.json().state).toBe('retryable');expect(db.serialize()).toEqual(before);tables();return {...body,confirm:true,recovery_token:r.json().recovery_token};};
 const complete=async(body:ReturnType<typeof input>)=>{const retry=await prepare(body),r=await pair(retry,'retry');expect(r.statusCode,r.body).toBe(200);tables();const saved=db.serialize();await pair(retry,'retry');expect(db.serialize()).toEqual(saved);return {id:r.json().receipt.target.id as string,retry};};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();};
 const canonical=async(body:Record<string,unknown>)=>app.inject({method:'POST',url:'/api/v2/groups/'+groupId+'/time-polls',headers:{...headers(),'x-group-scope':groupAuthorityScope(accountScope('alice'),requireGroupMember(db,groupId,'alice')),'idempotency-key':'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'},payload:body});
 return {old,db,headers,pair,native,compare,tables,prepare,complete,restart,canonical,
  nativeCandidate:(body:Record<string,unknown>)=>app.inject({method:'POST',url:'/api/v2/time-polls',headers:{...headers(),'idempotency-key':nativeKey},payload:body}),
  only:(body:Record<string,unknown>,mode='retry')=>app.inject(request(body,mode))};
}
it.each(['exact','date'])('preserves original %s creation rows, defaults, ordering, receipts and bot jobs',async mode=>{
 const s=await setup(),body=input(mode,mode==='date'?{duration_hours:{inactive:'unchanged'}}:{}),{id,retry}=await s.complete(body);
 expect(s.db.prepare('SELECT response_status FROM request_results WHERE request_key=?').get(body.requestKey)).toEqual({response_status:201});
 expect(s.db.prepare('SELECT poll_id,operation FROM group_poll_operations WHERE request_key=?').get(body.requestKey)).toEqual({poll_id:id,operation:'create'});
 await s.restart();await s.pair(retry,'retry');s.tables();
 for(const url of ['/api/v2/time-polls','/api/v2/time-polls/'+id,'/api/v2/time-polls/'+id+'/manage'])expect((await s.compare({url,headers:s.headers()})).statusCode).toBe(200);
 expect(pollBallotToken(s.old,id,'alice')).toBe((await s.compare({url:'/api/v2/time-polls/'+id,headers:s.headers()})).json().ballot_token);
});
it.each(['arbitrary','none'])('retains %s original request keys and only writes the actual durable alias',async mode=>{
 const s=await setup(),body=input('date',mode==='none'?{client_intent:undefined}:{client_intent:'arbitrary original intent'},'b'.repeat(32));await s.complete(body);
 expect(s.db.prepare('SELECT count(*) n FROM request_results').get()).toEqual({n:mode==='none'?1:2});
});
it('recognizes legacy-first native creation and both create-intent lookups without making a second poll',async()=>{
 const s=await setup(),body=input('exact',{},'b'.repeat(32)),{id}=await s.complete(body),command={...decodeLegacyPollCreation(body),client_intent:intent};
 const native=await s.native(command);expect(native.statusCode,native.body).toBe(409);expect(native.json().code).toBe('CREATE_INTENT_RESOLVED');
 expect((await s.canonical(command)).json().code).toBe('CREATE_INTENT_RESOLVED');
 const view=await s.compare({method:'POST',url:'/api/v2/me/create-intents/view',headers:s.headers(),payload:{kind:'poll',intent}});expect(view.json()).toMatchObject({state:'existing',id});s.tables();
 expect(readGroupPollResult(s.db,requireGroupMember(s.db,groupId,'alice'),body.requestKey)).toBeUndefined();
});
it.each([true,false])('preserves native-first creation, replay and original lookup with canonical key=%s',async canonical=>{
 const s=await setup(),body=input('date',{},canonical?undefined:'b'.repeat(32)),command={...decodeLegacyPollCreation(body),client_intent:intent};
 const r=await s.native(command);expect(r.statusCode,r.body).toBe(200);s.tables();await s.native(command);s.tables();
 for(const mode of ['inspect','retry']){const p=await s.pair(mode==='inspect'?body:{...body,confirm:true,recovery_token:'0'.repeat(64)},mode);expect(p.json()).toEqual({state:'existing',target:{kind:'poll',id:r.json().id}});}s.tables();
});
it.each(['suspended','left'])('does not require %s original membership for native or legacy creation and reads',async status=>{
 for(const native of [false,true]){const s=await setup(undefined,db=>db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId)),membership=s.db.prepare('SELECT * FROM group_memberships').all(),body=input();
  const id=native?(await s.native({...decodeLegacyPollCreation(body),client_intent:intent})).json().id:(await s.complete(body)).id;
  expect((await s.compare({url:'/api/v2/time-polls/'+id,headers:s.headers()})).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(membership);
 }
});
function frozen(db:DB,body= input(),raw?:string){
 const id='frozen-poll';db.prepare('INSERT INTO time_polls(id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,created_at,time_mode,bot_enabled) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run(id,'alice','原投票','约K','原場地','','Asia/Shanghai',3,8,0,'','2099-12-10T00:00:00+00:00',stamp,'exact',1);
 db.prepare('INSERT INTO time_poll_history(poll_id,actor_id,action,details_json,created_at) VALUES(?,?,\'created\',?,?)').run(id,'alice','{}',stamp);
 db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',body.requestKey,originalRequestSignature(body.method,body.path,body.data),raw??JSON.stringify({id,time_poll:true}),201,stamp);
}
it('keeps frozen global-only creation aliases read-only while preventing native and canonical duplicate creation',async()=>{
 const body=input(),s=await setup(db=>frozen(db,body)),before=s.db.serialize();
 expect((await s.pair(body)).json()).toMatchObject({state:'committed'});const command={...decodeLegacyPollCreation(body),client_intent:intent};
 expect((await s.native(command)).json().code).toBe('CREATE_INTENT_RESOLVED');expect((await s.canonical(command)).json().code).toBe('CREATE_INTENT_RESOLVED');expect(s.db.serialize()).toEqual(before);s.tables();
});
it('checks deleted exact receipts and current owner before acknowledging or looking up changed aliases',async()=>{
 const body=input(),s=await setup(db=>{frozen(db,body);db.exec("UPDATE time_polls SET status='deleted'");});
 expect((await s.pair(body)).json()).toMatchObject({state:'committed'});
 expect((await s.pair({...body,data:{...body.data,title:'changed'}})).statusCode).toBe(404);
 s.old.exec("UPDATE time_polls SET owner_id='bob'");s.db.exec("UPDATE time_polls SET owner_id='bob'");expect((await s.pair(body)).statusCode).toBe(403);s.tables();
});
it.each(['{','null','[]','{"id":"foreign","time_poll":true}','{"id":"frozen-poll","time_poll":false}'])('preserves malformed frozen receipt order: %s',async raw=>{
 const body=input(),s=await setup(db=>frozen(db,body,raw)),before=s.db.serialize();await s.pair(body);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['inspect','retry'])('keeps the original music gate ahead of malformed %s bodies',async mode=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp)),before=s.db.serialize();
 const r=await s.pair({},mode);expect(r.json().code).toBe('MUSIC_ACCESS_REQUIRED');expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['group_request_results','group_request_result_scopes','group_poll_operations'])('rolls back creation and optional jobs when required %s is ignored',async table=>{
 const s=await setup(),body=input('date',{},'b'.repeat(32)),retry=await s.prepare(body);s.db.exec('CREATE TRIGGER ignore_required BEFORE INSERT ON '+table+' BEGIN SELECT RAISE(IGNORE); END');const before=s.db.serialize();
 expect((await s.only(retry)).statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
it('retains required creation and receipts when the optional bot enqueue fails',async()=>{
 const s=await setup();for(const db of [s.old,s.db])db.exec("CREATE TRIGGER reject_jobs BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'unit failure'); END");await s.complete(input());
});
it('cannot redirect original creation with foreign membership, policy or a public group header',async()=>{
 let foreign='';const s=await setup(undefined,db=>{foreign=provisionGroup(db,{name:'隔離群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;
  db.prepare("INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,'music_access_required',0,1,?)").run(foreign,stamp);
 });const body=input(),r=await s.pair(body,'inspect',{...s.headers(),'x-group-id':foreign});expect(r.statusCode,r.body).toBe(200);
 await s.complete(body);expect(s.db.prepare('SELECT count(*) n FROM time_polls WHERE group_id=?').get(foreign)).toEqual({n:0});
});
it.each(['active','suspended','left'])('preserves native ballot/legacy review/management/replay for %s original accounts',async status=>{
 const s=await setup(undefined,db=>db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId)),{id}=await s.complete(input()),memberships=s.db.prepare('SELECT * FROM group_memberships').all();
 const view=async()=>{const r=await s.compare({url:'/api/v2/time-polls/'+id,headers:s.headers('bob')});expect(r.statusCode,r.body).toBe(200);return r.json();};
 const first=await view(),payload={revision:first.revision,ballot_token:first.ballot_token,choices:first.options.map((o:{id:string})=>({option_id:o.id,choice:'yes'}))},key='22222222-3333-4444-8555-666666666666';
 const nativeRequest={method:'POST' as const,url:'/api/v2/time-polls/'+id+'/votes',headers:{...s.headers('bob'),'idempotency-key':key},payload};
 expect((await s.compare(nativeRequest)).statusCode).toBe(200);s.tables();
 const reviewed={method:'PUT',path:'/api/time-polls/'+id+'/votes',requestKey:'next-original-vote',data:{base_revision:first.revision,choices:first.options.map((o:{id:string})=>({option_id:o.id,choice:'maybe'}))}},request={method:'POST' as const,url:'/api/v2/me/legacy-requests/time-poll/inspect',headers:s.headers('bob'),payload:reviewed};
 const check=await s.compare(request);expect(check.json().state).toBe('retryable');s.tables();
 const second=await view();expect((await s.compare({...nativeRequest,headers:{...s.headers('bob'),'idempotency-key':'33333333-4444-4555-8666-777777777777'},payload:{...payload,ballot_token:second.ballot_token,choices:payload.choices.map((o:{option_id:string})=>({...o,choice:'no'}))}})).statusCode).toBe(200);s.tables();
 const before=s.db.serialize(),rejected=await s.compare({...request,url:'/api/v2/me/legacy-requests/time-poll/retry',payload:{...reviewed,confirm:true,recovery_token:check.json().recovery_token}});expect(rejected.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
 const management={method:'POST' as const,url:'/api/v2/time-polls/'+id+'/manage',headers:{...s.headers(),'idempotency-key':'44444444-5555-4666-8777-888888888888'},payload:{action:'close',revision:first.revision,confirm:true}};
 expect((await s.compare(management)).statusCode).toBe(200);s.tables();const saved=s.db.serialize();await s.restart();expect((await s.compare(nativeRequest)).statusCode).toBe(200);expect((await s.compare(management)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(saved);s.tables();expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(memberships);
});
it('adopts frozen native creation and durable intent receipts once, preserving original result and business rows',async()=>{
 const body=input(),command=CreateTimePoll.parse({...decodeLegacyPollCreation(body),client_intent:intent});let id='';
 const s=await setup(db=>{const user=db.prepare("SELECT id,nickname FROM users WHERE id='alice'").get() as {id:string;nickname:string};
  id=executePollCreation(db,preparePollCreation(command,new Date(stamp)),user,new Date(stamp),{enabled:true,baseURL:origin,keyboard:true},work=>db.transaction(work)());
  const result={id,revision:1,vote_revision:0,event_id:null,removed:false},json=JSON.stringify(result);
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',nativeKey,'time-poll:'+hash('POST:/api/v2/time-polls:'+JSON.stringify(command)),json,200,stamp);
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',createIntentKey('poll',intent),'poll-create-intent:'+hash(JSON.stringify(command)),json,200,stamp);
 },db=>db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=?").run(groupId));
 expect((await s.native(command)).json()).toMatchObject({id,revision:1,vote_revision:0});s.tables();expect(s.db.prepare("SELECT operation FROM group_poll_operations WHERE user_id='alice' AND request_key=?").get(nativeKey)).toEqual({operation:'create'});
 const next=await s.native(command,'55555555-6666-4777-8888-999999999999');expect(next.json()).toMatchObject({id,revision:1,vote_revision:0});s.tables();expect(s.db.prepare('SELECT count(*) n FROM time_polls').get()).toEqual({n:1});
 const saved=s.db.serialize();await s.restart();await s.native(command);await s.native(command,'55555555-6666-4777-8888-999999999999');expect(s.db.serialize()).toEqual(saved);s.tables();
});
it.each(['group_request_results','group_request_result_scopes','group_poll_operations'])('rolls back native creation when only the durable intent insert in %s is ignored',async table=>{
 const s=await setup(),command={...decodeLegacyPollCreation(input()),client_intent:intent};
 s.db.exec("CREATE TRIGGER ignore_intent BEFORE INSERT ON "+table+" WHEN NEW.request_key='"+createIntentKey('poll',intent)+"' BEGIN SELECT RAISE(IGNORE); END");const before=s.db.serialize();
 const failed=await s.nativeCandidate(command);expect(failed.statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
