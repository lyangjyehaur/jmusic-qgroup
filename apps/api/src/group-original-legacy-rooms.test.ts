import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember} from '@qgroup/database';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,accountScope,hash} from './security';
import {accountKey} from './finance-context';
import {eventRow} from './activity-arrangements';
import {originalRequestSignature} from './legacy-local';
import {decodeLegacyRooms,SaveRoomPlan} from '@qgroup/contracts';
import {musicRoomSource} from './music-room-source';
import {readGroupActivityResult} from './group-activity-results';

const groupId='g_'+'c'.repeat(32),origin='https://original-room-plan.invalid',stamp='2026-12-11T14:36:35.376Z',room='1'.repeat(16),p1='a'.repeat(16),p2='b'.repeat(16),key='c'.repeat(32);
type DB=ReturnType<typeof openDatabase>;
const cleanup:(()=>Promise<void>)[]=[];
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(stamp));});
afterEach(async()=>{try{for(const close of cleanup.splice(0).reverse())await close();}finally{vi.useRealTimers();}});
async function setup(before?:(db:DB)=>void,after?:(db:DB)=>void){
 const old=openDatabase(':memory:');fixture(old);
 old.exec(`INSERT INTO event_roles VALUES('helper','listen','bob','["settlement"]','before');
 INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('${p1}','listen','alice','alice','','self','confirmed','before','before'),('${p2}','listen','bob','bob','','self','waiting','before','before')`);before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-room-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 db.prepare("UPDATE group_member_profiles SET nickname='群內不同稱呼',revision=revision+1 WHERE group_id=?").run(groupId);after?.(db);
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-room-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false});
 // Node's automatic HTTP Date uses a primordial clock outside vi's Date
 // fake. Supply that same runtime fallback clock to both isolated servers;
 // application-provided dates stay untouched and all headers remain compared.
 const httpClock=(server:ReturnType<typeof createApp>)=>{server.addHook('onSend',async(_request,reply,payload)=>{
  if(reply.getHeader('date')===undefined)reply.header('date',new Date(stamp).toUTCString());return payload;
 });return server;};
 let reference=httpClock(createApp(options(old))),app=httpClock(createGroupRehearsalApp(options(db)).app);await reference.ready();await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(actor='alice')=>{const tokenHash=hash('fixture-'+actor),scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(stamp),'original-room-unit');return {cookie:'kanban_session=fixture-'+actor,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:actor,tokenHash,scope})};};
 const pair=async(payload:Record<string,unknown>|undefined,url='/api/v2/me/legacy-requests/rooms/inspect',h:Record<string,string>=headers(),method:'POST'|'GET'='POST')=>{
  const request:InjectOptions={method,url,headers:h,...(payload===undefined?{}:{payload})},a=await reference.inject(request),b=await app.inject(request);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);expect(b.headers,JSON.stringify({reference:a.headers,candidate:b.headers})).toEqual(a.headers);return b;
 };
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){
  const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(','),query='SELECT '+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);
  expect(db.prepare(query+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(query+' ORDER BY rowid').safeIntegers(true).all());
 }};
 const input=(patch:Record<string,unknown>={})=>({requestKey:key,method:'PUT' as const,path:'/api/events/listen/rooms',data:{base_revision:eventRow(old,'listen')!.revision,rooms:[{id:room,name:' 原包間 ',payer_id:accountKey('listen','alice'),person_ids:[p2,p1],payer_name:'原標籤',payer_label:{ignored:true}}],reason:' 核對分配 ',...patch}});
 const view=()=>pair(undefined,'/api/v2/activities/listen/rooms',headers(),'GET');
 const native=(body:Record<string,unknown>,id='11111111-2222-4333-8444-555555555555',actor='alice')=>pair(body,'/api/v2/activities/listen/rooms',{...headers(actor),'idempotency-key':id});
 const prepare=async(body:ReturnType<typeof input>)=>{const before=db.serialize(),p=await pair(body);expect(p.statusCode,p.body).toBe(200);expect(p.json().state).toBe('retryable');expect(db.serialize()).toEqual(before);tables();return {...body,confirm:true,recovery_token:p.json().recovery_token};};
 const complete=async(body:ReturnType<typeof input>)=>{const retry=await prepare(body),r=await pair(retry,'/api/v2/me/legacy-requests/rooms/retry');expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({committed:true,target:{kind:'activity',id:'listen'}});tables();const saved=db.serialize();await pair(retry,'/api/v2/me/legacy-requests/rooms/retry');expect(db.serialize()).toEqual(saved);return retry;};
 const restart=async()=>{await app.close();await reference.close();reference=httpClock(createApp(options(old)));app=httpClock(createGroupRehearsalApp(options(db)).app);await reference.ready();await app.ready();};
 return {old,db,app,pair,tables,input,view,native,prepare,complete,restart,headers};
}
it('preserves raw signatures, names, ordering, audit and exact retry across restart',async()=>{
 const s=await setup(),body=s.input(),retry=await s.complete(body);expect((await s.view()).statusCode).toBe(200);s.tables();
 expect(s.db.prepare('SELECT signature FROM request_results WHERE request_key=?').get(key)).toEqual({signature:originalRequestSignature(body.method,body.path,body.data)});
 expect(s.db.prepare('SELECT count(*) n FROM event_room_plans').get()).toEqual({n:1});await s.restart();const before=s.db.serialize();await s.pair(retry,'/api/v2/me/legacy-requests/rooms/retry');expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['suspended','left'])('preserves %s original owner without requiring a join or group scope',async status=>{
 const s=await setup(undefined,db=>db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId)),membership=s.db.prepare('SELECT * FROM group_memberships').all();
 await s.complete(s.input());const body=decodeLegacyRooms(s.input()).input,r=await s.native(body);expect(r.statusCode,r.body).toBe(200);expect(r.json().changed).toBe(false);expect((await s.view()).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(membership);
});
it('preserves original native create, no-op, legacy review and stale retry interleaving',async()=>{
 const s=await setup(),body=s.input(),retry=await s.prepare(body),command=decodeLegacyRooms(body).input;
 expect((await s.native(command)).statusCode).toBe(200);s.tables();const before=s.db.serialize();expect((await s.pair(retry,'/api/v2/me/legacy-requests/rooms/retry')).statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
 const noOp=s.input(),saved=await s.complete(noOp);expect(s.db.prepare('SELECT count(*) n FROM event_room_plans').get()).toEqual({n:1});await s.restart();await s.pair(saved,'/api/v2/me/legacy-requests/rooms/retry');s.tables();
});
it('keeps raw legacy UUID receipts opaque to native room result recovery',async()=>{
 const s=await setup(),body={...s.input(),requestKey:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'};await s.complete(body);
 const before=s.db.serialize();expect(readGroupActivityResult(s.db,requireGroupMember(s.db,groupId,'alice'),body.requestKey)).toBeUndefined();expect(s.db.serialize()).toEqual(before);
 expect((await s.native(decodeLegacyRooms(s.input()).input,body.requestKey)).statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('keeps unproven room markers unavailable to native recovery',async()=>{
 const s=await setup(),requestKey='aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff',response=JSON.stringify({id:'listen',starts_at:'before'});
 s.db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,'alice',requestKey,'a'.repeat(64),response,200,stamp);
 s.db.prepare('INSERT INTO group_activity_operations VALUES(?,?,?,?,?,?,?)').run(groupId,'alice',requestKey,'listen','rooms',null,null);
 s.db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',requestKey,'b'.repeat(64),response,200,stamp);
 s.db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run('alice',requestKey,groupId);
 const before=s.db.serialize();expect(()=>readGroupActivityResult(s.db,requireGroupMember(s.db,groupId,'alice'),requestKey)).toThrow();expect(s.db.serialize()).toEqual(before);
});
it('adopts frozen native receipts after original authorization and retains stale/blocker replay order',async()=>{
 const requestKey='aaaaaaaa-bbbb-4ccc-8ddd-dddddddddddd',input=SaveRoomPlan.parse({revision:1,rooms:[],reason:'原操作',confirm:true}),result={id:'listen',revision:1,version:0,changed:false};
 const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',requestKey,'rooms:listen:'+hash(JSON.stringify(input)),JSON.stringify(result),200,'before'));
 for(const db of [s.old,s.db])db.exec("UPDATE events SET revision=revision+1,lifecycle='cancelled' WHERE id='listen'");
 expect((await s.native(input,requestKey)).json()).toEqual(result);s.tables();const before=s.db.serialize();await s.restart();await s.native(input,requestKey);expect(s.db.serialize()).toEqual(before);s.tables();
 for(const db of [s.old,s.db])db.exec("UPDATE events SET owner_id='bob' WHERE id='listen'");expect((await s.native(input,requestKey)).statusCode).toBe(403);s.tables();
});
it('rejects invalid native room allocations and incomplete legacy confirmation without writes',async()=>{
 const s=await setup(),source=s.input(),valid=decodeLegacyRooms(source).input,first=valid.rooms[0];
 for(const rooms of [[first,first],[{...first,payer_id:'missing-payer'}],[{...first,person_ids:['not-in-roster']}],[{...first,person_ids:[p1,p1]}]]){
  const before=s.db.serialize();expect((await s.native({...valid,rooms})).statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);s.tables();
 }
 const prepared=await s.prepare(source),before=s.db.serialize();
 expect((await s.pair({...prepared,confirm:false},'/api/v2/me/legacy-requests/rooms/retry')).statusCode).toBe(400);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('matches Unicode whitespace and original unchanged-plan receipt behavior',async()=>{
 const s=await setup();for(const edge of ['\u0085','\u001c','\ufeff']){const source=s.input(),body={...source,requestKey:hash(edge),data:{...source.data,rooms:source.data.rooms.map(r=>({...r,name:edge+'房'+edge})),reason:edge+'核對'+edge}};await s.complete(body);await s.view();s.tables();}
 const body={...s.input(),requestKey:'new-no-op-room-request'};await s.complete(body);s.tables();
});
it.each(['draft','cancelled','archived','bill'])('keeps %s uncommitted blockers and matching-receipt acknowledgement order',async change=>{
 const s=await setup(),retry=await s.complete(s.input());for(const db of [s.old,s.db]){
  if(change==='bill')db.prepare("INSERT INTO settlement_history("+(db===s.db?'group_id,':'')+"event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES("+(db===s.db?'?,':'')+"'listen',1,0,1,'','before','alice','小青','published','[]')").run(...(db===s.db?[groupId]:[]));
  else db.exec("UPDATE events SET "+(change==='archived'?"archived_at='before'":"lifecycle='"+change+"'")+" WHERE id='listen'");
 }
 const before=s.db.serialize();await s.pair(retry,'/api/v2/me/legacy-requests/rooms/retry');expect(s.db.serialize()).toEqual(before);s.tables();
 const fresh={...s.input(),requestKey:'new-after-blocked-key'};const r=await s.pair(fresh);expect(r.statusCode).toBe(409);s.tables();
});
it('checks current activity access and owner before frozen receipts without exposing raw private fields',async()=>{
 const input={requestKey:key,method:'PUT',path:'/api/events/listen/rooms',data:{base_revision:1,rooms:[],reason:''}},s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,originalRequestSignature(input.method,input.path,input.data),JSON.stringify({id:'listen',private_note:'PRIVATE'}),200,'before'));
 const before=s.db.serialize();for(const url of ['inspect','retry']){const r=await s.pair(url==='inspect'?input:{...input,confirm:true,recovery_token:'0'.repeat(64)},'/api/v2/me/legacy-requests/rooms/'+url);expect(r.statusCode).toBe(200);expect(r.body).not.toContain('PRIVATE');}expect(s.db.serialize()).toEqual(before);s.tables();
 for(const db of [s.old,s.db])db.exec("UPDATE events SET owner_id='bob' WHERE id='listen'");expect((await s.pair(input)).statusCode).toBe(403);s.tables();
});
it('preserves malformed receipt parsing, current authorization and signature conflict ordering',async()=>{
 for(const raw of ['{','null','[]','{"id":"foreign"}']){const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,originalRequestSignature('PUT','/api/events/listen/rooms',{base_revision:1,rooms:[],reason:''}),raw,200,'before')),body=s.input({rooms:[],reason:''});expect((await s.pair(body)).statusCode).toBe(409);s.tables();}
});
it.each(['inspect','retry'])('preserves the original absence of a music gate on legacy %s inputs',async mode=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp)),before=s.db.serialize();const r=await s.pair({},'/api/v2/me/legacy-requests/rooms/'+mode);expect(r.statusCode).toBe(400);expect(r.json().code).not.toBe('MUSIC_ACCESS_REQUIRED');expect(s.db.serialize()).toEqual(before);s.tables();
 await s.complete(s.input());expect((await s.view()).statusCode).toBe(403);s.tables();
});
it('keeps bad origin, CSRF, account scope, session and delegated settlement-only authority',async()=>{
 const s=await setup(),body=s.input();for(const h of [s.headers('bob'),{...s.headers(),cookie:''},{...s.headers(),origin:'https://wrong.invalid'},{...s.headers(),'x-csrf-token':'wrong'},{...s.headers(),'x-account-scope':'wrong'}]){await s.pair(body,'/api/v2/me/legacy-requests/rooms/inspect',h);s.tables();}
});
it('rejects changed review names and changed roster without updating the original request',async()=>{
 for(const sql of ["UPDATE users SET nickname='新名稱' WHERE id='bob'",`UPDATE attendees SET status='withdrawn' WHERE id='${p2}'`]){const s=await setup(),retry=await s.prepare(s.input());for(const db of [s.old,s.db])db.exec(sql);const before=s.db.serialize();expect((await s.pair(retry,'/api/v2/me/legacy-requests/rooms/retry')).statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);s.tables();}
});
it.each(['group_request_results','group_request_result_scopes','group_activity_operations','event_room_plans','event_audit'])('requires atomic %s persistence even when insertion is ignored',async table=>{
 const s=await setup(),retry=await s.prepare(s.input());s.db.exec('CREATE TRIGGER ignore_required BEFORE INSERT ON '+table+' BEGIN SELECT RAISE(IGNORE); END');const before=s.db.serialize(),r=await s.app.inject({method:'POST',url:'/api/v2/me/legacy-requests/rooms/retry',headers:s.headers(),payload:retry});expect(r.statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
it('preserves native music source fingerprint, stale rejection and saved-trial adoption',async()=>{
 const s=await setup(db=>{db.prepare("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,'alice',0,'before')").run('m_'+'a'.repeat(32));db.prepare('INSERT INTO music_selections VALUES(?,?,?,?)').run('m_'+'a'.repeat(32),'main-0',3,0);}),body=decodeLegacyRooms(s.input()).input,source=musicRoomSource(s.old,'alice','listen').source.sourceVersion;
 const before=s.db.serialize();expect((await s.native({...body,music_source_version:'a'.repeat(64)})).statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
 expect((await s.native({...body,music_source_version:source})).statusCode).toBe(200);s.tables();
});
it('keeps rooms referenced by unreversed journal entries and leaves unrelated group data unchanged',async()=>{
 let foreign='';const s=await setup(undefined,db=>{
  foreign=provisionGroup(db,{name:'別群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;
  const row:Record<string,unknown>={...(db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(groupId,'listen') as Record<string,unknown>),group_id:foreign};
  const insert=()=>db.prepare('INSERT INTO events('+Object.keys(row).map(k=>'"'+k+'"').join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));
  const before=db.serialize();expect(insert).toThrow('Group ownership is immutable');expect(db.serialize()).toEqual(before);
  row.id='foreign-listen';row.invite_token=null;insert();
  db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,'foreign-listen',1,0,1,'','before','alice','別群','published','[]')").run(foreign);
 });const foreignBefore=s.db.prepare('SELECT * FROM events WHERE group_id=?').all(foreign),body=s.input(),h={...s.headers(),'x-group-id':foreign};
 const review=await s.pair(body,'/api/v2/me/legacy-requests/rooms/inspect',h);expect(review.statusCode).toBe(200);expect((await s.pair({...body,confirm:true,recovery_token:review.json().recovery_token},'/api/v2/me/legacy-requests/rooms/retry',h)).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT * FROM events WHERE group_id=?').all(foreign)).toEqual(foreignBefore);
 for(const db of [s.old,s.db])db.prepare("INSERT INTO finance_entries("+(db===s.db?'group_id,':'')+"id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES("+(db===s.db?'?,':'')+"?,'listen','expense',?,'before','alice','小青','before')").run(...(db===s.db?[groupId]:[]),'f'.repeat(16),JSON.stringify({amount_cents:100,funding:'payer',payer_id:accountKey('listen','alice'),room_id:room}));
 expect((await s.pair({...s.input({rooms:[]}),requestKey:'remove-funded-room-key'})).statusCode).toBe(409);s.tables();
});
