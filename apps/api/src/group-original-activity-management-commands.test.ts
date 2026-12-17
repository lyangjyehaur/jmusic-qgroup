import {afterEach,expect,it} from 'vitest';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {SaveActivityDraft,RespondActivityConditions} from '@qgroup/contracts';
import {storedArrangement} from './activity-arrangements';
import {nicknameFixture} from '../testsupport/nickname-fixture';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {fixture} from '../testsupport/fixture';

const origin='https://original-management.invalid',groupId='g_'+'a'.repeat(32),stamp='2026-12-10T03:37:10.000Z',key='aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
type Database=ReturnType<typeof openDatabase>;

const save=(db:Database,id='listen',change:Record<string,unknown>={})=>SaveActivityDraft.parse({revision:1,values:{...storedArrangement(db.prepare('SELECT * FROM events WHERE id=?').get(id) as any),...change},reason:'安排核對'});
const consent=(decision='accepted')=>RespondActivityConditions.parse({revision:1,conditionsVersion:1,decision,reason:decision==='declined'?'無法配合':''});
const signature=(id:string,payload:unknown,personId?:string)=>'activity-management:'+(personId?'consent':'arrangement')+':'+encodeURIComponent(id)+':'+(personId?encodeURIComponent(personId)+':':'')+hash(JSON.stringify(payload));
const receipt=(db:Database,payload:unknown=save(db),id='listen',actor='alice',personId?:string,json='{"id":"listen","revision":2,"removed":false}')=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(actor,key,signature(id,payload,personId),json,200,'before');
async function setup(before?:(db:Database)=>void,bot=false){
 const old=openDatabase(':memory:');fixture(old);nicknameFixture(old);old.exec('DELETE FROM settlements; UPDATE events SET revision=1');old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('management-visitor'),'2026-12-11T03:37:10.000Z',stamp);before?.(old);
 const {default:SQLite}=await import('better-sqlite3');const db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-management-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const options=(database:Database)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-management-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false,activityBot:bot?{enabled:true,baseURL:origin,keyboard:true,personalQueue:true}:undefined});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(user:string|null='alice')=>{const credential=user?'fixture-'+user:'management-visitor',tokenHash=hash(credential),scope=user?accountScope(user):hash('kanban-visitor-v1:'+tokenHash),security=createSecurity(db,origin,()=>new Date(stamp),'original-management-unit'),device=user?{kind:'member' as const,id:user,nickname:user,tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+credential,'x-account-scope':scope,origin,'x-csrf-token':security.csrf(device),'idempotency-key':key};};

 const compare=async(payload:Record<string,unknown>=save(old),id='listen',h:Record<string,string>=browser(),personId?:string)=>{
  const options={method:personId?'POST' as const:'PUT' as const,url:'/api/v2/activities/'+encodeURIComponent(id)+(personId?'/attendees/'+encodeURIComponent(personId)+'/conditions':'/arrangements'),headers:h,payload},a=await reference.inject(options),b=await app.inject(options);
  expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const result=async(h:Record<string,string>=browser())=>{const opts={url:'/api/v2/activities/management-results/'+key,headers:h},a=await reference.inject(opts),b=await app.inject(opts);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 const tables=()=>{const names=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[];for(const {name} of names){const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT '+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();};
 return {db,old,browser,compare,result,tables,restart,request:(opts:InjectOptions)=>app.inject(opts)};
}


it.each(['noop','title','conditions','capacity','draft'])('preserves original %s arrangement work, global receipts and exact retries after restart',async mode=>{
 const s=await setup(),id=mode==='draft'?'draft':'listen',payload=save(s.old,id,mode==='title'?{title:'修改標題'}:mode==='conditions'?{location:'新地點'}:mode==='capacity'?{capacity:20}:{});
 expect((await s.compare(payload,id)).statusCode).toBe(200);s.tables();const before=s.db.serialize();
 expect((await s.compare(payload,id)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);await s.result();await s.restart();expect((await s.compare(payload,id)).statusCode).toBe(200);await s.result();s.tables();
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,'alice',key)).toEqual(s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get('alice',key));
});
it.each(['accepted','declined','accepted-noop','declined-noop'])('preserves %s consent, prior agreements and independent receipt retries',async mode=>{
 const decision=mode.startsWith('declined')?'declined':'accepted',s=await setup(db=>db.prepare("UPDATE attendees SET confirmation_state=?,accepted_conditions_version=1 WHERE id='managed-listen'").run(mode.endsWith('noop')?decision:'pending')),payload=consent(decision);
 expect((await s.compare(payload,'listen',s.browser(),'managed-listen')).statusCode).toBe(200);s.tables();const before=s.db.serialize();
 expect((await s.compare(payload,'listen',s.browser(),'managed-listen')).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);await s.result();await s.restart();await s.compare(payload,'listen',s.browser(),'managed-listen');await s.result();s.tables();
});
it('preserves changed-condition notices, promotion and frozen bot work',async()=>{
 const s=await setup(db=>{db.exec("DELETE FROM bot_outbox; UPDATE events SET capacity=1 WHERE id='listen'");},true),payload=save(s.old,'listen',{location:'新地點',capacity:3});
 expect((await s.compare(payload)).statusCode).toBe(200);s.tables();expect(s.db.prepare("SELECT status,confirmation_state FROM attendees WHERE group_id=? AND id='managed-listen'").get(groupId)).toEqual({status:'confirmed',confirmation_state:'pending'});
 expect(s.db.prepare("SELECT count(*) n FROM notifications WHERE group_id=? AND event_id='listen'").get(groupId)).toMatchObject({n:2});
});
it.each([null,[],[{id:'original-target',name:'原群',replies:true,broadcast:true,welcome:false}]])('retains original notification destinations and queue bytes for %j without a new binding',async groups=>{
 const s=await setup(db=>{db.exec('DELETE FROM bot_outbox');db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups}));},true);
 const payload=save(s.old,'listen',{location:'排程核對',capacity:3});expect((await s.compare(payload)).statusCode).toBe(200);s.tables();const before=s.db.serialize();
 expect((await s.compare(payload)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);
 expect(s.db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id=?').get(groupId)).toBeUndefined();
 expect(s.db.prepare('SELECT 1 FROM group_delivery_contracts WHERE group_id=?').get(groupId)).toBeUndefined();
});
it.each(['pending','sending','sent','failed','skipped'])('retains obsolete reminder %s handling and all frozen delivery fields',async status=>{
 const s=await setup(db=>{db.exec('DELETE FROM bot_outbox');db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,status,attempts,claim_token,simulated_at,created_at) VALUES('listen','deadline_reminder','controlled','group','frozen','{\"_schedule_key\":\"obsolete\"}',?,2,'claim','simulation','before')").run(status);},true);
 expect((await s.compare(save(s.old,'listen',{title:'提醒核對'}))).statusCode).toBe(200);s.tables();
 const row=s.db.prepare("SELECT status,attempts,claim_token,simulated_at,payload_json FROM bot_outbox WHERE group_id=? AND dedupe_key='controlled'").get(groupId);
 expect(row).toEqual({status:['pending','sending'].includes(status)?'skipped':status,attempts:2,claim_token:'claim',simulated_at:'simulation',payload_json:'{"_schedule_key":"obsolete"}'});
});
it.each(['active','disabled'])('does not use a destination reserved by another group with a %s binding',async status=>{
 const s=await setup(db=>db.exec('DELETE FROM bot_outbox'),true),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp));
 s.db.prepare('INSERT INTO group_bot_bindings VALUES(?,?,?,?,?,?,?,?)').run(other.id,'qq','controlled-app','reserved-target',null,status,1,stamp);
 s.db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({enabled:true,groups:[{id:'reserved-target',name:'其他群',replies:true,broadcast:true,welcome:false}]}),groupId);
 const prior=s.db.prepare('SELECT * FROM group_bot_bindings WHERE group_id=?').all(other.id),r=await s.request({method:'PUT',url:'/api/v2/activities/listen/arrangements',headers:{...s.browser(),'x-group-id':other.id},payload:save(s.old,'listen',{location:'隔離核對'})});
 expect(r.statusCode).toBe(200);expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual([]);expect(s.db.prepare('SELECT * FROM group_bot_bindings WHERE group_id=?').all(other.id)).toEqual(prior);
});
it.each(['arrangement','consent'])('replays frozen %s without requiring mutability or restoring membership',async kind=>{
 const s=await setup(db=>{receipt(db,kind==='consent'?consent():save(db),'listen','alice',kind==='consent'?'managed-listen':undefined);db.exec("UPDATE events SET lifecycle='ended',archived_at='before',revision=9 WHERE id='listen'");}),payload=kind==='consent'?consent():save(s.old),personId=kind==='consent'?'managed-listen':undefined;
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id=?").run(groupId,'alice');
 const memberships=s.db.prepare('SELECT * FROM group_memberships').all(),access=s.db.prepare('SELECT * FROM event_access').all();
 expect((await s.compare(payload,'listen',s.browser(),personId)).statusCode).toBe(200);s.tables();expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(memberships);expect(s.db.prepare('SELECT * FROM event_access').all()).toEqual(access);
 await s.restart();expect((await s.compare(payload,'listen',s.browser(),personId)).statusCode).toBe(200);await s.result();s.tables();
});
it.each(['arrangement','consent'])('authorizes %s before UUID/conflicts, and parses body before memberWrite',async kind=>{
 const s=await setup(db=>receipt(db,kind==='consent'?consent():save(db),'listen','alice',kind==='consent'?'managed-listen':undefined)),payload=kind==='consent'?consent():save(s.old),personId=kind==='consent'?'managed-listen':undefined;
 expect((await s.compare(payload,'listen',{...s.browser('bob'),'idempotency-key':'invalid'},personId)).statusCode).toBe(403);
 expect((await s.compare(payload,'missing',{...s.browser(),'idempotency-key':'invalid'},personId)).statusCode).toBe(404);
 expect((await s.compare({...payload,revision:99},'listen',s.browser(),personId)).statusCode).toBe(409);
 expect((await s.compare({invalid:true},'listen',{},personId)).statusCode).toBe(400);
 expect((await s.compare(payload,'listen',{...s.browser(),'x-account-scope':'stale','idempotency-key':'invalid'},personId)).statusCode).toBe(409);s.tables();
});
it.each(['arrangement','consent'])('keeps the %s 30 writes per minute limit including retries',async kind=>{
 const s=await setup(),payload=kind==='consent'?consent():save(s.old),personId=kind==='consent'?'managed-listen':undefined;
 for(let i=0;i<31;i++)expect((await s.compare(payload,'listen',s.browser(),personId)).statusCode).toBe(i<30?200:429);s.tables();
});
it.each(['arrangement','consent'])('keeps the original music gate before invalid %s body and UUID',async kind=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp));
 for(const actor of ['alice','bob',null])expect((await s.compare({invalid:true},'listen',{...s.browser(actor),'idempotency-key':'invalid'},kind==='consent'?'managed-listen':undefined)).statusCode).toBe(actor?403:401);s.tables();
});
it.each(['activity-draft:controlled','activity-registration:listen::signup:controlled','unrelated-global-receipt'])('preserves global key conflicts with %s',async storedSignature=>{
 const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,storedSignature,'{"id":"listen","revision":1,"removed":false}',200,'before'));
 const before=s.db.serialize();expect((await s.compare({...save(s.old),revision:99})).statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('retains schedule delegation and current original admin assistance while denying a foreign admin',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO event_roles VALUES('schedule','listen','bob','[\"schedule\"]','before')").run());
 expect((await s.compare(save(s.old,'listen',{location:'協辦地點'}),'listen',s.browser('bob'))).statusCode).toBe(200);s.tables();
 s.db.prepare("DELETE FROM event_roles WHERE group_id=? AND user_id='bob'").run(groupId);s.old.prepare("DELETE FROM event_roles WHERE user_id='bob'").run();
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp));
 expect((await s.compare(save(s.old),'listen',{...s.browser('bob'),'x-group-id':other.id})).statusCode).toBe(403);s.tables();
});
it.each(['arrangement','consent'])('denies revoked current %s rights before frozen replay',async kind=>{
 const s=await setup(db=>{receipt(db,kind==='consent'?consent():save(db),'listen','bob',kind==='consent'?'managed-listen':undefined);if(kind==='consent')db.prepare("UPDATE attendees SET manager_id='bob' WHERE id='managed-listen'").run();else db.prepare("INSERT INTO event_roles VALUES('schedule','listen','bob','[\"schedule\"]','before')").run();});
 if(kind==='consent'){s.old.prepare("UPDATE attendees SET manager_id='alice' WHERE id='managed-listen'").run();s.db.prepare("UPDATE attendees SET manager_id='alice' WHERE group_id=? AND id='managed-listen'").run(groupId);}
 else{s.old.prepare("DELETE FROM event_roles WHERE user_id='bob'").run();s.db.prepare("DELETE FROM event_roles WHERE group_id=? AND user_id='bob'").run(groupId);}
 const before=s.db.serialize();expect((await s.compare(kind==='consent'?consent():save(s.old),'listen',s.browser('bob'),kind==='consent'?'managed-listen':undefined)).statusCode).toBe(403);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['arrangement','consent'])('fails closed for malformed %s receipt results without a business write',async kind=>{
 const s=await setup(db=>receipt(db,kind==='consent'?consent():save(db),'listen','alice',kind==='consent'?'managed-listen':undefined,'{malformed'));
 const before=s.db.serialize();expect((await s.compare(kind==='consent'?consent():save(s.old),'listen',s.browser(),kind==='consent'?'managed-listen':undefined)).statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['signature','response','scope'])('rejects changed original receipt %s without mutation',async change=>{
 const s=await setup(db=>receipt(db));if(change==='signature')s.db.prepare("UPDATE request_results SET signature='changed'").run();else if(change==='response')s.db.prepare("UPDATE request_results SET response_json='{}'").run();else s.db.prepare("UPDATE group_request_result_scopes SET group_id=?,scope_kind='group'").run(provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id);
 const before=s.db.serialize(),r=await s.request({method:'PUT',url:'/api/v2/activities/listen/arrangements',headers:s.browser(),payload:save(s.old)});expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
it.each(['request_results','group_request_results','group_request_result_scopes','group_activity_operations'].flatMap(table=>['ABORT','IGNORE'].flatMap(failure=>['arrangement','consent'].map(kind=>({table,failure,kind})))))('rolls back $kind work and all receipts on $failure in $table',async({table,failure,kind})=>{
 const s=await setup();s.db.exec('CREATE TRIGGER controlled_failure BEFORE INSERT ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled'":'')+"); END");
 const before=s.db.serialize(),r=await s.request({method:kind==='consent'?'POST':'PUT',url:'/api/v2/activities/listen'+(kind==='consent'?'/attendees/managed-listen/conditions':'/arrangements'),headers:s.browser(),payload:kind==='consent'?consent('declined'):save(s.old,'listen',{location:'新地點'})});
 expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['group_request_results','group_request_result_scopes','group_activity_operations'].flatMap(table=>['ABORT','IGNORE'].flatMap(failure=>['arrangement','consent'].map(kind=>({table,failure,kind})))))('rolls back unresolved frozen $kind adoption on $failure in $table',async({table,failure,kind})=>{
 const s=await setup(db=>receipt(db,kind==='consent'?consent():save(db),'listen','alice',kind==='consent'?'managed-listen':undefined,'{"id":"listen","revision":2,"removed":false,"extra":true}'));
 expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND request_key=?').get(groupId,key)).toBeUndefined();
 s.db.exec('CREATE TRIGGER controlled_failure BEFORE '+(table==='group_request_result_scopes'?'UPDATE':'INSERT')+' ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled'":'')+"); END");
 const before=s.db.serialize(),r=await s.request({method:kind==='consent'?'POST':'PUT',url:'/api/v2/activities/listen'+(kind==='consent'?'/attendees/managed-listen/conditions':'/arrangements'),headers:s.browser(),payload:kind==='consent'?consent():save(s.old)});
 expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);s.tables();
});
