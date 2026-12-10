import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {fixture} from '../testsupport/fixture';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';

const origin='https://original-access.invalid',groupId='g_'+'a'.repeat(32),stamp='2026-12-10T03:37:10.000Z',token='a'.repeat(32),key='aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
async function setup(before?:(db:ReturnType<typeof openDatabase>)=>void){
 const old=openDatabase(':memory:');fixture(old);old.prepare('UPDATE events SET revision=1,invite_token=?').run(token);
 old.prepare("INSERT INTO visitor_sessions VALUES(?,?,?)").run(hash('access-visitor'),'2026-12-11T03:37:10.000Z',stamp);before?.(old);
 const {default:Database}=await import('better-sqlite3');const db=new Database(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-access-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const other=provisionGroup(db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 const options=(database:typeof old)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-access-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(user:string|null='bob')=>{
  const credential=user?'fixture-'+user:'access-visitor',tokenHash=hash(credential),scope=user?accountScope(user):hash('kanban-visitor-v1:'+tokenHash);
  const security=createSecurity(db,origin,()=>new Date(stamp),'original-access-unit'),device=user?{kind:'member' as const,id:user,nickname:user,tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};
  return {cookie:'kanban_session='+credential,'x-account-scope':scope,origin,'x-csrf-token':security.csrf(device)};
 };
 const get=(path:string,headers:Record<string,string>=browser(),target=app,address='127.0.0.1')=>target.inject({url:'/api/v2/activities/'+path,headers,remoteAddress:address});
 const accept=(payload:object={revision:1,confirm:true},headers:Record<string,string>=browser(),target=app,k=key,t=token)=>target.inject({method:'POST',url:'/api/v2/activities/invite/access/'+t+'/accept',payload,headers:{...headers,'idempotency-key':k}});
 const compare=async(path:string,headers:Record<string,string>={})=>{const a=await get(path,headers,reference),b=await get(path,headers);expect(b.statusCode,path).toBe(a.statusCode);expect(b.rawPayload,path).toEqual(a.rawPayload);return b;};
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema'").all() as {name:string}[]){
  const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),scoped=groupOwnedTables.includes(name as typeof groupOwnedTables[number]);
  expect(db.prepare('SELECT '+columns+' FROM "'+name+'"'+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(scoped?[groupId]:[])),name).toEqual(old.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all());
 }};
 return {db,old,other,app,reference,browser,get,accept,compare,tables};
}

it('preserves every fixture activity read, original share URL, ignored queries and identity denial order',async()=>{
 const s=await setup();for(const id of ['listen','karaoke','past','invite','draft','deleted','missing'])for(const actor of ['alice','bob',null])for(const suffix of ['share','copy-source'])await s.compare(id+'/'+suffix+'?ignored=1',s.browser(actor));
 expect((await s.compare('listen/share')).json()).toEqual({id:'listen',path:'/activities/listen',invitation:false});
 expect((await s.compare('invite/share',s.browser('alice'))).json()).toEqual({id:'invite',path:'/activities/invite/access/'+token,invitation:true});
 const copy=(await s.compare('listen/copy-source',s.browser())).json();expect(Object.keys(copy.values).sort()).toEqual(['capacity','category','description','durationHours','feePolicy','location','minimumParticipants','timezone','title','visibility'].sort());s.tables();
});

it('previews tokens without account scope, grants or writes and rejects unavailable activities',async()=>{
 const s=await setup(),before=s.db.serialize();for(const headers of [{},s.browser(),{...s.browser(),'x-account-scope':'stale'}])expect((await s.compare('invite/access/'+token+'?ignored=1',headers)).json()).toEqual({id:'invite',title:'私人活動',revision:1});
 for(const id of ['draft','deleted','missing'])expect((await s.compare(id+'/access/'+token)).statusCode).toBe(404);
 expect((await s.compare('invite/access/not-valid')).statusCode).toBe(400);expect((await s.compare('invite/access/'+'b'.repeat(32))).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);s.tables();
});

it('preserves original signatures, paired receipts, stale replay and withdrawal without repeating grants',async()=>{
 const s=await setup();const a=await s.accept(undefined,undefined,s.reference),b=await s.accept();expect(b.rawPayload).toEqual(a.rawPayload);expect(b.statusCode,b.body).toBe(200);s.tables();
 const old=s.old.prepare('SELECT * FROM request_results').get();expect(s.db.prepare('SELECT * FROM request_results').get()).toEqual(old);expect(s.db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results').get()).toEqual(old);
 s.old.exec("UPDATE events SET revision=2 WHERE id='invite'");s.db.prepare("UPDATE events SET revision=2 WHERE group_id=? AND id='invite'").run(groupId);
 expect((await s.accept()).rawPayload).toEqual((await s.accept(undefined,undefined,s.reference)).rawPayload);
 expect((await s.accept({revision:2,confirm:true})).rawPayload).toEqual((await s.accept({revision:2,confirm:true},undefined,s.reference)).rawPayload);
 s.old.exec("DELETE FROM event_access WHERE event_id='invite'");s.db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id='invite'").run(groupId);
 expect((await s.accept()).statusCode).toBe(404);expect((await s.accept(undefined,undefined,s.reference)).statusCode).toBe(404);s.tables();
});

it.each(['alice','bob'])('adopts frozen %s receipts only after original current access and preserves original timestamp',async actor=>{
 const signature='activity-access:'+hash(JSON.stringify({id:'invite',token,input:{revision:1,confirm:true}}));
 const s=await setup(db=>{db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(actor,key,signature,'{"id":"invite","granted":true}',200,'before');if(actor==='bob')db.prepare('INSERT INTO event_access VALUES(?,?,?)').run('invite',actor,'before');});
 const a=await s.accept(undefined,s.browser(actor),s.reference),b=await s.accept(undefined,s.browser(actor));expect(b.statusCode,b.body).toBe(200);expect(b.rawPayload).toEqual(a.rawPayload);s.tables();
 expect(s.db.prepare('SELECT created_at FROM group_request_results').get()).toEqual({created_at:'before'});expect(s.db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes').get()).toEqual({scope_kind:'group',group_id:groupId});
 expect(s.db.prepare('SELECT * FROM group_activity_authority_operations').all()).toEqual([]);
 s.old.prepare("DELETE FROM event_access WHERE event_id='invite'").run();s.db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id='invite'").run(groupId);
 expect((await s.accept(undefined,s.browser(actor))).statusCode).toBe(actor==='alice'?200:404);expect((await s.accept(undefined,s.browser(actor),s.reference)).statusCode).toBe(actor==='alice'?200:404);s.tables();
});

it.each(['token','draft','deleted'])('rejects %s before frozen receipt replay',async kind=>{
 const signature='activity-access:'+hash(JSON.stringify({id:'invite',token,input:{revision:1,confirm:true}}));
 const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,signature,'{"id":"invite","granted":true}',200,stamp));
 const field=kind==='token'?'invite_token':kind==='draft'?'lifecycle':'status',value=kind==='token'?'b'.repeat(32):kind;
 s.old.prepare('UPDATE events SET '+field+"=? WHERE id='invite'").run(value);s.db.prepare('UPDATE events SET '+field+"=? WHERE group_id=? AND id='invite'").run(value,groupId);
 const a=await s.accept(undefined,s.browser('alice'),s.reference),b=await s.accept(undefined,s.browser('alice'));expect(b.rawPayload).toEqual(a.rawPayload);expect(b.statusCode).toBe(404);expect(s.db.prepare('SELECT * FROM group_request_results').all()).toEqual([]);s.tables();
});

it('preserves confirmation, revision, CSRF, scope and authentication failures',async()=>{
 const s=await setup();for(const payload of [{revision:0,confirm:true},{revision:2,confirm:true},{revision:1,confirm:false},{revision:1,confirm:true,extra:true}]){const a=await s.accept(payload,undefined,s.reference),b=await s.accept(payload);expect(b.statusCode).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);}
 for(const patch of [{origin:'https://other.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{cookie:''}]){const h={...s.browser(),...patch},a=await s.accept(undefined,h,s.reference),b=await s.accept(undefined,h);expect(b.rawPayload).toEqual(a.rawPayload);expect(b.statusCode).toBe(a.statusCode);}
 const a=await s.accept(undefined,s.browser(null),s.reference),b=await s.accept(undefined,s.browser(null));expect(b.statusCode).toBe(401);expect(b.rawPayload).toEqual(a.rawPayload);s.tables();
});

it.each(['event_access','request_results','group_request_results','group_request_result_scopes'])('rolls back all writes if %s aborts or silently ignores insertion',async table=>{
 for(const failure of ['ABORT','IGNORE']){const s=await setup();s.db.exec('CREATE TRIGGER reject_access BEFORE INSERT ON '+table+' BEGIN SELECT RAISE('+failure+(failure==='ABORT'?",'unit'":'')+'); END');
  const before=s.db.serialize(),response=await s.accept();expect(response.statusCode,response.body).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);
 }
});

it.each(['group_request_results','group_request_result_scopes'])('rolls back frozen receipt adoption if %s ignores mutation',async table=>{
 const signature='activity-access:'+hash(JSON.stringify({id:'invite',token,input:{revision:1,confirm:true}}));
 const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,signature,'{"id":"invite","granted":true}',200,stamp));
 s.db.exec('CREATE TRIGGER reject_adoption BEFORE '+(table==='group_request_results'?'INSERT':'UPDATE')+' ON '+table+' BEGIN SELECT RAISE(IGNORE); END');
 const before=s.db.serialize(),r=await s.accept(undefined,s.browser('alice'));expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});

it('refuses changed frozen receipt bytes and foreign receipt scope without adopting or granting',async()=>{
 const signature='activity-access:'+hash(JSON.stringify({id:'invite',token,input:{revision:1,confirm:true}}));
 for(const kind of ['receipt','scope']){const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,signature,'{"id":"invite","granted":true}',200,stamp));
  if(kind==='receipt')s.db.prepare("UPDATE request_results SET created_at='changed'").run();else s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=?").run(s.other);
  const before=s.db.serialize(),r=await s.accept(undefined,s.browser('alice'));expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
 }
});

it('binds retained reads to the original group; foreign admin and public selectors cannot grant access',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at,invite_token) SELECT ?,'foreign',owner_id,title,category,location,starts_at,deadline,capacity,description,created_at,invite_token FROM events WHERE group_id=? AND id='listen'").run(s.other,groupId);
 const h={...s.browser(),'x-group-id':s.other,'x-original-group':s.other},before=s.db.serialize();
 for(const suffix of ['share','copy-source','access/'+token])expect((await s.get('foreign/'+suffix,h)).statusCode).toBe(404);
 expect((await s.get('invite/share',h)).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
});

it('permits an original token holder without group membership to grant only that activity',async()=>{
 const s=await setup();for(const db of [s.old,s.db]){db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run('charlie',hash('fixture-charlie'),'新帳號',stamp);db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-charlie'),'charlie',stamp);}
 const h=s.browser('charlie'),a=await s.accept(undefined,h,s.reference),b=await s.accept(undefined,h);expect(b.statusCode,b.body).toBe(200);expect(b.rawPayload).toEqual(a.rawPayload);s.tables();
 expect(s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId,'charlie')).toBeUndefined();expect((await s.get('invite/copy-source',h)).statusCode).toBe(200);expect((await s.get('invite/share',h)).statusCode).toBe(403);
});

it('keeps the 30 per minute preview limit and original error bytes',async()=>{
 const s=await setup();for(let i=0;i<31;i++){const a=await s.get('invite/access/'+token,{},s.reference,'127.0.0.31'),b=await s.get('invite/access/'+token,{},s.app,'127.0.0.31');expect(b.statusCode).toBe(i<30?200:429);expect(b.rawPayload).toEqual(a.rawPayload);}s.tables();
});

it('preserves the original enabled music gate before parsing; foreign saved selections cannot satisfy it',async()=>{
 const s=await setup(db=>{db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp);db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run('m_'+'a'.repeat(32),'alice',stamp);db.prepare('INSERT INTO music_selections VALUES(?,?,3,0)').run('m_'+'a'.repeat(32),'main-0');});
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) SELECT ?,'foreign-main',name,kind FROM music_entries WHERE group_id=? AND id='main-0'").run(s.other,groupId);
 s.db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(s.other,'m_'+'b'.repeat(32),'bob',stamp);s.db.prepare('INSERT INTO music_selections VALUES(?,?,?,3,0)').run(s.other,'m_'+'b'.repeat(32),'foreign-main');
 for(const path of ['listen/share','listen/copy-source','invite/access/'+token,'invite/access/not-valid'])for(const actor of ['alice','bob',null])await s.compare(path+'?ignored=1',s.browser(actor));
 for(const actor of ['alice','bob',null]){const h=s.browser(actor),a=await s.accept(undefined,h,s.reference),b=await s.accept(undefined,h);expect(b.statusCode).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);}
 const invalid={revision:1,confirm:false},a=await s.accept(invalid,s.browser('bob'),s.reference),b=await s.accept(invalid);expect(b.statusCode).toBe(403);expect(b.rawPayload).toEqual(a.rawPayload);s.tables();
});
