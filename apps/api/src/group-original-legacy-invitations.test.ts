import crypto,{createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {afterEach,expect,it} from 'vitest';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {LegacyInvitationInspection} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {originalRequestSignature} from './legacy-local';

const origin='https://original-invitations.invalid',stamp='2026-11-17T00:00:00Z',groupId='g_'+'a'.repeat(32);
type Database=ReturnType<typeof openDatabase>;
let clockTime=Date.parse(stamp);
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const token='a'.repeat(32),personId='1'.repeat(16),itemId='2'.repeat(16);
const input=(suffix='/roster/invitations',data:Record<string,unknown>={people:[{name:' 原受邀者 ',note:'原備註'}],reason:' 原補邀請 '},method:'POST'|'DELETE'='POST')=>({method,path:'/api/events/listen'+suffix,data:{base_revision:1,...data},requestKey:hash(method+suffix+JSON.stringify(data)).slice(0,32)});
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
  const opts:InjectOptions={method:'POST',url:'/api/v2/me/legacy-requests/invitations/'+mode,headers:h,payload:body as Record<string,unknown>};
  clockTime=new Date(time).getTime();
  const label=JSON.stringify(body),a=await entropy(label,()=>reference.inject(opts)),b=await entropy(label,()=>app.inject(opts));
  expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers,JSON.stringify({reference:a.headers,candidate:b.headers})).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const tables=()=>{const names=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[];
  for(const {name} of names){const cols=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT rowid AS __original_rowid,'+cols+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as never);
   expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}
 };
 const prepared=async(value:ReturnType<typeof input>,actor='alice')=>{const oldBefore=old.serialize(),before=db.serialize(),r=await compare(value,'inspect',browser(actor));expect(r.statusCode,r.body).toBe(200);
  const result=LegacyInvitationInspection.parse(r.json());expect(result.state).toBe('retryable');expect(old.serialize()).toEqual(oldBefore);expect(db.serialize()).toEqual(before);if(result.state!=='retryable')throw Error('Expected a retryable original operation');return {...value,confirm:true,recovery_token:result.recovery_token};};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;httpClock();await reference.ready();await app.ready();};
 const both=(oldSQL:string,newSQL:string,...args:(string|number)[])=>{old.prepare(oldSQL).run(...args);db.prepare(newSQL).run(groupId,...args);};
 return {old,db,browser,compare,prepared,tables,restart,both,clock:(value:string)=>{time=value;},request:(opts:InjectOptions)=>app.inject(opts)};
}


function roster(db:Database){db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,note,payer_kind,status,invitation_token,created_at,updated_at) VALUES(?,'listen','alice','受邀者','原備註','self','invited',?,'before','before')").run(personId,token);}
function manager(db:Database,kind='cohost',permissions=['attendance'],recipient:string|null=null){db.prepare("INSERT INTO management_invitations(id,event_id,token,kind,target_name,recipient_id,permissions_json,initiator_id,created_at,expires_at) VALUES(?,'listen',?,?,'受邀者',?,?,'alice','before','2026-11-24T00:00:00+00:00')").run(itemId,token,kind,recipient,JSON.stringify(permissions));}
function role(db:Database,user='bob',permissions=['settlement','roster']){db.prepare("INSERT INTO event_roles(id,event_id,user_id,permissions_json,created_at) VALUES(?,'listen',?,?,'before')").run(itemId,user,JSON.stringify(permissions));}
const membership=['active','suspended','left'] as const;
async function complete(s:Awaited<ReturnType<typeof setup>>,v:ReturnType<typeof input>,actor='alice'){
 const b=await s.prepared(v,actor),r=await s.compare(b,'retry',s.browser(actor));expect(r.statusCode,r.body).toBe(200);s.tables();
 const old=s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(actor,v.requestKey);
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,actor,v.requestKey)).toEqual(old);
 expect(s.db.prepare('SELECT 1 FROM group_activity_operations WHERE group_id=? AND request_key=?').get(groupId,v.requestKey)).toBeUndefined();
 const before=s.db.serialize();await s.compare(b,'retry',s.browser(actor));expect(s.db.serialize()).toEqual(before);await s.restart();s.clock('2026-12-20T00:00:00Z');await s.compare(b,'retry',s.browser(actor));expect(s.db.serialize()).toEqual(before);s.tables();return r;
}
it.each(membership.flatMap(status=>[null,'original-destination'].map(destination=>({status,destination}))))('preserves original roster issue for $status with $destination',async({status,destination})=>{
 const s=await setup(db=>db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:destination?[{id:destination,name:'原群',broadcast:true,replies:true}]:null})));
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另一稱呼',revision=revision+1 WHERE group_id=?").run(groupId);s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const members=s.db.prepare('SELECT * FROM group_memberships ORDER BY user_id').all();await complete(s,input('/roster/invitations',{people:[{name:'甲',note:'原備註',payer_kind:'manager'},{name:'乙',payer_kind:'self'}],queue_mode:'individual',intent:'registered',reason:'原補邀請'}));
 expect(s.old.prepare('SELECT name,payer_kind,status FROM attendees ORDER BY seq').all()).toEqual([{name:'甲',payer_kind:'self',status:'invited'},{name:'乙',payer_kind:'self',status:'invited'}]);expect(s.db.prepare('SELECT * FROM group_memberships ORDER BY user_id').all()).toEqual(members);
});
it.each(membership.flatMap(status=>['open','closed','waiting'].map(variant=>({status,variant}))))('preserves original roster acceptance for $status / $variant',async({status,variant})=>{
 const s=await setup(db=>{roster(db);db.prepare("UPDATE events SET capacity=1 WHERE id='listen'").run();if(variant==='closed')db.prepare("UPDATE events SET deadline='2026-11-16T00:00:00+00:00' WHERE id='listen'").run();if(variant==='waiting')db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES('3','listen','alice','已報名','self','confirmed','before','before')").run();});
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另一稱呼',revision=revision+1 WHERE group_id=?").run(groupId);s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 await complete(s,input('/invitations/'+token+'/accept',{conditions_version:1,accept_waiting:true}),'bob');expect(s.old.prepare('SELECT name,status,user_id,invitation_token FROM attendees WHERE id=?').get(personId)).toEqual({name:'小白',status:variant==='waiting'?'waiting':'confirmed',user_id:'bob',invitation_token:null});
 expect(s.old.prepare("SELECT count(*) n FROM bot_outbox WHERE kind='registration_added'").get()).toEqual({n:1});
});
it.each(membership.flatMap(status=>['cohost','transfer'].map(kind=>({status,kind}))))('preserves original manager issue for $status / $kind',async({status,kind})=>{
 const s=await setup();s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 await complete(s,input('/management/invitations',{kind,target_name:'\u0085\ufeff\u001f',permissions:['roster','attendance','roster'],reason:'原理由'}));expect(s.old.prepare('SELECT kind,target_name,permissions_json FROM management_invitations').get()).toEqual({kind,target_name:'\ufeff',permissions_json:kind==='transfer'?'[]':'["attendance","roster"]'});
});
it.each(membership.flatMap(status=>['cohost','transfer','settlement','replacement','archived'].map(variant=>({status,variant}))))('preserves original manager acceptance for $status / $variant',async({status,variant})=>{
 const s=await setup(db=>{manager(db,variant==='transfer'?'transfer':'cohost',variant==='settlement'?['settlement']:['attendance']);if(['settlement','replacement','transfer'].includes(variant)){role(db,'bob',['schedule','roster']);db.prepare("INSERT INTO event_roles(id,event_id,user_id,permissions_json,created_at) VALUES('3','listen','alice','[\"attendance\",\"settlement\"]','before')").run();}if(variant==='archived')db.prepare("UPDATE events SET archived_at='before',lifecycle='ended' WHERE id='listen'").run();});
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另一稱呼',revision=revision+1 WHERE group_id=?").run(groupId);s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 await complete(s,input('/management/invitations/'+token+'/accept',{accept_responsibility:true}),'bob');expect(s.old.prepare('SELECT status,accepted_by FROM management_invitations WHERE id=?').get(itemId)).toEqual({status:'accepted',accepted_by:'bob'});
 if(variant==='transfer'){expect(s.old.prepare("SELECT owner_id FROM events WHERE id='listen'").get()).toEqual({owner_id:'bob'});expect(s.old.prepare("SELECT count(*) n FROM bot_outbox WHERE kind='ownership_changed' AND channel='group'").get()).toEqual({n:1});}
});
it.each(membership.flatMap(status=>['invitation','role'].map(kind=>({status,kind}))))('preserves original $kind revocation for $status',async({status,kind})=>{
 const s=await setup(db=>kind==='invitation'?manager(db):role(db));s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);await complete(s,input('/management/'+(kind==='invitation'?'invitations':'roles')+'/'+itemId,{reason:'原撤銷'},'DELETE'));
});
it.each(membership)('retains original global admin permission and rejection order for %s membership',async status=>{
 const s=await setup(db=>{db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'before')").run();db.prepare("UPDATE events SET visibility='invitation' WHERE id='listen'").run();});s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);await complete(s,input(),'bob');expect(s.old.prepare('SELECT actor_name FROM event_audit').get()).toEqual({actor_name:'小白'});
});
it.each(['responsibility','recipient','expired','revision','unsupported','already','waiting','conditions','settlement','archived','missing-token','missing-event'])('preserves original %s rejection without writes',async kind=>{
 const s=await setup(db=>{if(['already','waiting','conditions','missing-token'].includes(kind))roster(db);else manager(db);if(kind==='recipient')db.prepare("UPDATE management_invitations SET recipient_id='alice'").run();if(kind==='already')db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('3','listen','bob','bob','小白','self','confirmed','before','before')").run();if(kind==='waiting'){db.prepare("UPDATE events SET capacity=1 WHERE id='listen'").run();db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES('3','listen','alice','已報名','self','confirmed','before','before')").run();}if(kind==='conditions')db.prepare("UPDATE events SET conditions_version=2 WHERE id='listen'").run();if(kind==='archived')db.prepare("UPDATE events SET archived_at='before' WHERE id='listen'").run();if(kind==='settlement')db.prepare("INSERT INTO settlements(event_id,total_cents,headcount,updated_at) VALUES('listen',100,1,'before')").run();});
 if(kind==='expired')s.clock('2026-12-01T00:00:00Z');const isRoster=['already','waiting','conditions','missing-token'].includes(kind);
 let v=input(isRoster?'/invitations/'+(kind==='missing-token'?'b'.repeat(32):token)+'/accept':['archived','settlement'].includes(kind)?'/roster/invitations':'/management/invitations/'+token+'/accept',['archived','settlement'].includes(kind)?{people:[{name:'甲'}],reason:'原理由'}:{accept_responsibility:kind!=='responsibility',accept_waiting:kind!=='waiting',conditions_version:1,base_revision:kind==='revision'?99:1});
 if(kind==='unsupported')v={...v,method:'DELETE'};if(kind==='missing-event')v={...v,path:v.path.replace('listen','missing')};
 const before=s.db.serialize(),r=await s.compare(v,'inspect',s.browser(['archived','settlement'].includes(kind)?'alice':'bob'));expect(r.statusCode,r.body).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['event','name','person','role','invitation','policy','key','body'])('fences changed original %s review without partial business',async change=>{
 const s=await setup(db=>{manager(db);role(db);roster(db);}),v=input(),b=await s.prepared(v);
 if(change==='event')s.both("UPDATE events SET revision=2 WHERE id='listen'","UPDATE events SET revision=2 WHERE group_id=? AND id='listen'");
 if(change==='name')for(const db of [s.old,s.db])db.prepare("UPDATE users SET nickname='原新稱呼' WHERE id='alice'").run();
 if(change==='person')s.both("UPDATE attendees SET note='changed'","UPDATE attendees SET note='changed' WHERE group_id=?");
 if(change==='role')s.both("UPDATE event_roles SET permissions_json='[\"attendance\"]'","UPDATE event_roles SET permissions_json='[\"attendance\"]' WHERE group_id=?");
 if(change==='invitation')s.both("UPDATE management_invitations SET target_name='changed'","UPDATE management_invitations SET target_name='changed' WHERE group_id=?");
 if(change==='policy')s.both("UPDATE bot_settings SET config_json='{\"enabled\":false}'","UPDATE bot_settings SET config_json='{\"enabled\":false}' WHERE group_id=?");
 const updated=change==='key'?{...b,requestKey:'f'.repeat(32)}:change==='body'?{...b,data:{...b.data,reason:'changed'}}:b,before=s.db.serialize();expect((await s.compare(updated,'retry')).statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['exact','malformed','wrong-id'])('preserves read-only frozen %s issue receipts',async kind=>{
 const v=input(),s=await setup(db=>receipt(db,v,'alice',kind==='malformed'?'invalid':kind==='wrong-id'?'{"id":"other","starts_at":"before"}':'{"id":"listen","starts_at":"before","extra":true}')),before=s.db.serialize();
 for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?{...v,confirm:true,recovery_token:'0'.repeat(64)}:v,mode)).statusCode).toBe(kind==='exact'?200:409);expect(s.db.serialize()).toEqual(before);expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=?').get(groupId)).toBeUndefined();s.tables();
});
it.each(['issue','accept','revoke','transfer'])('preserves required %s business after optional bot failure',async kind=>{
 const s=await setup(db=>{if(kind==='accept')roster(db);if(kind==='revoke')role(db);if(kind==='transfer')manager(db,'transfer');});for(const db of [s.old,s.db])db.exec("CREATE TRIGGER failed_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'controlled bot failure'); END");
 const v=kind==='accept'?input('/invitations/'+token+'/accept',{accept_waiting:true}):kind==='transfer'?input('/management/invitations/'+token+'/accept',{accept_responsibility:true}):kind==='revoke'?input('/management/roles/'+itemId,{reason:'原理由'},'DELETE'):input();await complete(s,v,['accept','transfer'].includes(kind)?'bob':'alice');expect(s.old.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});
});
it.each(['request_results','group_request_results','group_request_result_scopes'].flatMap(table=>['ABORT','IGNORE'].map(failure=>({table,failure}))))('rolls back receipt and business on $failure in $table',async({table,failure})=>{
 const s=await setup(),v=input(),b=await s.prepared(v);s.db.exec('CREATE TRIGGER failed_receipt BEFORE INSERT ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled receipt failure'":'')+"); END");const before=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/invitations/retry',headers:s.browser(),payload:b});expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);
});
it.each(['bytes','scope','pair'])('rejects %s receipt corruption without adoption',async kind=>{
 const v=input(),s=await setup(db=>receipt(db,v));if(kind==='bytes')s.db.prepare("UPDATE request_results SET created_at='changed'").run();else if(kind==='scope')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='account'").run();else s.db.prepare("INSERT INTO group_request_results SELECT ?,user_id,request_key,signature,'{}',response_status,created_at FROM request_results").run(groupId);
 const before=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/invitations/inspect',headers:s.browser(),payload:v});expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
it('keeps music gate before parsing and original member/path/receipt ordering',async()=>{
 const s=await setup();expect((await s.compare({bad:true},'inspect',{})).statusCode).toBe(400);expect((await s.compare(input(),'inspect',s.browser('bob'))).statusCode).toBe(403);s.tables();
 const gate=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before')").run());expect((await gate.compare({bad:true},'inspect',gate.browser())).statusCode).toBe(403);expect((await gate.compare({bad:true},'inspect',{})).statusCode).toBe(401);gate.tables();
});

it.each(['roster','manager'])('keeps frozen accepted %s receipts read-only after token expiry',async kind=>{
 const v=kind==='roster'?input('/invitations/'+token+'/accept',{accept_waiting:true}):input('/management/invitations/'+token+'/accept',{accept_responsibility:true});
 const s=await setup(db=>{if(kind==='roster'){roster(db);db.prepare("UPDATE attendees SET status='confirmed',user_id='bob',manager_id='bob',invitation_token=NULL WHERE id=?").run(personId);}else{manager(db);db.prepare("UPDATE management_invitations SET status='accepted',accepted_by='bob' WHERE id=?").run(itemId);}
  receipt(db,v,'bob',JSON.stringify({id:'listen',starts_at:'before',...(kind==='roster'?{my_registration:{id:personId,is_me:true,managed_by_me:true,is_guest:false}}:{})}));});
 s.clock('2026-12-20T00:00:00Z');const before=s.db.serialize();for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?{...v,confirm:true,recovery_token:'0'.repeat(64)}:v,mode,s.browser('bob'))).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=?').get(groupId)).toBeUndefined();s.tables();
});
it.each(membership)('checks current roster permission before frozen receipt for %s membership',async status=>{
 const v=input(),s=await setup(db=>{role(db,'bob',['roster']);receipt(db,v,'bob');});s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 expect((await s.compare(v,'inspect',s.browser('bob'))).statusCode).toBe(200);s.both("DELETE FROM event_roles WHERE user_id='bob'","DELETE FROM event_roles WHERE group_id=? AND user_id='bob'");const before=s.db.serialize();expect((await s.compare(v,'inspect',s.browser('bob'))).statusCode).toBe(403);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('retains the original 30-per-minute limits for inspection and committed replay',async()=>{
 const s=await setup(),v=input(),b=await s.prepared(v);expect((await s.compare(b,'retry')).statusCode).toBe(200);for(let n=1;n<31;n++)expect((await s.compare(b,'retry')).statusCode).toBe(n<30?200:429);s.tables();
});
it('rejects another group administrator on the original endpoint and ignores public group selectors',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 const before=s.db.serialize(),r=await s.compare(input(),'inspect',{...s.browser('bob'),'x-group-id':other,'x-original-group':other});expect(r.statusCode).toBe(403);expect(s.db.serialize()).toEqual(before);
 const foreign=s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(other);await complete(s,input(),'alice');expect(s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(other)).toEqual(foreign);
});
it.each(['before-review','after-review'])('keeps business but fences optional delivery to another group destination %s',async when=>{
 const s=await setup(db=>{roster(db);db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'original-destination',name:'原群',broadcast:true,replies:true}]}));}),v=input('/invitations/'+token+'/accept',{accept_waiting:true}),b=when==='after-review'?await s.prepared(v,'bob'):undefined;
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app','original-destination',NULL,'active',1,?)").run(other,stamp);
 const prepared=b??await s.prepared(v,'bob'),foreign=s.db.prepare('SELECT * FROM group_bot_bindings WHERE group_id=?').all(other),r=await s.request({method:'POST',url:'/api/v2/me/legacy-requests/invitations/retry',headers:s.browser('bob'),payload:prepared});expect(r.statusCode,r.body).toBe(200);expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});expect(s.db.prepare('SELECT * FROM group_bot_bindings WHERE group_id=?').all(other)).toEqual(foreign);
 expect(s.db.prepare('SELECT user_id FROM attendees WHERE group_id=? AND id=?').get(groupId,personId)).toEqual({user_id:'bob'});expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND request_key=?').get(groupId,v.requestKey)).toBeDefined();
});
