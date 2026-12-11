import {afterEach,expect,it} from 'vitest';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,accountScope,hash} from './security';
import {prepareRegistration} from './activity-registration';
import {originalRequestSignature} from './legacy-local';

const groupId='g_'+'a'.repeat(32),origin='https://original-legacy-registration.invalid',stamp='2026-12-10T03:37:10.000Z';
const personId='1111111111111111',waitingId='2222222222222222',key='a'.repeat(32);
type DB=ReturnType<typeof openDatabase>;
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function entropy<T>(label:string,work:()=>Promise<T>){
 const original=crypto.randomBytes;let n=0;crypto.randomBytes=((size:number)=>crypto.createHash('sha256').update(label+':'+n++).digest().subarray(0,size)) as typeof crypto.randomBytes;syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=original;syncBuiltinESMExports();}
}
async function setup(before?:(db:DB)=>void,after?:(db:DB)=>void){
 const old=openDatabase(':memory:');fixture(old);old.exec('DELETE FROM settlements; UPDATE events SET revision=1,capacity=1');
 for(const [id,user,status] of [[personId,'alice','confirmed'],[waitingId,'bob','waiting']]){
  old.prepare('INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES(?,\'listen\',?,\'individual\',?)').run('party-'+id,user,stamp);
  old.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,'listen',?,?,?,?, '原備註','self',?,?,?,1,'pending')").run(id,user,user,'party-'+id,user,status,stamp,stamp);
 }
 old.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'offline-destination',name:'',broadcast:true,replies:true}]}));before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-legacy-registration-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 db.prepare("UPDATE group_member_profiles SET nickname='群內稱呼與帳號不同',revision=revision+1 WHERE group_id=?").run(groupId);after?.(db);
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-legacy-registration-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false,activityBot:{enabled:true,baseURL:origin,keyboard:true,personalQueue:true}});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(id='alice')=>{const token='fixture-'+id,tokenHash=hash(token),scope=accountScope(id),security=createSecurity(db,origin,()=>new Date(stamp),'original-legacy-registration-unit');return {cookie:'kanban_session='+token,'x-account-scope':scope,origin,'x-csrf-token':security.csrf({kind:'member',id,nickname:id,tokenHash,scope})};};
 const pair=async(body:Record<string,unknown>,mode='inspect',h:Record<string,string>=headers(),url?:string)=>{
  const options:InjectOptions={method:'POST',url:url??'/api/v2/me/legacy-requests/registration/'+mode,headers:h,payload:body},label=JSON.stringify(options);
  const a=await entropy(label,()=>reference.inject(options)),b=await entropy(label,()=>app.inject(options));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){
  const cols=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(','),sql='SELECT '+cols+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);
  expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());
 }};
 const input=(method:string,suffix:string,data:Record<string,unknown>={})=>({requestKey:key,method,path:'/api/events/listen'+suffix,data});
 const complete=async(body:ReturnType<typeof input>,h=headers())=>{const before=db.serialize(),p=await pair(body,'inspect',h);expect(p.statusCode,p.body).toBe(200);expect(p.json().state).toBe('retryable');expect(db.serialize()).toEqual(before);tables();const retry={...body,confirm:true,recovery_token:p.json().recovery_token},r=await pair(retry,'retry',h);expect(r.statusCode,r.body).toBe(200);tables();const saved=db.serialize();await pair(retry,'retry',h);expect(db.serialize()).toEqual(saved);return retry;};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();};
 return {old,db,headers,pair,tables,input,complete,restart,request:(body:Record<string,unknown>,mode='retry')=>app.inject({method:'POST',url:'/api/v2/me/legacy-requests/registration/'+mode,headers:headers(),payload:body})};
}

it('keeps old self signup without a preview, original receipt signature, restart and account names',async()=>{
 const s=await setup(db=>db.exec('DELETE FROM attendees; DELETE FROM roster_parties'));
 const input=s.input('PUT','/registration',{note:'本人原稿'}),retry=await s.complete(input);
 expect(s.db.prepare('SELECT signature FROM request_results WHERE request_key=?').get(key)).toEqual({signature:originalRequestSignature(input.method,input.path,input.data)});
 await s.restart();await s.pair(retry,'retry');s.tables();
});
it('accepts a retained party preview and consent with the original recovery token',async()=>{
 const s=await setup(),event=s.old.prepare("SELECT * FROM events WHERE id='listen'").get() as any,user={id:'alice',nickname:'小青'},people=[{isSelf:false,name:'同行',note:'原稿',payerKind:'manager' as const}],preview=prepareRegistration(s.old,event,user,{people,queueMode:'individual',intent:'registered'},new Date(stamp)).preview;
 await s.complete(s.input('POST','/roster/parties',{base_revision:1,people:[{name:'同行',note:'原稿'}],preview_token:preview.token,conditions_version:1,accept_partial:true}));
});
it.each(['edit','confirm','split','withdraw','approve','reject','accepted','declined'])('preserves legacy %s, notices, audit names and frozen retry',async action=>{
 const s=await setup(db=>{
  if(action==='edit')db.prepare('UPDATE attendees SET user_id=NULL,name=?,payer_kind=? WHERE id=?').run('原同行','manager',personId);
  if(action==='confirm'||action==='split'){db.prepare('UPDATE attendees SET status=? WHERE id=?').run(action==='confirm'?'tentative':'waiting',personId);db.prepare("UPDATE roster_parties SET queue_mode='together' WHERE id=?").run('party-'+personId);}
  if(action==='approve'||action==='reject')db.prepare('UPDATE attendees SET withdrawal_requested=1 WHERE id=?').run(personId);
  if(action==='accepted'||action==='declined')db.exec('UPDATE events SET conditions_version=2');
 }),conditions=action==='accepted'||action==='declined',decision=action==='approve'||action==='reject',suffix='/attendees/'+personId+(conditions?'/conditions':decision?'/withdrawal':'');
 const body=s.input(action==='withdraw'?'DELETE':'PATCH',suffix,{base_revision:1,...(conditions?{conditions_version:2,decision:action,reason:'核對'}:decision?{decision:action,reason:'核對'}:action==='edit'?{name:'新同行',note:'更改',payer_kind:'manager'}:action==='withdraw'?{}:{action})});
 await s.complete(body);
});
it('preserves consent no-op without a new audit or notification',async()=>{
 const s=await setup(db=>db.prepare("UPDATE attendees SET confirmation_state='accepted' WHERE id=?").run(personId));
 await s.complete(s.input('PATCH','/attendees/'+personId+'/conditions',{base_revision:1,conditions_version:1,decision:'accepted'}));expect(s.db.prepare('SELECT count(*) n FROM event_audit').get()).toEqual({n:0});
});
it('preserves original account names in the native consent entry after a group nickname changes',async()=>{
 const s=await setup(db=>db.exec('UPDATE events SET conditions_version=2'));
 const r=await s.pair({revision:1,conditionsVersion:2,decision:'declined',reason:'核對安排'},'inspect',{...s.headers(),'idempotency-key':'aaaaaaaa-aaaa-4aaa-8aaa-000000000001'},'/api/v2/activities/listen/attendees/'+personId+'/conditions');
 expect(r.statusCode,r.body).toBe(200);s.tables();
});
it('keeps valid old self signup and bot work without rejoining a suspended original membership',async()=>{
 const s=await setup(db=>db.exec('DELETE FROM attendees; DELETE FROM roster_parties'),db=>db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupId));
 const before=s.db.prepare('SELECT * FROM group_memberships').all();await s.complete(s.input('PUT','/registration'));expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(before);
});
it.each([['alice',personId],['bob',waitingId]])('keeps %s consent and its bot notice when original membership is suspended',async(actor,id)=>{
 const s=await setup(db=>db.exec('UPDATE events SET conditions_version=2'),db=>db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id=?").run(groupId,actor));
 const membership=s.db.prepare('SELECT * FROM group_memberships').all(),body=s.input('PATCH','/attendees/'+id+'/conditions',{base_revision:1,conditions_version:2,decision:'declined',reason:'原安排確認'}),headers=s.headers(actor);
 const p=await s.pair(body,'inspect',headers);expect(p.statusCode,p.body).toBe(200);expect(p.json().state).toBe('retryable');
 const retry={...body,confirm:true,recovery_token:p.json().recovery_token},r=await s.pair(retry,'retry',headers);expect(r.statusCode,r.body).toBe(200);s.tables();
 expect(s.old.prepare("SELECT count(*) n FROM bot_outbox WHERE kind='conditions_declined'").get()).toEqual({n:1});
 const saved=s.db.serialize();await s.pair(retry,'retry',headers);expect(s.db.serialize()).toEqual(saved);expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(membership);
});
it('keeps native consent and its original private notice after membership has left',async()=>{
 const s=await setup(db=>db.exec('UPDATE events SET conditions_version=2'),db=>db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId));
 const membership=s.db.prepare('SELECT * FROM group_memberships').all();
 const r=await s.pair({revision:1,conditionsVersion:2,decision:'declined',reason:'原安排確認'},'inspect',{...s.headers('bob'),'idempotency-key':'aaaaaaaa-aaaa-4aaa-8aaa-000000000002'},'/api/v2/activities/listen/attendees/'+waitingId+'/conditions');
 expect(r.statusCode,r.body).toBe(200);s.tables();expect(s.db.prepare("SELECT count(*) n FROM bot_outbox WHERE kind='conditions_declined'").get()).toEqual({n:1});
 expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(membership);
});
it.each(['signup','confirm','split','withdraw','withdraw-request'])('keeps suspended original participant %s notices and account names',async action=>{
 const s=await setup(db=>{
  db.exec('UPDATE events SET bot_enabled=1');
  if(action==='signup'){db.prepare('DELETE FROM attendees WHERE id=?').run(waitingId);db.prepare('DELETE FROM roster_parties WHERE id=?').run('party-'+waitingId);}
  if(action==='confirm'){db.exec('UPDATE events SET capacity=2');db.prepare("UPDATE attendees SET status='tentative' WHERE id=?").run(waitingId);}
  if(action==='split'){db.exec('UPDATE events SET capacity=2');db.prepare("UPDATE roster_parties SET queue_mode='together' WHERE id=?").run('party-'+waitingId);}
  if(action==='withdraw-request'){db.exec("UPDATE events SET withdrawal_deadline='2026-12-01T00:00:00+00:00'");db.prepare("UPDATE attendees SET status='confirmed' WHERE id=?").run(waitingId);}
 },db=>db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId));
 const membership=s.db.prepare('SELECT * FROM group_memberships').all(),suffix=action==='signup'?'/registration':'/attendees/'+waitingId;
 await s.complete(s.input(action==='signup'?'PUT':action.startsWith('withdraw')?'DELETE':'PATCH',suffix,{base_revision:1,...(['confirm','split'].includes(action)?{action}:{}),...(action==='withdraw-request'?{reason:'退出原因'}:{})}),s.headers('bob'));
 expect(s.old.prepare('SELECT count(*) n FROM bot_outbox').get()).not.toEqual({n:0});expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(membership);
});
it('keeps original notices isolated from another group sharing the same account ids',async()=>{
 let foreignId='';const s=await setup(db=>db.exec('UPDATE events SET bot_enabled=1'),db=>{
  foreignId=provisionGroup(db,{name:'隔離群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
  const duplicate:Record<string,unknown>={...(db.prepare("SELECT * FROM events WHERE group_id=? AND id='listen'").get(groupId) as Record<string,unknown>),group_id:foreignId};delete duplicate.seq;
  expect(()=>db.prepare('INSERT INTO events('+Object.keys(duplicate).map(k=>'"'+k+'"').join(',')+') VALUES('+Object.keys(duplicate).map(()=>'?').join(',')+')').run(...Object.values(duplicate))).toThrow('Group ownership is immutable');
  for(const table of ['events','roster_parties','attendees'])for(const source of db.prepare('SELECT * FROM '+table+' WHERE group_id=?').all(groupId) as Record<string,unknown>[]){
   const row:Record<string,unknown>={...source,group_id:foreignId,id:'foreign-'+source.id,...(table==='events'?{title:'他群獨有活動',owner_id:'bob'}:{event_id:'foreign-'+source.event_id}),...(table==='attendees'?{party_id:'foreign-'+source.party_id}:{})};delete row.seq;
   db.prepare('INSERT INTO '+table+'('+Object.keys(row).map(k=>'"'+k+'"').join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));
  }
  db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId);
 }),foreign=()=>groupOwnedTables.map(table=>[table,s.db.prepare('SELECT * FROM '+table+' WHERE group_id=? ORDER BY rowid').all(foreignId)]),before=foreign();
 await s.complete(s.input('DELETE','/attendees/'+waitingId,{base_revision:1}),s.headers('bob'));expect(foreign()).toEqual(before);
 const outbox=s.db.prepare('SELECT group_id,payload_json FROM bot_outbox').all() as {group_id:string;payload_json:string}[];
 expect(outbox.length).toBeGreaterThan(0);expect(outbox.every(row=>row.group_id===groupId&&!row.payload_json.includes('他群獨有活動'))).toBe(true);
});
it('acknowledges a frozen original receipt before mutability without new membership or receipt adoption',async()=>{
 const body={requestKey:key,method:'DELETE',path:'/api/events/listen/attendees/'+personId,data:{base_revision:1}},s=await setup(db=>{
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,originalRequestSignature(body.method,body.path,body.data),'{"id":"listen","starts_at":"before"}',200,'before');db.exec("UPDATE events SET lifecycle='ended',revision=9");
 },db=>db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=?").run(groupId)),before=s.db.serialize();
 const r=await s.pair(body);expect(r.statusCode).toBe(200);expect(r.json().state).toBe('committed');expect(s.db.serialize()).toEqual(before);await s.pair({...body,confirm:true,recovery_token:'0'.repeat(64)},'retry');expect(s.db.serialize()).toEqual(before);s.tables();
});
it('keeps body parsing and current person authorization before receipt lookup',async()=>{
 const s=await setup(),before=s.db.serialize();await s.pair({},'inspect',{});await s.pair(s.input('DELETE','/attendees/'+personId,{base_revision:1}),'inspect',s.headers('bob'));expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['inspect','retry'])('keeps the original music gate before malformed %s bodies',async mode=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp)),before=s.db.serialize();
 const r=await s.pair({},mode);expect(r.statusCode).toBe(403);expect(r.json().code).toBe('MUSIC_ACCESS_REQUIRED');expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['inspect','retry'])('keeps the original music gate before frozen %s receipts',async mode=>{
 const body={requestKey:key,method:'DELETE',path:'/api/events/listen/attendees/'+personId,data:{base_revision:1}},s=await setup(db=>{
  db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp);
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,originalRequestSignature(body.method,body.path,body.data),'{"id":"listen","starts_at":"before"}',200,'before');db.exec("UPDATE events SET lifecycle='ended',revision=9");
 }),before=s.db.serialize();
 const r=await s.pair(mode==='inspect'?body:{...body,confirm:true,recovery_token:'0'.repeat(64)},mode);expect(r.statusCode).toBe(403);expect(r.json().code).toBe('MUSIC_ACCESS_REQUIRED');expect(s.db.serialize()).toEqual(before);s.tables();
});
it('does not apply another group music policy to an original recovery operation',async()=>{
 const s=await setup(undefined,db=>{
  const foreign=provisionGroup(db,{name:'隔離群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;
  db.prepare("INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,'music_access_required',0,1,?)").run(foreign,stamp);
 });
 const r=await s.pair(s.input('PUT','/registration',{note:'原報名草稿'}));expect(r.statusCode).toBe(200);expect(r.json().state).toBe('retryable');s.tables();
});
it('rejects stale review after an original account name changes',async()=>{
 const s=await setup(),body=s.input('DELETE','/attendees/'+personId,{base_revision:1}),p=await s.pair(body);expect(p.statusCode).toBe(200);
 s.old.exec("UPDATE users SET nickname='新帳號稱呼' WHERE id='alice'");s.db.exec("UPDATE users SET nickname='新帳號稱呼' WHERE id='alice'");const before=s.db.serialize();const r=await s.pair({...body,confirm:true,recovery_token:p.json().recovery_token},'retry');expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('cannot select another group through a header or a legacy path',async()=>{
 let foreignId='';const s=await setup(undefined,db=>{foreignId=provisionGroup(db,{name:'隔離群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;const row={...(db.prepare("SELECT * FROM events WHERE group_id=? AND id='listen'").get(groupId) as Record<string,unknown>),group_id:foreignId,id:'foreign'};db.prepare('INSERT INTO events('+Object.keys(row).map(k=>'"'+k+'"').join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));}),before=s.db.serialize();
 const r=await s.pair({...s.input('PUT','/registration'),path:'/api/events/foreign/registration'},'inspect',{...s.headers(),'x-group-id':foreignId});expect(r.statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['group_request_results','group_request_result_scopes','group_activity_operations'])('rolls back business and global receipts when required %s insertion is ignored',async table=>{
 const s=await setup(db=>db.exec('DELETE FROM attendees; DELETE FROM roster_parties')),body=s.input('PUT','/registration'),p=await s.pair(body);expect(p.statusCode,p.body).toBe(200);
 s.db.exec("CREATE TRIGGER required_fail BEFORE INSERT ON "+table+" BEGIN SELECT RAISE(IGNORE); END");const before=s.db.serialize();const r=await s.request({...body,confirm:true,recovery_token:p.json().recovery_token});expect(r.statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
