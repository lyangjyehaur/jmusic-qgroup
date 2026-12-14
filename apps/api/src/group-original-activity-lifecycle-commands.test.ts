import {afterEach,expect,it} from 'vitest';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {ActivityLifecycleAction,ChangeActivityLifecycle} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {fixture} from '../testsupport/fixture';

const origin='https://original-lifecycle.invalid',groupId='g_'+'a'.repeat(32),stamp='2026-12-10T03:37:10.000Z',key='aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
type Database=ReturnType<typeof openDatabase>;
const input=(action='pause',revision=1,reason='')=>({revision,action,reason,confirm:true});
const signature=(id:string,payload:unknown)=>{const value=ChangeActivityLifecycle.parse(payload);return 'activity-lifecycle:'+encodeURIComponent(id)+':'+value.action+':'+hash(JSON.stringify(value));};
const receipt=(db:Database,id='listen',actor='alice',payload:unknown=input(),json='{"id":"listen","revision":2,"removed":false}')=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(actor,key,signature(id,payload),json,200,'before');
async function setup(before?:(db:Database)=>void){
 const old=openDatabase(':memory:');fixture(old);old.prepare('UPDATE events SET revision=1').run();old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('lifecycle-visitor'),'2026-12-11T03:37:10.000Z',stamp);before?.(old);
 const {default:SQLite}=await import('better-sqlite3');const db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-lifecycle-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const options=(database:Database)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-lifecycle-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(user:string|null='alice')=>{const credential=user?'fixture-'+user:'lifecycle-visitor',tokenHash=hash(credential),scope=user?accountScope(user):hash('kanban-visitor-v1:'+tokenHash),security=createSecurity(db,origin,()=>new Date(stamp),'original-lifecycle-unit'),device=user?{kind:'member' as const,id:user,nickname:user,tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+credential,'x-account-scope':scope,origin,'x-csrf-token':security.csrf(device),'idempotency-key':key};};
 const compare=async(payload:Record<string,unknown>=input(),id='listen',h:Record<string,string>=browser())=>{const options={method:'POST' as const,url:'/api/v2/activities/'+encodeURIComponent(id)+'/lifecycle',headers:h,payload},a=await reference.inject(options),b=await app.inject(options);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 const result=async(h:Record<string,string>=browser())=>{const opts={url:'/api/v2/activities/lifecycle-results/'+key,headers:h},a=await reference.inject(opts),b=await app.inject(opts);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 const tables=()=>{const names=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[];for(const {name} of names){const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT '+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();};
 return {db,old,browser,compare,result,tables,restart,request:(opts:InjectOptions)=>app.inject(opts)};
}

it.each(ActivityLifecycleAction.options)('preserves new %s writes, global receipts, exact retries and recovery after restart',async action=>{
 const s=await setup(db=>{if(action==='archive'||action==='unarchive')db.prepare("UPDATE events SET lifecycle='ended',status='finished',registration_open=0 WHERE id='listen'").run();if(action==='unarchive')db.prepare("UPDATE events SET archived_at='before' WHERE id='listen'").run();});
 const payload=input(action,1,action==='cancel'?'取消原因':'');expect((await s.compare(payload)).statusCode).toBe(200);s.tables();const before=s.db.serialize();
 expect((await s.compare(payload)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);await s.result();s.tables();await s.restart();expect((await s.compare(payload)).statusCode).toBe(200);await s.result();s.tables();
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,'alice',key)).toEqual(s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get('alice',key));
});

it('adopts frozen exact receipts without replaying work, restoring revoked access, or requiring current mutability',async()=>{
 const s=await setup(db=>{receipt(db);db.prepare("UPDATE events SET lifecycle='ended',archived_at='before',revision=9 WHERE id='listen'").run();});
 const access=s.db.prepare('SELECT * FROM event_access').all(),revision=s.db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,'listen');expect((await s.compare()).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT * FROM event_access').all()).toEqual(access);expect(s.db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,'listen')).toEqual(revision);
 await s.restart();await s.compare();await s.result();s.tables();
});

it.each(['alice','bob'])('reauthorizes a frozen removed receipt for %s before replay',async actor=>{
 const payload=input('remove'),s=await setup(db=>receipt(db,'deleted',actor,payload,'{"id":"deleted","revision":1,"removed":true}'));expect((await s.compare(payload,'deleted',s.browser(actor))).statusCode).toBe(actor==='alice'?200:404);s.tables();
});

it('retains authorization before UUID, receipt conflict before revision and body parsing before memberWrite',async()=>{
 const s=await setup(db=>receipt(db));
 expect((await s.compare(input(),'listen',{...s.browser('bob'),'idempotency-key':'invalid'})).statusCode).toBe(403);
 expect((await s.compare(input(),'missing',{...s.browser(),'idempotency-key':'invalid'})).statusCode).toBe(404);
 expect((await s.compare(input('pause',99,'changed'))).statusCode).toBe(409);
 expect((await s.compare({revision:1,action:'invalid',confirm:true},'listen',{})).statusCode).toBe(400);
 expect((await s.compare(input(),'listen',{...s.browser(),'x-account-scope':'stale','idempotency-key':'invalid'})).statusCode).toBe(409);
 expect((await s.compare(input(),'listen',{...s.browser(),'x-csrf-token':'stale','idempotency-key':'invalid'})).statusCode).toBe(403);s.tables();
});

it('keeps the enabled music gate ahead of invalid body and UUID for members and visitors',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp));for(const actor of ['alice','bob',null])expect((await s.compare({invalid:true},'listen',{...s.browser(actor),'idempotency-key':'invalid'})).statusCode).toBe(actor?403:401);s.tables();
});

it.each(['activity-draft:controlled','activity-registration:listen::signup:controlled','unrelated-global-receipt'])('retains global request-key conflicts for %s before stale revision checks',async storedSignature=>{
 const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,storedSignature,'{"id":"listen","revision":1,"removed":false}',200,'before'));
 const before=s.db.serialize();expect((await s.compare(input('pause',99))).statusCode).toBe(409);s.tables();expect(s.db.serialize()).toEqual(before);
});

it('keeps the original 30 writes per minute limit, including receipt retries',async()=>{
 const s=await setup();for(let i=0;i<31;i++)expect((await s.compare()).statusCode).toBe(i<30?200:429);s.tables();
});

it('keeps schedule and owner actions distinct and rejects original administrators acting in another group',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO event_roles VALUES('helper','listen','bob','[\"schedule\"]','before')").run());expect((await s.compare(input('start'),'listen',s.browser('bob'))).statusCode).toBe(200);s.tables();
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 expect((await s.compare(input('cancel',2,'原因'),'listen',{...s.browser('bob'),'x-group-id':other,'x-original-group':other})).statusCode).toBe(403);s.tables();
 s.old.prepare("DELETE FROM event_roles WHERE event_id='listen'").run();s.db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=?').run(groupId,'listen');expect((await s.compare(input('start'),'listen',s.browser('bob'))).statusCode).toBe(403);await s.result(s.browser('bob'));s.tables();
});

it('keeps valid receipt replay independent of group membership and never enrolls a resource delegate',async()=>{
 const s=await setup(db=>{db.prepare("INSERT INTO event_roles VALUES('helper','listen','bob','[\"schedule\"]','before')").run();receipt(db,'listen','bob');});
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id=?").run(groupId,'bob');
 expect((await s.compare(input(),'listen',s.browser('bob'))).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT status FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId,'bob')).toEqual({status:'suspended'});
 expect((await s.compare(input('start'),'listen',{...s.browser('bob'),'idempotency-key':'aaaaaaaa-aaaa-4aaa-8aaa-000000000002'})).statusCode).toBe(200);s.tables();
});

it.each(['pending','sending','sent','failed','skipped'])('preserves removal of a controlled %s outbox item with all delivery bytes',async status=>{
 const s=await setup(db=>db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,status,attempts,last_error,claimed_at,created_at,sent_at,retry_at,simulated_at,delivered_payload_json,claim_token) VALUES('listen','controlled','controlled','private','controlled','{\"frozen\":true}',?,2,'before','before','before','before','before','before','{\"sent\":true}','controlled')").run(status));expect((await s.compare(input('remove'))).statusCode).toBe(200);s.tables();const row=s.db.prepare('SELECT status,last_error FROM bot_outbox WHERE group_id=?').get(groupId);expect(row).toEqual({status:['pending','sending'].includes(status)?'skipped':status,last_error:['pending','sending'].includes(status)?'活动已删除':'before'});
});

it.each(['invalid','{"id":"listen"}','{"id":"listen","revision":2,"removed":false,"extra":true}'])('preserves frozen JSON validation without partial adoption for %s',async json=>{
 const s=await setup(db=>receipt(db,'listen','alice',input(),json)),before=s.db.serialize();const r=await s.compare();s.tables();if(r.statusCode!==200)expect(s.db.serialize()).toEqual(before);
});

it.each(['bytes','scope','pair','link'])('rejects %s corruption without changing any database byte',async kind=>{
 const s=await setup(db=>receipt(db,'listen','alice',input(),' {"id":"listen","revision":2,"removed":false,"controlledExtra":true}'));
 if(kind==='link'){
  s.db.prepare('INSERT INTO group_request_results SELECT ?,user_id,request_key,signature,response_json,response_status,created_at FROM request_results').run(groupId);
  s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=?").run(groupId);
  s.db.prepare("INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation,action) VALUES(?,'alice',?,'listen','lifecycle','start')").run(groupId,key);
 }else if(kind==='bytes')s.db.prepare("UPDATE request_results SET created_at='changed'").run();else if(kind==='scope')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=?").run(provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id);else {await s.compare();s.db.prepare("UPDATE group_request_results SET response_json='{}' WHERE group_id=?").run(groupId);}
 const before=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/activities/listen/lifecycle',headers:s.browser(),payload:input()});expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});

it.each(['request_results','group_request_results','group_request_result_scopes','group_activity_operations'])('rolls back business work and receipts on ABORT and silent IGNORE in %s',async table=>{
 for(const failure of ['ABORT','IGNORE']){const s=await setup(),before=s.db.serialize();s.db.exec('CREATE TRIGGER controlled_failure BEFORE INSERT ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled'":'')+"); END");const triggered=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/activities/listen/lifecycle',headers:s.browser(),payload:input('start')});expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(triggered);s.db.exec('DROP TRIGGER controlled_failure');expect(s.db.serialize()).not.toEqual(before);s.tables();}
});

it.each(['group_request_results','group_request_result_scopes','group_activity_operations'])('rolls back frozen adoption when %s cannot be saved',async table=>{
 for(const failure of ['ABORT','IGNORE']){const s=await setup(db=>receipt(db,'listen','alice',input(),' {"id":"listen","revision":2,"removed":false,"controlledExtra":true}'));expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND request_key=?').get(groupId,key)).toBeUndefined();s.db.exec('CREATE TRIGGER controlled_failure BEFORE '+(table==='group_request_result_scopes'?'UPDATE':'INSERT')+' ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled'":'')+"); END");const before=s.db.serialize(),r=await s.request({method:'POST',url:'/api/v2/activities/listen/lifecycle',headers:s.browser(),payload:input()});expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);s.tables();}
});
