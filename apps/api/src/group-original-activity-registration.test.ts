import {afterEach,expect,it} from 'vitest';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {PreviewRegistration,SubmitRegistration,ChangeRegistration} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,accountScope,hash} from './security';
import {prepareRegistration} from './activity-registration';

const groupId='g_'+'a'.repeat(32),origin='https://original-registration.invalid',stamp='2026-12-10T03:37:10.000Z',key='aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
type DB=ReturnType<typeof openDatabase>;
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const input=(revision=1)=>PreviewRegistration.parse({revision,people:[{isSelf:false,name:'同行',note:'原報名',payerKind:'manager'}],queueMode:'individual',intent:'registered'});
const submission=(db:DB,id='listen')=>{
 const event=db.prepare('SELECT * FROM events WHERE id=?').get(id) as any,user=db.prepare("SELECT id,nickname FROM users WHERE id='alice'").get() as {id:string;nickname:string},preview=input(event.revision);
 return SubmitRegistration.parse({...preview,previewToken:prepareRegistration(db,event,user,preview,new Date(stamp)).preview.token,conditionsVersion:event.conditions_version,acceptConditions:true,acceptPartial:true,confirm:true});
};
const signature=(payload:unknown,action='signup',personId='',id='listen')=>'activity-registration:'+encodeURIComponent(id)+':'+encodeURIComponent(personId)+':'+action+':'+hash(JSON.stringify(payload));
async function entropy<T>(label:string,work:()=>Promise<T>){
 const original=crypto.randomBytes;let n=0;crypto.randomBytes=((size:number)=>crypto.createHash('sha256').update(label+':'+n++).digest().subarray(0,size)) as typeof crypto.randomBytes;syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=original;syncBuiltinESMExports();}
}
async function setup(before?:(db:DB)=>void,bot=false){
 const old=openDatabase(':memory:');fixture(old);old.exec('DELETE FROM settlements; UPDATE events SET revision=1');
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('registration-visitor'),'2026-12-11T03:37:10.000Z',stamp);before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-registration-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-registration-unit',qqProfileClientId:'current-app',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false,activityBot:bot?{enabled:true,baseURL:origin,keyboard:true,personalQueue:true}:undefined});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(id:string|null='alice')=>{
  const token=id?'fixture-'+id:'registration-visitor',tokenHash=hash(token),scope=id?accountScope(id):hash('kanban-visitor-v1:'+tokenHash),security=createSecurity(db,origin,()=>new Date(stamp),'original-registration-unit');
  const device=id?{kind:'member' as const,id,nickname:id,tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};
  return {cookie:'kanban_session='+token,'x-account-scope':scope,origin,'x-csrf-token':security.csrf(device),'idempotency-key':key};
 };
 const pair=async(options:InjectOptions,label=JSON.stringify(options))=>{
  const a=await entropy(label,()=>reference.inject(options)),b=await entropy(label,()=>app.inject(options));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const tables=()=>{
  for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){
   const cols=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(','),sql='SELECT '+cols+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);
   expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());
  }
 };
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();};
 return {old,db,headers,pair,tables,restart,request:(options:InjectOptions)=>app.inject(options)};
}

it('preserves the original preview token, account names, ignored queries and read-only context',async()=>{
 const s=await setup(),before=s.db.serialize();
 for(const url of ['/api/v2/activities/listen/registration?ignored=1','/api/v2/activities/listen/registration/preview']){
  const r=await s.pair({url,method:url.includes('/preview')?'POST':'GET',headers:s.headers(),...(url.includes('/preview')?{payload:input()}:{} )});expect(r.statusCode).toBe(200);
 }
 expect(s.db.serialize()).toEqual(before);s.tables();
});
it('preserves native detail bytes and configured owner avatars without exposing them to anonymous readers',async()=>{
 const s=await setup();
 for(const db of [s.old,s.db])db.exec(`INSERT INTO external_identities VALUES('qq','current-app','alice-subject','alice','A','before');
  INSERT INTO external_profiles VALUES('qq','current-app','alice','http://q1.qlogo.cn/alice.png');`);
 expect((await s.pair({url:'/api/v2/activities/listen',headers:s.headers('bob')})).json().ownerAvatarUrl).toBe('https://q1.qlogo.cn/alice.png');
 expect((await s.pair({url:'/api/v2/activities/listen'})).json()).not.toHaveProperty('ownerAvatarUrl');
 for(const db of [s.old,s.db])db.exec("UPDATE external_profiles SET avatar_url='https://example.org/private'");
 expect((await s.pair({url:'/api/v2/activities/listen',headers:s.headers('bob')})).json().ownerAvatarUrl).toBe('');s.tables();
});
it.each(['anonymous','scope','csrf','origin','missing'])('keeps %s rejection before malformed preview input',async mode=>{
 const s=await setup(),headers=mode==='anonymous'?{}:{...s.headers(),...(mode==='scope'?{'x-account-scope':'wrong'}:mode==='csrf'?{'x-csrf-token':'wrong'}:mode==='origin'?{origin:'https://other.invalid'}:{})};
 const r=await s.pair({method:'POST',url:'/api/v2/activities/'+(mode==='missing'?'missing':'listen')+'/registration/preview',headers,payload:{}});
 expect(r.statusCode).toBe(mode==='anonymous'?401:mode==='scope'?409:mode==='missing'?404:403);s.tables();
});
it('submits a preview issued before migration and retains original global receipts, retries and recovery',async()=>{
 let payload:ReturnType<typeof submission>;const s=await setup(db=>{payload=submission(db);}),options={method:'POST' as const,url:'/api/v2/activities/listen/registration',headers:s.headers(),payload:payload!};
 expect((await s.pair(options)).statusCode).toBe(200);s.tables();const before=s.db.serialize();
 expect((await s.pair(options)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);
 await s.pair({url:'/api/v2/activities/registration-results/'+key,headers:s.headers()});await s.restart();await s.pair(options);s.tables();
});
it.each(['edit','withdraw','approve','reject'])('retains %s work, original notices and native receipt signatures',async action=>{
 const s=await setup(db=>{
  db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,status,payer_kind,withdrawal_requested,withdrawal_reason,created_at,updated_at) VALUES('person','listen','bob','同行','confirmed','manager',1,'原申請',?,?)").run(stamp,stamp);
  if(action==='edit')db.prepare("UPDATE attendees SET manager_id='alice' WHERE id='person'").run();
 },true),payload=ChangeRegistration.parse({revision:1,action,name:'新的同行',note:'更改',payerKind:'manager',reason:'核對',confirm:true});
 expect((await s.pair({method:'POST',url:'/api/v2/activities/listen/attendees/person/registration',headers:s.headers(),payload})).statusCode).toBe(200);s.tables();
 await s.pair({method:'POST',url:'/api/v2/activities/listen/attendees/person/registration',headers:s.headers(),payload});s.tables();
});
it('replays a frozen signup before mutability without enrolling a suspended original member',async()=>{
 let payload:ReturnType<typeof submission>;const s=await setup(db=>{
  payload=submission(db);db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,signature(payload),'{"id":"listen","revision":1,"removed":false,"extra":1}',200,'before');db.prepare("UPDATE events SET lifecycle='ended',revision=9 WHERE id='listen'").run();
 });
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupId);
 const members=s.db.prepare('SELECT * FROM group_memberships').all(),access=s.db.prepare('SELECT * FROM event_access').all(),r=await s.pair({method:'POST',url:'/api/v2/activities/listen/registration',headers:s.headers(),payload:payload!});
 expect(r.statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(members);expect(s.db.prepare('SELECT * FROM event_access').all()).toEqual(access);
});
it.each(['ABORT','IGNORE'])('rolls back all signup and receipt changes if required global receipt insertion uses %s',async kind=>{
 const s=await setup(),before=s.db.serialize(),payload=submission(s.old);s.db.exec("CREATE TRIGGER fail_original_registration BEFORE INSERT ON request_results BEGIN SELECT RAISE("+kind+(kind==='ABORT'?",'offline required receipt failure'":'')+"); END");
 const withTrigger=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/activities/listen/registration',headers:s.headers(),payload});expect(r.statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(withTrigger);
 s.db.exec('DROP TRIGGER fail_original_registration');expect(s.db.serialize().length).toBe(before.length);s.tables();
});
it.each(['ABORT','ROLLBACK'] as const)('preserves native optional %s failure, receipt absence and same-key retry',async kind=>{
 const s=await setup(db=>{db.exec("UPDATE events SET bot_enabled=1 WHERE id='listen'");db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true}));},true),payload=submission(s.old),options={method:'POST' as const,url:'/api/v2/activities/listen/registration',headers:s.headers(),payload};
 for(const db of [s.old,s.db])db.exec("CREATE TRIGGER abort_optional BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE("+kind+",'synthetic transaction loss'); END");
 const before=s.db.serialize(),response=await s.pair(options);
 expect(response.statusCode).toBe(kind==='ROLLBACK'?500:200);s.tables();
 const receipt={url:'/api/v2/activities/registration-results/'+key,headers:s.headers()};
 if(kind==='ROLLBACK'){
  expect(s.db.serialize()).toEqual(before);
  expect((await s.pair(receipt)).json()).toEqual({state:'not_found'});
 }
 for(const db of [s.old,s.db])db.exec('DROP TRIGGER abort_optional');
 expect((await s.pair(options)).statusCode).toBe(200);s.tables();const committed=s.db.serialize();
 expect((await s.pair(options)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(committed);
 expect((await s.pair(receipt)).json().state).toBe('completed');await s.restart();await s.pair(options);s.tables();
});
it('rejects globally reused operation keys and ignores public group selectors',async()=>{
 const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,'another-domain','{}',200,'before')),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 const payload=submission(s.old),before=s.db.serialize(),r=await s.pair({method:'POST',url:'/api/v2/activities/listen/registration',headers:{...s.headers(),'x-group-id':other,'x-original-group':other},payload});expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
