import crypto,{createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {afterEach,expect,it} from 'vitest';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {LegacyActivityPatchInspection} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {originalRequestSignature} from './legacy-local';
import {arrangementSnapshot,eventRow} from './activity-arrangements';
import {activityBotPolicy} from './activity-bot';
import {activityReminderPlan} from './activity-bot-message';

const origin='https://original-patch.invalid',stamp='2026-11-17T00:00:00Z',groupId='g_'+'a'.repeat(32);
type Database=ReturnType<typeof openDatabase>;
let clockTime=Date.parse(stamp);
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const input=(data:Record<string,unknown>={action:'pause'},id='listen',label='original')=>({method:'PATCH' as const,path:'/api/events/'+id,data:{base_revision:1,...data},requestKey:hash(label+JSON.stringify(data)+id).slice(0,32)});
const edit=(patch:Record<string,unknown>={})=>input({title:' 原修改 ',category:'约K',location:' 原場地 ',capacity:8,starts_at:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',reason:'原安排修改',...patch});
const receipt=(db:Database,value:ReturnType<typeof input>=input(),actor='alice',json='{"id":"listen","starts_at":"2099-12-12T06:00:00+00:00"}')=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(actor,value.requestKey,originalRequestSignature(value.method,value.path,value.data),json,200,'before');
function addPeople(db:Database){
 db.prepare("INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party','listen','alice','individual','before')").run();
 for(const actor of ['alice','bob'])db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,'listen',?,?,'party',?,'','self','confirmed','before','before',1,'accepted')").run(actor+'-listen',actor,actor,'原報名別稱');
 db.prepare('INSERT INTO event_conditions VALUES(?,1,?,?,?,?)').run('listen',JSON.stringify(arrangementSnapshot(eventRow(db,'listen')!)),'初始安排','小青','before');
}
function addRetryNotice(db:Database,kind='event_started',payload:Record<string,unknown>={text:'原通知',original:true},dueAt:string|null=null){
 db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at) VALUES('listen',?,'old','group','original-destination',?,?,'failed','before')").run(kind,JSON.stringify(payload),dueAt);
}
async function entropy<T>(label:string,work:()=>Promise<T>){
 const bytes=crypto.randomBytes,uuid=crypto.randomUUID,dateNow=Date.now;let n=0;
 Date.now=()=>clockTime;
 crypto.randomBytes=((size:number)=>{const result:Buffer[]=[];for(let left=size;left>0;){const block=createHash('sha256').update(label+':'+n++).digest();result.push(block.subarray(0,left));left-=Math.min(left,block.length);}return Buffer.concat(result);}) as typeof crypto.randomBytes;
 crypto.randomUUID=()=>{const h=hash(label+':'+n++);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=bytes;crypto.randomUUID=uuid;Date.now=dateNow;syncBuiltinESMExports();}
}
async function setup(before?:(db:Database)=>void){
 const old=openDatabase(':memory:');fixture(old);old.prepare('UPDATE events SET revision=1,bot_enabled=1').run();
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
  const opts:InjectOptions={method:'POST',url:'/api/v2/me/legacy-requests/activity/'+mode,headers:h,payload:body as Record<string,unknown>};
  clockTime=new Date(time).getTime();
  const label=JSON.stringify(body),a=await entropy(label,()=>reference.inject(opts)),b=await entropy(label,()=>app.inject(opts));
  expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers,JSON.stringify({reference:a.headers,candidate:b.headers})).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const tables=()=>{const names=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[];
  for(const {name} of names){const cols=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT rowid AS __original_rowid,'+cols+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as never);
   expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}
 };
 const prepared=async(value:ReturnType<typeof input>,actor='alice')=>{const oldBefore=old.serialize(),before=db.serialize(),r=await compare(value,'inspect',browser(actor));expect(r.statusCode,r.body).toBe(200);
  const result=LegacyActivityPatchInspection.parse(r.json());expect(result.state).toBe('retryable');expect(old.serialize()).toEqual(oldBefore);expect(db.serialize()).toEqual(before);if(result.state!=='retryable')throw Error('Expected a retryable original operation');return {...value,confirm:true,recovery_token:result.recovery_token};};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;httpClock();await reference.ready();await app.ready();};
 const both=(oldSQL:string,newSQL:string,...args:(string|number)[])=>{old.prepare(oldSQL).run(...args);db.prepare(newSQL).run(groupId,...args);};
 return {old,db,browser,compare,prepared,tables,restart,both,clock:(value:string)=>{time=value;},request:(opts:InjectOptions)=>app.inject(opts)};
}

it.each(['pause','resume','formation','start','finish','cancel','archive','unarchive','remove'])('preserves enabled original %s recovery, opaque receipts and restart replay',async action=>{
 const s=await setup(db=>{if(['archive','unarchive'].includes(action))db.prepare("UPDATE events SET lifecycle='ended',status='finished' WHERE id='listen'").run();if(action==='unarchive')db.prepare("UPDATE events SET archived_at='before' WHERE id='listen'").run();});
 const value=input({action,reason:'原原因'}),body=await s.prepared(value),r=await s.compare(body,'retry');expect(r.statusCode,r.body).toBe(200);s.tables();
 const raw=s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE request_key=?').get(value.requestKey);
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND request_key=?').get(groupId,value.requestKey)).toEqual(raw);
 expect(s.db.prepare('SELECT 1 FROM group_activity_operations WHERE group_id=? AND request_key=?').get(groupId,value.requestKey)).toBeUndefined();
 const bytes=s.db.serialize();await s.compare(body,'retry');expect(s.db.serialize()).toEqual(bytes);await s.restart();s.clock('2026-12-01T00:00:00Z');await s.compare(body,'retry');expect(s.db.serialize()).toEqual(bytes);s.tables();
});
it.each(['finished','cancelled','open','closed','deleted'])('retains original %s status alias',async status=>{const s=await setup(),v=input({status,reason:'原原因'});expect((await s.compare(await s.prepared(v),'retry')).statusCode).toBe(200);s.tables();});
it.each(['active','suspended','left'])('preserves decoded edit, consent and global account names for %s membership',async status=>{
 const s=await setup(addPeople);s.db.prepare("UPDATE group_member_profiles SET nickname='群內另一稱呼',revision=revision+1 WHERE group_id=?").run(groupId);s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const members=s.db.prepare('SELECT * FROM group_memberships ORDER BY user_id').all(),v=edit({description:'原說明'}),r=await s.compare(await s.prepared(v),'retry');expect(r.statusCode,r.body).toBe(200);s.tables();
 expect(s.db.prepare("SELECT confirmation_state,accepted_conditions_version FROM attendees WHERE group_id=? AND user_id='alice'").get(groupId)).toEqual({confirmation_state:'accepted',accepted_conditions_version:2});
 expect(s.db.prepare("SELECT actor_name FROM event_audit WHERE group_id=? ORDER BY version DESC LIMIT 1").get(groupId)).toEqual({actor_name:'小青'});
 expect(s.db.prepare('SELECT * FROM group_memberships ORDER BY user_id').all()).toEqual(members);
});
it('retains Python whitespace, omitted defaults, raw timezone and title precedence over action',async()=>{
 const s=await setup(db=>db.prepare("UPDATE events SET timezone=NULL,fee_policy='原費用',draft_join_owner=0,minimum_participants=2,description='原說明',duration_hours=5 WHERE id='listen'").run());
 const v=edit({title:'\u0085\u001c\ufeff\u001f',location:'\ufeff',action:'start'});expect((await s.compare(await s.prepared(v),'retry')).statusCode).toBe(200);s.tables();expect(eventRow(s.old,'listen')).toMatchObject({title:'\ufeff',location:'\ufeff',description:'',duration_hours:3,timezone:null,fee_policy:'原費用',draft_join_owner:0,lifecycle:'scheduled'});
 expect(s.old.prepare("SELECT action FROM event_audit ORDER BY version DESC LIMIT 1").get()).toEqual({action:'event_start'});
});
it.each(['active','suspended','left'])('retains original global administrator assisted edit and private access for %s membership',async status=>{
 const s=await setup(db=>{addPeople(db);db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'before')").run();db.prepare("UPDATE events SET visibility='invitation',bot_enabled=0 WHERE id='listen'").run();});
 s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const v=edit({fee_policy:'原新費用',bot_enabled:false});expect((await s.compare(await s.prepared(v,'bob'),'retry',s.browser('bob'))).statusCode).toBe(200);s.tables();
 expect(s.old.prepare("SELECT action,actor_name FROM event_audit ORDER BY version DESC LIMIT 1").get()).toEqual({action:'event_admin_updated',actor_name:'小白'});
 expect(s.old.prepare("SELECT user_id FROM notifications WHERE kind='admin_event_updated'").all()).toEqual([{user_id:'alice'}]);
});
it.each(['active','suspended','left'])('preserves original delegated schedule authority and revocation before receipt for %s membership',async status=>{
 const s=await setup(db=>db.prepare("INSERT INTO event_roles VALUES('helper','listen','bob','[\"schedule\"]','before')").run());s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const v=input({action:'start'}),b=await s.prepared(v,'bob');expect((await s.compare(b,'retry',s.browser('bob'))).statusCode).toBe(200);s.tables();
 s.both("DELETE FROM event_roles WHERE user_id='bob'","DELETE FROM event_roles WHERE group_id=? AND user_id='bob'");const bytes=s.db.serialize();expect((await s.compare(v,'inspect',s.browser('bob'))).statusCode).toBe(403);expect(s.db.serialize()).toEqual(bytes);
});
it.each(['active','suspended','left'])('preserves original draft publication and waiting promotion for %s membership',async status=>{
 const s=await setup(db=>{db.prepare("UPDATE events SET lifecycle='draft',registration_open=0,status='closed' WHERE id='listen'").run();db.prepare("INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('waiting','listen','bob','individual','before')").run();
  db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES('waiting-bob','listen','bob','bob','waiting','原別稱','','self','waiting','before','before',1,'accepted')").run();});
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另一稱呼',revision=revision+1 WHERE group_id=?").run(groupId);s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const v=input({action:'publish'});expect((await s.compare(await s.prepared(v),'retry')).statusCode).toBe(200);s.tables();
 expect(s.old.prepare("SELECT message FROM notifications WHERE kind='promoted'").get()).toEqual({message:'小白 已递补为正式报名'});expect(s.old.prepare("SELECT count(*) n FROM bot_outbox WHERE kind='promoted' AND channel='private'").get()).toEqual({n:1});
});
it.each([true,false])('preserves original bot_sync %s and replay without changing the old result format',async enabled=>{const s=await setup(addPeople),v=input({action:'bot_sync',bot_enabled:enabled,reason:'原同步'}),b=await s.prepared(v);expect((await s.compare(b,'retry')).statusCode).toBe(200);s.tables();const bytes=s.db.serialize();await s.compare(b,'retry');expect(s.db.serialize()).toEqual(bytes);});
it.each(['event_started','settlement_updated','deadline_reminder'])('preserves exact original %s retry payload, target and required audit',async kind=>{
 const s=await setup(db=>{if(kind==='settlement_updated')db.prepare("INSERT INTO event_roles VALUES('helper','listen','bob','[\"settlement\"]','before')").run();const payload=kind==='deadline_reminder'?{text:'原提醒',_schedule_key:'obsolete'}:{text:'原通知',original:true};
  db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at) VALUES('listen',?,'old','group','original-destination',?,NULL,'failed','before')").run(kind,JSON.stringify(payload));});
 const v=input({action:'bot_retry',outbox_id:1}),actor=kind==='settlement_updated'?'bob':'alice';
 if(kind==='deadline_reminder'){expect((await s.compare(v,'inspect',s.browser(actor))).statusCode).toBe(409);s.tables();return;}
 const b=await s.prepared(v,actor);expect((await s.compare(b,'retry',s.browser(actor))).statusCode).toBe(200);s.tables();
 const rows=s.old.prepare('SELECT target,payload_json,due_at FROM bot_outbox ORDER BY id').all();expect(rows).toHaveLength(2);expect(rows[1]).toEqual(rows[0]);
});
it.each(['deadline_reminder','estimated_over_reminder'] as const)('retains valid original %s raw content and due time',async kind=>{
 const s=await setup(db=>{const plan=activityReminderPlan(eventRow(db,'listen')!,kind,activityBotPolicy(db,{enabled:true}).config);expect(plan).not.toBeNull();addRetryNotice(db,kind,{text:'原提醒',_schedule_key:plan!.key,original:true},plan!.due);});
 const v=input({action:'bot_retry',outbox_id:1}),b=await s.prepared(v);expect((await s.compare(b,'retry')).statusCode).toBe(200);s.tables();
 const rows=s.old.prepare('SELECT target,payload_json,due_at FROM bot_outbox ORDER BY id').all();expect(rows).toHaveLength(2);expect(rows[1]).toEqual(rows[0]);
});
it.each(['pending','sending'])('blocks original duplicate %s retry work without a write',async status=>{
 const s=await setup(db=>{addRetryNotice(db);db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) SELECT event_id,kind,'duplicate',channel,target,payload_json,?,'before' FROM bot_outbox WHERE id=1").run(status);});
 const bytes=s.db.serialize();expect((await s.compare(input({action:'bot_retry',outbox_id:1}))).statusCode).toBe(409);expect(s.db.serialize()).toEqual(bytes);s.tables();
});
it('rejects obsolete original settlement version and preserves its receipt-free state',async()=>{
 const s=await setup(db=>addRetryNotice(db,'settlement_updated',{text:'原收款碼',_settlement_version:1})),bytes=s.db.serialize();expect((await s.compare(input({action:'bot_retry',outbox_id:1}))).statusCode).toBe(409);expect(s.db.serialize()).toEqual(bytes);s.tables();
});
it.each(['payload_json','due_at'])('preserves immutable original retry %s after review',async field=>{
 const s=await setup(db=>addRetryNotice(db)),v=input({action:'bot_retry',outbox_id:1}),b=await s.prepared(v);
 const value=field==='payload_json'?'{"text":"changed"}':'2099-12-12T00:00:00Z',bytes=s.db.serialize(),old=s.old.serialize();
 expect(()=>s.old.prepare('UPDATE bot_outbox SET '+field+'=? WHERE id=1').run(value)).toThrow('Outbox payload is immutable');expect(()=>s.db.prepare('UPDATE bot_outbox SET '+field+'=? WHERE group_id=? AND id=1').run(value,groupId)).toThrow('Outbox payload is immutable');
 expect(s.db.serialize()).toEqual(bytes);expect(s.old.serialize()).toEqual(old);expect((await s.compare(b,'retry')).statusCode).toBe(200);s.tables();
});
it('protects a scoped retry destination from reassignment after review',async()=>{
 const s=await setup(db=>addRetryNotice(db)),v=input({action:'bot_retry',outbox_id:1}),b=await s.prepared(v),bytes=s.db.serialize();
 expect(()=>s.db.prepare("UPDATE bot_outbox SET target='changed-destination' WHERE group_id=? AND id=1").run(groupId)).toThrow('Delivery destination is immutable');expect(s.db.serialize()).toEqual(bytes);expect((await s.compare(b,'retry')).statusCode).toBe(200);s.tables();
});
it.each(['pending','sending','sent','skipped'])('fences changed original retry status %s after review',async status=>{
 const s=await setup(db=>addRetryNotice(db)),v=input({action:'bot_retry',outbox_id:1}),b=await s.prepared(v);
 s.old.prepare('UPDATE bot_outbox SET status=? WHERE id=1').run(status);s.db.prepare('UPDATE bot_outbox SET status=? WHERE group_id=? AND id=1').run(status,groupId);
 const bytes=s.db.serialize();expect((await s.compare(b,'retry')).statusCode).toBe(409);expect(s.db.serialize()).toEqual(bytes);s.tables();
});
it.each(['ABORT','IGNORE'])('keeps required retry insertion atomic on %s',async failure=>{
 const s=await setup(db=>addRetryNotice(db)),v=input({action:'bot_retry',outbox_id:1}),b=await s.prepared(v);
 for(const db of [s.old,s.db])db.exec("CREATE TRIGGER failed_retry BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled retry failure'":'')+"); END");
 const bytes=s.db.serialize(),old=s.old.serialize();expect((await s.compare(b,'retry')).statusCode).toBe(500);expect(s.db.serialize()).toEqual(bytes);expect(s.old.serialize()).toEqual(old);s.tables();
});
it.each(['before-review','after-review'])('blocks a retry destination reserved by another group %s',async when=>{
 const s=await setup(db=>addRetryNotice(db)),v=input({action:'bot_retry',outbox_id:1}),b=when==='after-review'?await s.prepared(v):v;
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app','original-destination',NULL,'active',1,?)").run(other,stamp);
 const bytes=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/activity/'+(when==='after-review'?'retry':'inspect'),headers:s.browser(),payload:b});expect(r.statusCode,r.body).toBe(409);expect(s.db.serialize()).toEqual(bytes);s.tables();
 s.db.prepare('DELETE FROM group_bot_bindings WHERE group_id=?').run(other);
 await s.restart();
 expect((await s.compare(await s.prepared(v),'retry')).statusCode).toBe(200);s.tables();
});
it.each(['start','publish','edit','bot_sync'])('keeps required %s business and receipts after optional bot failure',async action=>{
 const s=await setup(db=>{if(action==='publish')db.prepare("UPDATE events SET lifecycle='draft',status='closed',registration_open=0 WHERE id='listen'").run();});
 for(const db of [s.old,s.db])db.exec("CREATE TRIGGER failed_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'controlled bot failure'); END");
 const v=action==='edit'?edit():input({action,bot_enabled:true});expect((await s.compare(await s.prepared(v),'retry')).statusCode).toBe(200);s.tables();
});
it.each(['exact','deleted','malformed','wrong-id'])('preserves read-only frozen %s receipts with authority checked first',async kind=>{
 const v=input({action:kind==='deleted'?'remove':'pause'}),s=await setup(db=>{receipt(db,v,'alice',kind==='deleted'?'{"id":"listen","status":"deleted"}':kind==='malformed'?'invalid':kind==='wrong-id'?'{"id":"other","starts_at":"before"}':'{"id":"listen","starts_at":"before","extra":true}');if(kind==='deleted')db.prepare("UPDATE events SET status='deleted' WHERE id='listen'").run();else db.prepare("UPDATE events SET revision=9,archived_at='before',lifecycle='ended' WHERE id='listen'").run();});
 const bytes=s.db.serialize(),b={...v,confirm:true,recovery_token:'0'.repeat(64)};for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?b:v,mode)).statusCode).toBe(['malformed','wrong-id'].includes(kind)?409:200);
 expect(s.db.serialize()).toEqual(bytes);expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=?').get(groupId)).toBeUndefined();await s.restart();await s.compare(v);s.tables();
});
it.each(['event','name','people','policy','request-key','body'])('fences changed original %s review without a partial write',async change=>{
 const s=await setup(addPeople),v=input(),b=await s.prepared(v);
 if(change==='event')s.both("UPDATE events SET revision=2 WHERE id='listen'","UPDATE events SET revision=2 WHERE group_id=? AND id='listen'");
 if(change==='name'){s.old.prepare("UPDATE users SET nickname='原新稱呼' WHERE id='alice'").run();s.db.prepare("UPDATE users SET nickname='原新稱呼' WHERE id='alice'").run();}
 if(change==='people')s.both("UPDATE attendees SET note='new' WHERE event_id='listen'","UPDATE attendees SET note='new' WHERE group_id=? AND event_id='listen'");
 if(change==='policy')s.both("UPDATE bot_settings SET config_json='{\"enabled\":false}'","UPDATE bot_settings SET config_json='{\"enabled\":false}' WHERE group_id=?");
 const changed=change==='request-key'?{...b,requestKey:'a'.repeat(32)}:change==='body'?{...b,data:{...v.data,reason:'changed'}}:b,bytes=s.db.serialize();expect((await s.compare(changed,'retry')).statusCode).toBe(409);expect(s.db.serialize()).toEqual(bytes);s.tables();
});
it('keeps member/path/action/receipt/decode/nickname/revision ordering and the music gate before parsing',async()=>{
 const s=await setup(db=>{receipt(db);db.prepare("UPDATE users SET nickname='' WHERE id='alice'").run();});
 expect((await s.compare({...input(),data:{action:'pause',base_revision:99}})).statusCode).toBe(409);
 expect((await s.compare(input(),'inspect',s.browser('bob'))).statusCode).toBe(403);
 expect((await s.compare({...input(),path:'/api/events/missing'})).statusCode).toBe(404);
 expect((await s.compare({...input(),method:'PUT'})).statusCode).toBe(400);expect((await s.compare({bad:true},'inspect',{})).statusCode).toBe(400);s.tables();
 const gate=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before')").run());
 expect((await gate.compare({bad:true},'inspect',gate.browser())).statusCode).toBe(403);expect((await gate.compare({bad:true},'inspect',{})).statusCode).toBe(401);gate.tables();
});
it.each(['missing-revision','stale-revision','invalid-zone','capacity','no-reason','foreign-settings','unsupported'])('preserves original %s validation',async kind=>{
 const s=await setup(addPeople),v=kind==='missing-revision'?input({action:'pause',base_revision:undefined}):kind==='stale-revision'?input({action:'pause',base_revision:99}):kind==='invalid-zone'?edit({timezone:' Asia/Taipei '}):kind==='capacity'?edit({capacity:1}):kind==='no-reason'?edit({reason:''}):kind==='foreign-settings'?edit({visibility:'invitation',bot_enabled:true}):input({action:'unsupported'});
 if(kind==='missing-revision')expect((await s.compare(await s.prepared(v),'retry')).statusCode).toBe(200);else expect((await s.compare(v)).statusCode).toBeGreaterThanOrEqual(400);s.tables();
});
it.each(['pending','sending','sent','failed','skipped'])('preserves original removal of %s delivery state and immutable bytes',async status=>{
 const s=await setup(db=>db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,status,attempts,last_error,claimed_at,created_at,sent_at,retry_at,simulated_at,delivered_payload_json,claim_token) VALUES('listen','controlled','controlled','private','original','{\"frozen\":true}',?,2,'before','before','before','before','before','before','{\"sent\":true}','controlled')").run(status));
 const v=input({action:'remove'});expect((await s.compare(await s.prepared(v),'retry')).statusCode).toBe(200);s.tables();
});
it('retains the original 30-per-minute limit for both read review and committed retries',async()=>{
 const s=await setup(),v=input(),b=await s.prepared(v);expect((await s.compare(b,'retry')).statusCode).toBe(200);
 for(let n=1;n<31;n++)expect((await s.compare(b,'retry')).statusCode).toBe(n<30?200:429);s.tables();
});
it.each(['request_results','group_request_results','group_request_result_scopes'].flatMap(table=>['ABORT','IGNORE'].map(failure=>({table,failure}))))('rolls back business and receipts on $failure in $table',async({table,failure})=>{
 const s=await setup(),v=input({action:'start'}),b=await s.prepared(v);s.db.exec('CREATE TRIGGER failed_receipt BEFORE INSERT ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled receipt failure'":'')+"); END");
 const bytes=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/activity/retry',headers:s.browser(),payload:b});expect(r.statusCode,r.body).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(bytes);
});
it.each(['bytes','scope','pair'])('rejects original receipt $kind corruption without replay or adoption',async kind=>{
 const v=input(),s=await setup(db=>receipt(db,v));
 if(kind==='bytes')s.db.prepare("UPDATE request_results SET created_at='changed'").run();
 else if(kind==='scope')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='account' WHERE user_id='alice'").run();
 else s.db.prepare("INSERT INTO group_request_results SELECT ?,user_id,request_key,signature,'{}',response_status,created_at FROM request_results").run(groupId);
 const bytes=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/activity/inspect',headers:s.browser(),payload:v});expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(bytes);
});
it('rejects colliding activity ids and ignores public group headers while preserving another group',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 const row:Record<string,unknown>={...(s.db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(groupId,'listen') as Record<string,unknown>),group_id:other};delete row.seq;
 const insert=()=>s.db.prepare('INSERT INTO events('+Object.keys(row).map(k=>'"'+k+'"').join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));
 const bytes=s.db.serialize();expect(insert).toThrow('Group ownership is immutable');expect(s.db.serialize()).toEqual(bytes);
 Object.assign(row,{id:'foreign-listen',title:'他群活動',owner_id:'bob',invite_token:null});insert();
 const before=s.db.prepare('SELECT * FROM events WHERE group_id=? ORDER BY id').all(other),v=input({action:'start'}),b=await s.prepared(v);
 expect((await s.compare(b,'retry',{...s.browser(),'x-group-id':other,'x-original-group':other})).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT * FROM events WHERE group_id=? ORDER BY id').all(other)).toEqual(before);
 expect((await s.compare(input({action:'cancel',reason:'原原因'}),'inspect',{...s.browser('bob'),'x-group-id':other})).statusCode).toBe(403);
});
