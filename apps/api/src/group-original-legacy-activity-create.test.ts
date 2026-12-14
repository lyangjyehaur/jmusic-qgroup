import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember} from '@qgroup/database';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {decodeLegacyActivityCreation} from '@qgroup/contracts';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {originalRequestSignature} from './legacy-local';
import {readGroupActivityResult} from './group-activity-results';
import {prepareActivityCreation,executeActivityCreation} from './activity-create-command';

const groupId='g_'+'d'.repeat(32),origin='https://original-activity-create.invalid',stamp='2026-12-11T14:36:35.376Z';
const intent='11111111-2222-4333-8444-555555555555',nativeKey='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
type DB=ReturnType<typeof openDatabase>;
const cleanup:(()=>Promise<void>)[]=[];
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(stamp));});
afterEach(async()=>{try{for(const close of cleanup.splice(0).reverse())await close();}finally{vi.useRealTimers();}});
// Node caches its native HTTP Date separately from the fake JavaScript Date.
// Set both response headers at generation time; retain the complete header comparison.
function sameClock<T extends ReturnType<typeof createApp>>(app:T):T {
 app.addHook('onRequest',async(_request,reply)=>{reply.raw.setHeader('Date',new Date(stamp).toUTCString());});return app;
}
function input(patch:Record<string,unknown>={},key?:string){
 const data={title:' 原活動 ',category:'约K',location:' 原場地 ',capacity:8,starts_at:'2099-12-12T10:00:00Z',deadline:'2099-12-10T00:00:00Z',client_intent:intent,...patch};
 return {method:'POST' as const,path:'/api/events',data,requestKey:key??hash('create '+data.client_intent)};
}
async function entropy<T>(label:string,work:()=>Promise<T>){
 const bytes=crypto.randomBytes;let n=0;
 crypto.randomBytes=((size:number)=>{const buffers=[];for(let remaining=size;remaining>0;remaining-=32)buffers.push(crypto.createHash('sha256').update(label+':'+n++).digest());return Buffer.concat(buffers).subarray(0,size);}) as typeof bytes;syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=bytes;syncBuiltinESMExports();}
}
async function setup(before?:(db:DB)=>void,after?:(db:DB)=>void){
 const old=openDatabase(':memory:');fixture(old);
 old.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'offline-destination',name:'',broadcast:true,replies:true}]}));before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-activity-create-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 db.prepare("UPDATE group_member_profiles SET nickname='不同群內稱呼',revision=revision+1 WHERE group_id=?").run(groupId);after?.(db);
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-activity-create-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,activityBot:{enabled:true,baseURL:origin,keyboard:true}});
 let reference=sameClock(createApp(options(old))),app=sameClock(createGroupRehearsalApp(options(db)).app);await reference.ready();await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(actor='alice')=>{const token='fixture-'+actor,scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(stamp),'original-activity-create-unit');return {cookie:'kanban_session='+token,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:actor,tokenHash:hash(token),scope})};};
 const request=(body:Record<string,unknown>,mode='inspect',h:Record<string,string>=headers()):InjectOptions=>({method:'POST',url:'/api/v2/me/legacy-requests/activity-create/'+mode,headers:h,payload:body});
 const compare=async(req:InjectOptions)=>{const label=JSON.stringify(req),a=await entropy(label,()=>reference.inject(req)),b=await entropy(label,()=>app.inject(req));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);expect(b.headers,JSON.stringify({reference:a.headers,candidate:b.headers})).toEqual(a.headers);return b;};
 const pair=(body:Record<string,unknown>,mode='inspect',h:Record<string,string>=headers())=>compare(request(body,mode,h));
 const native=(body:Record<string,unknown>,key=nativeKey)=>compare({method:'POST',url:'/api/v2/activities/drafts',headers:{...headers(),'idempotency-key':key},payload:body});
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){
  const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(','),query='SELECT '+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);
  expect(db.prepare(query+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(query+' ORDER BY rowid').safeIntegers(true).all());
 }};
 const prepare=async(body:ReturnType<typeof input>)=>{const before=db.serialize(),r=await pair(body);expect(r.statusCode,r.body).toBe(200);expect(r.json().state).toBe('retryable');expect(db.serialize()).toEqual(before);tables();return {...body,confirm:true,recovery_token:r.json().recovery_token};};
 const complete=async(body:ReturnType<typeof input>)=>{const retry=await prepare(body),r=await pair(retry,'retry');expect(r.statusCode,r.body).toBe(200);tables();const saved=db.serialize();await pair(retry,'retry');expect(db.serialize()).toEqual(saved);return {id:r.json().receipt.target.id as string,retry};};
 const restart=async()=>{await app.close();await reference.close();reference=sameClock(createApp(options(old)));app=sameClock(createGroupRehearsalApp(options(db)).app);await reference.ready();await app.ready();};
 const canonical=(body:Record<string,unknown>,target=groupId)=>app.inject({method:'POST',url:'/api/v2/groups/'+target+'/activities/drafts',headers:{...headers(),'x-group-scope':groupAuthorityScope(accountScope('alice'),requireGroupMember(db,target,'alice')),'idempotency-key':nativeKey},payload:body});
 return {old,db,app,headers,pair,native,compare,tables,prepare,complete,restart,canonical,only:(body:Record<string,unknown>,mode='retry')=>app.inject(request(body,mode))};
}
for(const lifecycle of ['draft','scheduled'])for(const visibility of ['public','invitation'])for(const join_owner of [false,true])it(`preserves ${lifecycle} ${visibility} join-owner ${join_owner} creation and restart`,async()=>{
 const s=await setup(),body=input({lifecycle,visibility,join_owner,bot_enabled:visibility==='public'}),{id,retry}=await s.complete(body);
 expect(s.db.prepare('SELECT response_status FROM request_results WHERE request_key=?').get(body.requestKey)).toEqual({response_status:201});
 expect(s.db.prepare('SELECT operation,event_id FROM group_activity_operations WHERE request_key=?').get(body.requestKey)).toEqual({operation:'create',event_id:id});
 await s.restart();await s.pair(retry,'retry');s.tables();
});
it.each(['suspended','left'])('retains %s account authority without enrollment',async status=>{
 const s=await setup(undefined,db=>db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId)),members=s.db.prepare('SELECT * FROM group_memberships').all();
 await s.complete(input({bot_enabled:true}));expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(members);s.tables();
});
it.each([undefined,'original arbitrary',42,true,false,0,''])('preserves original intent coercion %s and arbitrary key',async client_intent=>{
 const s=await setup(),body=input({client_intent,timezone:null,title:'\u0085\u001c\ufeff\u001f',location:'\ufeff',description:'\u0085\ufeff內容\ufeff\u001f',reason:{inactive:true}},'b'.repeat(32));await s.complete(body);
 expect(s.db.prepare('SELECT count(*) n FROM request_results').get()).toEqual({n:client_intent?2:1});
});
it('prevents legacy-first native and explicit-group duplicate creation without inventing a native result',async()=>{
 const s=await setup(),body=input({},'b'.repeat(32)),{id}=await s.complete(body),command={values:decodeLegacyActivityCreation(body).values,clientIntent:intent};
 expect((await s.native(command)).json().code).toBe('CREATE_INTENT_RESOLVED');expect((await s.canonical(command)).json().code).toBe('CREATE_INTENT_RESOLVED');
 expect((await s.compare({method:'POST',url:'/api/v2/me/create-intents/view',headers:s.headers(),payload:{kind:'activity',intent}})).json()).toMatchObject({state:'existing',id});
 expect(readGroupActivityResult(s.db,requireGroupMember(s.db,groupId,'alice'),body.requestKey)).toBeUndefined();s.tables();
});
it.each([true,false])('retains native-first creation and original alias lookup canonical=%s',async canonical=>{
 const s=await setup(),body=input({},canonical?undefined:'b'.repeat(32)),command={values:decodeLegacyActivityCreation(body).values,clientIntent:intent},r=await s.native(command);expect(r.statusCode,r.body).toBe(200);s.tables();
 for(const mode of ['inspect','retry'])expect((await s.pair(mode==='inspect'?body:{...body,confirm:true,recovery_token:'0'.repeat(64)},mode)).json()).toEqual({state:'existing',target:{kind:'activity',id:r.json().id},route:'draft'});s.tables();
});
function frozen(db:DB,body:ReturnType<typeof input>,raw?:string){
 const user=db.prepare("SELECT id,nickname FROM users WHERE id='alice'").get() as {id:string;nickname:string},command=decodeLegacyActivityCreation(body),time=new Date(stamp);
 const id=executeActivityCreation(db,prepareActivityCreation(command.values,time,command.lifecycle,true),user,time,{enabled:true,baseURL:origin,keyboard:true},work=>db.transaction(work)());
 db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,body.requestKey,originalRequestSignature(body.method,body.path,body.data),raw??JSON.stringify({id,starts_at:command.values.startsAt}),201,stamp);return id;
}
it('reads frozen global-only aliases without adoption and prevents native and canonical duplication',async()=>{
 const body=input();let id='';const s=await setup(db=>{id=frozen(db,body);}),before=s.db.serialize();expect((await s.pair(body)).json()).toMatchObject({state:'committed',receipt:{target:{id}}});
 const command={values:decodeLegacyActivityCreation(body).values,clientIntent:intent};expect((await s.native(command)).json().code).toBe('CREATE_INTENT_RESOLVED');expect((await s.canonical(command)).json().code).toBe('CREATE_INTENT_RESOLVED');expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['{','null','[]','{"id":"foreign","starts_at":"before"}','{"id":"listen","time_poll":true}'])('retains frozen malformed receipt ordering: %s',async raw=>{
 const body=input(),s=await setup(db=>frozen(db,body,raw)),before=s.db.serialize();await s.pair(body);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('rechecks original access and editable alias after ownership transfer and deletion',async()=>{
 const s=await setup(),body=input(),{id}=await s.complete(body);
 for(const db of [s.old,s.db])db.prepare("UPDATE events SET owner_id='bob' WHERE id=?").run(id);
 expect((await s.pair(body)).json()).toMatchObject({state:'committed',route:'view'});expect((await s.pair({...body,requestKey:'b'.repeat(32)})).statusCode).toBe(403);
 for(const db of [s.old,s.db])db.prepare("UPDATE events SET status='deleted' WHERE id=?").run(id);
 expect((await s.pair(body)).statusCode).toBe(404);s.tables();
});
it.each(['group_request_results','group_request_result_scopes','group_activity_operations'])('rolls back activity and optional jobs when required %s is ignored',async table=>{
 const s=await setup(),body=input({bot_enabled:true},'b'.repeat(32)),retry=await s.prepare(body);s.db.exec('CREATE TRIGGER ignore_required BEFORE INSERT ON '+table+' BEGIN SELECT RAISE(IGNORE); END');const before=s.db.serialize();
 expect((await s.only(retry)).statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
it('rolls back the first receipt and activity when only canonical alias insert is ignored',async()=>{
 const s=await setup(),body=input({bot_enabled:true},'b'.repeat(32)),retry=await s.prepare(body);s.db.exec("CREATE TRIGGER ignore_alias BEFORE INSERT ON group_request_results WHEN NEW.request_key='"+hash('create '+intent)+"' BEGIN SELECT RAISE(IGNORE); END");const before=s.db.serialize();
 expect((await s.only(retry)).statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
it('preserves business and receipts when optional bot publication fails',async()=>{
 const s=await setup();for(const db of [s.old,s.db])db.exec("CREATE TRIGGER fail_jobs BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'unit failure'); END");await s.complete(input({bot_enabled:true}));
});
it.each(['nickname','policy'])('fences changed review %s',async field=>{
 const s=await setup(),body=input({bot_enabled:true}),retry=await s.prepare(body);
  for(const db of [s.old,s.db])db.exec(field==='nickname'?"UPDATE users SET nickname='改名' WHERE id='alice'":"UPDATE bot_settings SET config_json='{}'");
  const before=s.db.serialize();expect((await s.pair(retry,'retry')).statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each([{unknown:true},{client_intent:{invalid:true}},{timezone:'asia/taipei'},{join_owner:1},{visibility:'invitation',bot_enabled:true}])('retains original invalid fields %j',async patch=>{const s=await setup(),before=s.db.serialize();expect((await s.pair(input(patch))).statusCode).toBe(400);expect(s.db.serialize()).toEqual(before);s.tables();});
it('retains original authentication and confirmation failures',async()=>{
 const s=await setup(),body=input(),retry=await s.prepare(body),before=s.db.serialize();
 for(const h of [{...s.headers(),cookie:''},{...s.headers(),origin:'https://outside.invalid'},{...s.headers(),'x-csrf-token':'bad'},{...s.headers(),'x-account-scope':accountScope('bob')}])for(const mode of ['inspect','retry'])expect((await s.pair(mode==='inspect'?body:retry,mode,h)).statusCode).toBeGreaterThanOrEqual(400);
 expect((await s.pair({...retry,confirm:false},'retry')).statusCode).toBe(400);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('preserves the music gate before body parsing and ignores another group policy or public selector',async()=>{
 const body=input(),s=await setup(undefined,db=>{const other=provisionGroup(db,{name:'其他群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;db.prepare("INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,'music_access_required',0,1,?)").run(other,stamp);});
 expect((await s.pair(body,'inspect',{...s.headers(),'x-group-id':'foreign'})).statusCode).toBe(200);await s.complete(body);
 for(const db of [s.old,s.db]){if(db===s.old)db.prepare("INSERT INTO admin_audit(id,action,before_value,after_value,created_at) VALUES(42,'music_access_required',0,1,?)").run(stamp);else db.prepare("INSERT INTO admin_audit(id,group_id,action,before_value,after_value,created_at) VALUES(42,?,'music_access_required',0,1,?)").run(groupId,stamp);}
 expect((await s.pair({invalid:true})).json().code).toBe('MUSIC_ACCESS_REQUIRED');s.tables();
});
it.each(['scope','global','group'])('rejects tampered %s receipt evidence without writes',async kind=>{
 const s=await setup(),body=input(),{retry}=await s.complete(body);
 s.db.exec(kind==='scope'?"UPDATE group_request_result_scopes SET group_id=NULL,scope_kind='unresolved'":kind==='global'?"UPDATE request_results SET response_status=200":"UPDATE group_request_results SET response_json='{}'");
 const before=s.db.serialize();expect((await s.only(retry)).statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
it('keeps accepted creation linkage immutable',async()=>{const s=await setup();await s.complete(input());const before=s.db.serialize();expect(()=>s.db.exec("UPDATE group_activity_operations SET operation='draft'")).toThrow('Activity result identity is immutable');expect(s.db.serialize()).toEqual(before);});
