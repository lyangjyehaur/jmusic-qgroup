import crypto,{createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {afterEach,expect,it} from 'vitest';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {LegacyParticipantInspection} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {originalRequestSignature} from './legacy-local';

const origin='https://original-participants.invalid',stamp='2026-11-17T00:00:00Z',groupId='g_'+'a'.repeat(32);
type Database=ReturnType<typeof openDatabase>;
let clockTime=Date.parse(stamp);
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const token='a'.repeat(32),personId='1'.repeat(16),itemId='2'.repeat(16);
const input=(suffix='/claims',data:Record<string,unknown>={attendee_id:personId,reason:' 原認領 '},method:'POST'|'PATCH'='POST')=>({method,path:'/api/events/listen'+suffix,data:{base_revision:1,...data},requestKey:hash(method+suffix+JSON.stringify(data)).slice(0,32)});
const receipt=(db:Database,value:ReturnType<typeof input>=input(),actor='alice',json='{"id":"listen","starts_at":"2099-12-12T06:00:00+00:00"}')=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(actor,value.requestKey,originalRequestSignature(value.method,value.path,value.data),json,200,'before');
async function entropy<T>(label:string,work:()=>Promise<T>){
 const bytes=crypto.randomBytes,uuid=crypto.randomUUID,dateNow=Date.now;let n=0;
 Date.now=()=>clockTime;
 crypto.randomBytes=((size:number)=>{const result:Buffer[]=[];for(let left=size;left>0;){const block=createHash('sha256').update(label+':'+n++).digest();result.push(block.subarray(0,left));left-=Math.min(left,block.length);}return Buffer.concat(result);}) as typeof crypto.randomBytes;
 crypto.randomUUID=()=>{const h=hash(label+':'+n++);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=bytes;crypto.randomUUID=uuid;Date.now=dateNow;syncBuiltinESMExports();}
}
async function setup(before?:(db:Database)=>void){
 const old=openDatabase(':memory:');fixture(old);old.prepare('UPDATE events SET revision=1,bot_enabled=1').run();
 old.prepare("UPDATE events SET lifecycle='ongoing',capacity=1 WHERE id='listen'").run();
 old.prepare("INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party','listen','alice','individual',?)").run(stamp);
 old.prepare("INSERT INTO attendees(id,event_id,manager_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,'listen','alice','party','原同行','原備註','manager','confirmed',?,?,1,'accepted')").run(personId,stamp,stamp);
 old.prepare("UPDATE bot_settings SET config_json=?").run(JSON.stringify({enabled:true,groups:null}));before?.(old);
 const {default:SQLite}=await import('better-sqlite3');const db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-patch-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 let time=stamp;
 const options=(database:Database)=>({db:database,origin,now:()=>new Date(time),csrfSecret:'original-patch-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:true,activityBot:{enabled:true,baseURL:origin,keyboard:true,personalQueue:true}});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;
 const httpClock=()=>{for(const instance of [reference,app])instance.addHook('onRequest',async(_request,reply)=>{reply.raw.setHeader('Date',new Date(time).toUTCString());});};
 httpClock();await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(actor='alice')=>{const credential='fixture-'+actor,tokenHash=hash(credential),scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(time),'original-patch-unit');return {cookie:'kanban_session='+credential,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:'',tokenHash,scope})};};
 const compare=async(body:unknown=input(),mode='inspect',h:Record<string,string>=browser())=>{
  const opts:InjectOptions={method:'POST',url:'/api/v2/me/legacy-requests/participants/'+mode,headers:h,payload:body as Record<string,unknown>};
  clockTime=new Date(time).getTime();
  const label=JSON.stringify(body),a=await entropy(label,()=>reference.inject(opts)),b=await entropy(label,()=>app.inject(opts));
  expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers,JSON.stringify({reference:a.headers,candidate:b.headers})).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const tables=()=>{const names=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[];
  for(const {name} of names){const cols=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT rowid AS __original_rowid,'+cols+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as never);
   expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}
 };
 const prepared=async(value:ReturnType<typeof input>,actor='alice')=>{const oldBefore=old.serialize(),before=db.serialize(),r=await compare(value,'inspect',browser(actor));expect(r.statusCode,r.body).toBe(200);
  const result=LegacyParticipantInspection.parse(r.json());expect(result.state).toBe('retryable');expect(old.serialize()).toEqual(oldBefore);expect(db.serialize()).toEqual(before);if(result.state!=='retryable')throw Error('Expected a retryable original operation');return {...value,confirm:true,recovery_token:result.recovery_token};};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;httpClock();await reference.ready();await app.ready();};
 const both=(oldSQL:string,newSQL:string,...args:(string|number)[])=>{old.prepare(oldSQL).run(...args);db.prepare(newSQL).run(groupId,...args);};
 return {old,db,browser,compare,prepared,tables,restart,both,clock:(value:string)=>{time=value;},request:(opts:InjectOptions)=>app.inject(opts)};
}

function claim(db:Database,status='invited'){db.prepare('INSERT INTO attendee_claims VALUES(?,?,?,?,?,?,?,?,?,NULL)').run(itemId,'listen',personId,token,'alice',status==='requested'?'bob':null,status,'2026-11-24T00:00:00+00:00',stamp);}
const onsite=(data:Record<string,unknown>={})=>input('/onsite',{people:[{is_self:true},{name:'\u0085\ufeff\u001f',note:'原備註',payer_kind:'self'}],reason:'現場核對',accept_terms:true,conditions_version:1,allow_over_capacity:true,override_waitlist:true,...data});
const membership=['active','suspended','left'] as const;
async function complete(s:Awaited<ReturnType<typeof setup>>,v:ReturnType<typeof input>,actor='alice'){
 const b=await s.prepared(v,actor),r=await s.compare(b,'retry',s.browser(actor));expect(r.statusCode,r.body).toBe(200);s.tables();
 const old=s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(actor,v.requestKey);
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,actor,v.requestKey)).toEqual(old);
 expect(s.db.prepare('SELECT 1 FROM group_activity_operations WHERE group_id=? AND request_key=?').get(groupId,v.requestKey)).toBeUndefined();
 const before=s.db.serialize();await s.compare(b,'retry',s.browser(actor));expect(s.db.serialize()).toEqual(before);await s.restart();s.clock('2026-12-20T00:00:00Z');await s.compare(b,'retry',s.browser(actor));expect(s.db.serialize()).toEqual(before);s.tables();return r;
}
const variants=['issue','request','approve-manager','approve-self','approve-transfer','reject','revoke','unknown','present','absent','late','left','onsite'];
it.each(variants.flatMap(variant=>membership.flatMap(status=>[null,'original-destination'].map(destination=>({variant,status,destination})))))('preserves original $variant / $status / $destination including restart and expired replay',async({variant,status,destination})=>{
 const s=await setup(db=>{
  if(variant==='request')claim(db);
  if(['approve-manager','approve-self','approve-transfer','reject','revoke'].includes(variant))claim(db,'requested');
  if(variant==='approve-self')db.prepare("UPDATE attendees SET payer_kind='self'").run();
  if(variant==='approve-transfer')db.prepare("UPDATE events SET owner_id='bob' WHERE id='listen'").run();
  if(variant==='onsite')db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES('3','listen','alice','原候補','manager','waiting','before','before')").run();
  db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:destination?[{id:destination,name:'原群',broadcast:true,replies:true}]:null}));
 });
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另一稱呼',revision=revision+1 WHERE group_id=?").run(groupId);s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const v=variant==='issue'?input():variant==='request'?input('/claims/'+token+'/request',{confirm_identity:true,keep_payment:true}):['approve-manager','approve-self','approve-transfer','reject','revoke'].includes(variant)?input('/claims/'+itemId,{decision:variant.startsWith('approve')?'approve':variant,confirm_person:true,reason:'原核對'}):variant==='onsite'?onsite():input('/attendance/'+personId,{attendance:variant,attendance_note:'\u001c\ufeff\u0085',reason:'原核對',...(variant==='late'||variant==='left'?{arrived_at:'2026-11-16T20:00:00Z',left_at:variant==='left'?'2026-11-16T21:00:00Z':null}:{})},'PATCH');
 await complete(s,v,variant==='request'?'bob':'alice');
});
it('does not grant activity access when recovering a private claim request',async()=>{
 const s=await setup(db=>{claim(db);db.prepare("UPDATE events SET visibility='invitation' WHERE id='listen'").run();});await complete(s,input('/claims/'+token+'/request',{confirm_identity:true,keep_payment:true}),'bob');expect(s.db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').get(groupId,'listen','bob')).toBeUndefined();
});
it('acknowledges approval after management transfer and refuses a fresh decision',async()=>{
 const s=await setup(db=>{claim(db,'requested');db.prepare("UPDATE events SET owner_id='bob' WHERE id='listen'").run();}),v=input('/claims/'+itemId,{decision:'approve',confirm_person:true,reason:'原核對'});await complete(s,v);const before=s.db.serialize();expect((await s.compare({...v,requestKey:'f'.repeat(32)})).statusCode).toBe(403);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['requester','missing','expired','inactive','duplicate','withdrawn','archived','together','issuer','revision','unknown-field','time','ended-reason','settlement','capacity','waitlist','onsite-scopes'])('preserves original $0 rejection and writes nothing',async kind=>{
 const s=await setup(db=>{
  claim(db,kind==='inactive'?'approved':'invited');
  if(kind==='requester')db.prepare("UPDATE attendee_claims SET requester_id='alice',status='requested'").run();
  if(kind==='duplicate')db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('3','listen','bob','bob','本人','self','confirmed','before','before')").run();
  if(kind==='withdrawn')db.prepare("UPDATE attendees SET status='withdrawn'").run();
  if(kind==='archived')db.prepare("UPDATE events SET archived_at='before' WHERE id='listen'").run();
  if(kind==='together'){db.prepare("UPDATE attendees SET status='waiting'").run();db.prepare("UPDATE roster_parties SET queue_mode='together'").run();}
  if(kind==='issuer'){db.prepare("UPDATE attendees SET manager_id='bob'").run();db.prepare("UPDATE events SET owner_id='bob' WHERE id='listen'").run();}
  if(kind==='ended-reason')db.prepare("UPDATE events SET lifecycle='ended' WHERE id='listen'").run();
  if(kind==='settlement')db.prepare("INSERT INTO settlements(event_id,total_cents,headcount,updated_at) VALUES('listen',100,1,'before')").run();
  if(kind==='waitlist')db.prepare("UPDATE attendees SET status='waiting'").run();
  if(kind==='onsite-scopes')db.prepare("INSERT INTO event_roles(id,event_id,user_id,permissions_json,created_at) VALUES('role','listen','bob','[\"attendance\"]','before')").run();
 });
 if(kind==='expired')s.clock('2026-12-01T00:00:00Z');
 let v=['time','ended-reason','withdrawn'].includes(kind)?input('/attendance/'+personId,{attendance:'present',...(kind==='time'?{arrived_at:'2099-01-01T00:00:00Z'}:{})},'PATCH'):['settlement','capacity','waitlist','onsite-scopes'].includes(kind)?onsite(kind==='capacity'?{allow_over_capacity:false}:kind==='waitlist'?{override_waitlist:false}:{}):input('/claims/'+(kind==='missing'?'b'.repeat(32):token)+'/request',{confirm_identity:true,keep_payment:true,...(kind==='revision'?{base_revision:99}:{}),...(kind==='unknown-field'?{unknown:'private'}:{})});
 const before=s.db.serialize(),r=await s.compare(v,'inspect',s.browser(['time','ended-reason','withdrawn','settlement','capacity','waitlist'].includes(kind)?'alice':'bob'));expect(r.statusCode,r.body).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['event','name','person','origin','claim','policy','key','body'])('fences changed original $0 review without partial business',async change=>{
 const s=await setup(db=>claim(db,'requested')),v=input('/claims/'+itemId,{decision:'approve',confirm_person:true,reason:'原核對'}),b=await s.prepared(v);
 if(change==='event')s.both("UPDATE events SET revision=2 WHERE id='listen'","UPDATE events SET revision=2 WHERE group_id=? AND id='listen'");
 if(change==='name')for(const db of [s.old,s.db])db.prepare("UPDATE users SET nickname='原新稱呼' WHERE id='bob'").run();
 if(change==='person')s.both("UPDATE attendees SET payer_kind='self'","UPDATE attendees SET payer_kind='self' WHERE group_id=?");
 if(change==='origin'){s.old.prepare("INSERT INTO attendee_payment_origins VALUES(?,'person:original','原付款人',1,NULL)").run(personId);s.db.prepare("INSERT INTO attendee_payment_origins VALUES(?,?,'person:original','原付款人',1,NULL)").run(groupId,personId);}
 if(change==='claim')s.both("UPDATE attendee_claims SET expires_at='2026-11-23T00:00:00Z'","UPDATE attendee_claims SET expires_at='2026-11-23T00:00:00Z' WHERE group_id=?");
 if(change==='policy')s.both("UPDATE bot_settings SET config_json='{\"enabled\":false}'","UPDATE bot_settings SET config_json='{\"enabled\":false}' WHERE group_id=?");
 const body=change==='key'?{...b,requestKey:'f'.repeat(32)}:change==='body'?{...b,data:{...b.data,reason:'changed'}}:b,before=s.db.serialize();expect((await s.compare(body,'retry')).statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['issue','request','approve','attendance','onsite'])('preserves required $0 business after optional bot failure',async kind=>{
 const s=await setup(db=>{if(kind==='request')claim(db);if(kind==='approve')claim(db,'requested');});for(const db of [s.old,s.db])db.exec("CREATE TRIGGER failed_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'controlled bot failure'); END");
 const v=kind==='issue'?input():kind==='request'?input('/claims/'+token+'/request',{confirm_identity:true,keep_payment:true}):kind==='approve'?input('/claims/'+itemId,{decision:'approve',confirm_person:true,reason:'核對'}):kind==='attendance'?input('/attendance/'+personId,{attendance:'present'},'PATCH'):onsite();await complete(s,v,kind==='request'?'bob':'alice');expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});
});
it.each(['attendee_payment_origins','event_audit','notifications','request_results','group_request_results','group_request_result_scopes'].flatMap(table=>['ABORT',...(['request_results','group_request_results','group_request_result_scopes'].includes(table)?['IGNORE']:[])].map(failure=>({table,failure}))))('rolls back approval and receipt for $failure in $table',async({table,failure})=>{
 const s=await setup(db=>claim(db,'requested')),v=input('/claims/'+itemId,{decision:'approve',confirm_person:true,reason:'原核對'}),b=await s.prepared(v);s.db.exec('CREATE TRIGGER failed_write BEFORE INSERT ON '+table+' BEGIN SELECT RAISE('+failure+(failure==='ABORT'?",'controlled required failure'":'')+'); END');const before=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/participants/retry',headers:s.browser(),payload:b});
 expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);
});
it.each(['exact','malformed','wrong-id'])('keeps frozen $0 issue receipts read-only',async kind=>{
 const v=input(),s=await setup(db=>receipt(db,v,'alice',kind==='malformed'?'invalid':kind==='wrong-id'?' {"id":"other","starts_at":"before"}':'{"id":"listen","starts_at":"before","extra":true}')),before=s.db.serialize();for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?{...v,confirm:true,recovery_token:'0'.repeat(64)}:v,mode)).statusCode).toBe(kind==='exact'?200:409);expect(s.db.serialize()).toEqual(before);expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=?').get(groupId)).toBeUndefined();s.tables();
});
it.each(['bytes','scope','pair'])('rejects $0 receipt corruption without adoption',async kind=>{
 const v=input(),s=await setup(db=>receipt(db,v));if(kind==='bytes')s.db.prepare("UPDATE request_results SET created_at='changed'").run();else if(kind==='scope')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='account'").run();else s.db.prepare("INSERT INTO group_request_results SELECT ?,user_id,request_key,signature,'{}',response_status,created_at FROM request_results").run(groupId);const before=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/participants/inspect',headers:s.browser(),payload:v});expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
it('keeps original music gate, parsing order, and 30-per-minute limits',async()=>{
 const s=await setup();expect((await s.compare({bad:true},'inspect',{})).statusCode).toBe(400);expect((await s.compare(input(),'inspect',s.browser('bob'))).statusCode).toBe(403);const v=input(),b=await s.prepared(v);for(let n=0;n<31;n++)expect((await s.compare(b,'retry')).statusCode).toBe(n<30?200:429);s.tables();
 const gate=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before')").run());expect((await gate.compare({bad:true},'inspect',gate.browser())).statusCode).toBe(403);expect((await gate.compare({bad:true},'inspect',{})).statusCode).toBe(401);gate.tables();
});
it.each(['before-review','after-review'])('preserves business while fencing a foreign bot destination $0',async when=>{
 const s=await setup(db=>{claim(db);db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'original-destination',name:'原群',broadcast:true,replies:true}]}));}),v=input('/claims/'+token+'/request',{confirm_identity:true,keep_payment:true}),b=when==='after-review'?await s.prepared(v,'bob'):undefined;
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app','original-destination',NULL,'active',1,?)").run(other,stamp);const foreign=s.db.prepare('SELECT * FROM group_bot_bindings WHERE group_id=?').all(other),body=b??await s.prepared(v,'bob'),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/participants/retry',headers:s.browser('bob'),payload:body});expect(r.statusCode,r.body).toBe(200);expect(s.db.prepare('SELECT * FROM group_bot_bindings WHERE group_id=?').all(other)).toEqual(foreign);expect(s.db.prepare('SELECT status,requester_id FROM attendee_claims WHERE group_id=?').get(groupId)).toEqual({status:'requested',requester_id:'bob'});
});
it('ignores public group selectors and rejects another group administrator on the original route',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id,before=s.db.serialize();expect((await s.compare(input(),'inspect',{...s.browser('bob'),'x-group-id':other,'x-original-group':other})).statusCode).toBe(403);expect(s.db.serialize()).toEqual(before);const foreign=s.db.prepare('SELECT * FROM group_memberships WHERE group_id=?').all(other);await complete(s,input());expect(s.db.prepare('SELECT * FROM group_memberships WHERE group_id=?').all(other)).toEqual(foreign);
});
it('refuses cross-group root identity reuse and isolates legal foreign participant operations',async()=>{
 const s=await setup(db=>claim(db,'requested')),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 const beforeReuse=s.db.serialize(),cols=(s.old.prepare('PRAGMA table_info(events)').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(',');
 expect(()=>s.db.prepare('INSERT INTO events(group_id,'+cols+') SELECT ?,'+cols+' FROM events WHERE group_id=?').run(other,groupId)).toThrow('Group ownership is immutable');expect(s.db.serialize()).toEqual(beforeReuse);
 const ids={event:'foreign-listen',party:'foreign-party',person:'4'.repeat(16),claim:'5'.repeat(16),token:'b'.repeat(32)};
 const insert=(table:string,row:Record<string,unknown>)=>{delete row.seq;const names=Object.keys(row);s.db.prepare('INSERT INTO "'+table+'"('+names.map(n=>'"'+n+'"').join(',')+') VALUES('+names.map(()=>'?').join(',')+')').run(...Object.values(row) as (string|number|null)[]);};
 insert('events',{...s.old.prepare("SELECT * FROM events WHERE id='listen'").get() as object,group_id:other,id:ids.event,owner_id:'bob',title:'他群活動'});
 insert('roster_parties',{...s.old.prepare("SELECT * FROM roster_parties WHERE id='party'").get() as object,group_id:other,id:ids.party,event_id:ids.event,manager_id:'bob'});
 insert('attendees',{...s.old.prepare('SELECT * FROM attendees WHERE id=?').get(personId) as object,group_id:other,id:ids.person,event_id:ids.event,party_id:ids.party,manager_id:'bob',name:'他群資料',payer_kind:'self'});
 insert('attendee_claims',{...s.old.prepare('SELECT * FROM attendee_claims WHERE id=?').get(itemId) as object,group_id:other,id:ids.claim,event_id:ids.event,attendee_id:ids.person,token:ids.token,issuer_id:'bob',requester_id:'alice'});
 const snapshot=()=>Object.fromEntries(groupOwnedTables.map(table=>[table,s.db.prepare('SELECT * FROM "'+table+'" WHERE group_id=? ORDER BY rowid').safeIntegers(true).all(other)])),before=snapshot();
 const foreign=input('/claims',{attendee_id:ids.person,reason:'核對'});foreign.path='/api/events/'+ids.event+'/claims';expect((await s.compare(foreign,'inspect',s.browser('bob'))).statusCode).toBe(404);expect(snapshot()).toEqual(before);
 await complete(s,input('/claims/'+itemId,{decision:'approve',confirm_person:true,reason:'原核對'}));expect(snapshot()).toEqual(before);
});
it.each(['issue','request','approve'])('keeps frozen $0 receipt read-only after expiry and management transfer',async kind=>{
 const v=kind==='issue'?input():kind==='request'?input('/claims/'+token+'/request',{confirm_identity:true,keep_payment:true}):input('/claims/'+itemId,{decision:'approve',confirm_person:true,reason:'原核對'}),actor=kind==='request'?'bob':'alice';
 const s=await setup(db=>{if(kind==='request')claim(db,'requested');if(kind==='approve'){claim(db,'approved');db.prepare("UPDATE events SET owner_id='bob' WHERE id='listen'").run();db.prepare("UPDATE attendees SET user_id='bob',manager_id='bob'").run();}receipt(db,v,actor);});
 s.clock('2026-12-20T00:00:00Z');const before=s.db.serialize();for(const mode of ['inspect','retry']){const r=await s.compare(mode==='retry'?{...v,confirm:true,recovery_token:'0'.repeat(64)}:v,mode,s.browser(actor));expect(r.statusCode,r.body).toBe(200);if(kind==='request')expect(r.json().requestStatus).toBe('expired');}
 expect(s.db.serialize()).toEqual(before);expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=?').get(groupId)).toBeUndefined();s.tables();
});
it.each(membership)('preserves original global administrator authority for %s membership',async status=>{
 const s=await setup(db=>db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'before')").run());s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);await complete(s,input(),'bob');expect(s.old.prepare('SELECT actor_name FROM event_audit').get()).toEqual({actor_name:'小白'});
});
it('rolls back onsite roster and receipt when required consent storage fails',async()=>{
 const s=await setup(),v=onsite(),b=await s.prepared(v);for(const db of [s.old,s.db])db.exec("CREATE TRIGGER failed_consent BEFORE INSERT ON attendee_consents BEGIN SELECT RAISE(ABORT,'controlled consent failure'); END");const before=s.db.serialize(),old=s.old.serialize();expect((await s.compare(b,'retry')).statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);expect(s.old.serialize()).toEqual(old);s.tables();
});
