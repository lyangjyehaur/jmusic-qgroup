import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {fixture} from '../testsupport/fixture';

const origin='https://original-results.invalid',groupId='g_'+'a'.repeat(32),stamp='2026-12-10T03:37:10.000Z',key='aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
async function setup(before?:(db:ReturnType<typeof openDatabase>)=>void){
 const old=openDatabase(':memory:');fixture(old);old.prepare('UPDATE events SET revision=1').run();old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('results-visitor'),'2026-12-11T03:37:10.000Z',stamp);before?.(old);
 const {default:Database}=await import('better-sqlite3');const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-results-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const other=provisionGroup(db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 const options=(database:typeof old)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-results-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(user:string|null='alice')=>{const credential=user?'fixture-'+user:'results-visitor',tokenHash=hash(credential),scope=user?accountScope(user):hash('kanban-visitor-v1:'+tokenHash),security=createSecurity(db,origin,()=>new Date(stamp),'original-results-unit'),device=user?{kind:'member' as const,id:user,nickname:user,tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+credential,'x-account-scope':scope,origin,'x-csrf-token':security.csrf(device)};};
 const compare=async(domain:string,k=key,h:Record<string,string>=browser())=>{const url='/api/v2/activities/'+domain+'-results/'+k+'?ignored=1',a=await reference.inject({url,headers:h}),b=await app.inject({url,headers:h});expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 return {db,old,other,app,reference,browser,compare};
}
const receipt=(db:ReturnType<typeof openDatabase>,domain:string,id='listen',actor='alice',detail?:string,json?:string)=>{
 const signature=domain==='draft'?'activity-draft:'+hash('controlled'):domain==='management'?'activity-management:'+(detail??'arrangement')+':'+encodeURIComponent(id)+':'+hash('controlled'):domain==='lifecycle'?'activity-lifecycle:'+encodeURIComponent(id)+':'+(detail??'pause')+':'+hash('controlled'):'activity-registration:'+encodeURIComponent(id)+':'+(detail??':signup')+':'+hash('controlled');
 db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(actor,key,signature,json??JSON.stringify({id,revision:1,removed:false}),200,'before');
};

it.each(['draft','management','lifecycle','registration'])('preserves missing %s results, ignored queries and account validation order',async domain=>{
 const s=await setup();for(const actor of ['alice','bob',null])for(const k of [key,'invalid'])await s.compare(domain,k,s.browser(actor));
 await s.compare(domain,key,{});await s.compare(domain,'invalid',{...s.browser(),'x-account-scope':'stale'});
});

it.each(['draft','management','lifecycle','registration'])('recovers frozen %s receipts without adopting, granting or writing any database byte',async domain=>{
 const s=await setup(db=>receipt(db,domain)),before=s.db.serialize(),old=s.old.serialize();expect((await s.compare(domain)).statusCode).toBe(200);
 for(const other of ['draft','management','lifecycle','registration'])if(other!==domain)expect((await s.compare(other)).json()).toEqual({state:'not_found'});
 expect(s.db.serialize()).toEqual(before);expect(s.old.serialize()).toEqual(old);
});

it('keeps draft result recovery for published and deleted events and any remaining role; strict extra fields stay not_found',async()=>{
 for(const id of ['listen','deleted']){const s=await setup(db=>{receipt(db,'draft',id,'bob');db.prepare('INSERT INTO event_roles VALUES(?,?,?,?,?)').run('role-'+id,id,'bob','["roster"]',stamp);});expect((await s.compare('draft',key,s.browser('bob'))).statusCode).toBe(200);
 s.old.prepare('DELETE FROM event_roles WHERE event_id=? AND user_id=?').run(id,'bob');s.db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').run(groupId,id,'bob');expect((await s.compare('draft',key,s.browser('bob'))).statusCode).toBe(404);}
 const s=await setup(db=>receipt(db,'draft','listen','alice',undefined,'{"id":"listen","revision":1,"removed":false,"extra":1}'));expect((await s.compare('draft')).json()).toEqual({state:'not_found'});
});

it('rejects unknown management kinds before JSON parsing and preserves malformed result and ID errors',async()=>{
 for(const [signature,json,status] of [['activity-management:unknown:listen:x','invalid',200],['activity-management:arrangement:listen:x','{"id":"other","revision":1,"removed":false}',500],['activity-management:arrangement:listen:x','{"id":"listen"}',400],['activity-management:arrangement:%ZZ:x','{"id":"listen","revision":1,"removed":false}',500]] as const){
  const s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,signature,json,200,stamp));expect((await s.compare('management')).statusCode).toBe(status);
 }
});

it('keeps consent restricted to the actual active person manager, including original administrator denial',async()=>{
 for(const status of ['confirmed','withdrawn']){const s=await setup(db=>{db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,status,created_at,updated_at,payer_kind) VALUES(?,?,?,?,?,?,?,'manager')").run('person','listen','bob','同行',status,stamp,stamp);db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,'activity-management:consent:listen:person:'+hash('controlled'),'{"id":"listen","revision":1,"removed":false}',200,stamp);});expect((await s.compare('management')).statusCode).toBe(status==='confirmed'?403:404);}
});

it('allows only current organizer authority to recover removed lifecycle results, and does not recheck mutable blockers',async()=>{
 for(const actor of ['alice','bob']){const s=await setup(db=>receipt(db,'lifecycle','deleted',actor,'remove'));expect((await s.compare('lifecycle',key,s.browser(actor))).statusCode).toBe(actor==='alice'?200:404);}
 const s=await setup(db=>{receipt(db,'lifecycle');db.prepare("UPDATE events SET lifecycle='ended',archived_at=? WHERE id='listen'").run(stamp);});expect((await s.compare('lifecycle')).statusCode).toBe(200);
 const invalid=await setup(db=>receipt(db,'lifecycle','listen','alice','invalid'));expect((await invalid.compare('lifecycle')).statusCode).toBe(400);
});

it('preserves registration manager recovery for withdrawn people and requires roster scope for approval results',async()=>{
 for(const action of ['edit','approve','reject']){const s=await setup(db=>{db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,status,created_at,updated_at,payer_kind) VALUES(?,?,?,?,?,?,?,'manager')").run('person','listen','bob','同行','withdrawn',stamp,stamp);receipt(db,'registration','listen','bob','person:'+action);});expect((await s.compare('registration',key,s.browser('bob'))).statusCode).toBe(action==='edit'?200:403);}
});

it('binds every recovered resource and role to the immutable original group and ignores public selectors',async()=>{
 const s=await setup(db=>receipt(db,'draft','listen','bob')),before=s.db.serialize();expect((await s.compare('draft',key,{...s.browser('bob'),'x-group-id':s.other,'x-original-group':s.other})).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
});

it('reads a new original lifecycle operation through the retained result URL without rewriting its native signature',async()=>{
 const s=await setup(),h={...s.browser(),'idempotency-key':key},url='/api/v2/activities/listen/lifecycle',payload={revision:1,action:'pause',reason:'',confirm:true};
 const a=await s.reference.inject({method:'POST',url,headers:h,payload}),b=await s.app.inject({method:'POST',url,headers:h,payload});expect(a.statusCode,a.body).toBe(200);expect(b.statusCode,b.body).toBe(200);expect(b.rawPayload).toEqual(a.rawPayload);
 const before=s.db.serialize(),stored=s.db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND request_key=?').get(groupId,key);expect((await s.compare('lifecycle')).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);expect(s.db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND request_key=?').get(groupId,key)).toEqual(stored);
});

it('rejects a changed frozen receipt or foreign receipt scope without changing database bytes',async()=>{
 for(const kind of ['bytes','scope']){const s=await setup(db=>receipt(db,'draft'));if(kind==='bytes')s.db.prepare("UPDATE request_results SET created_at='changed'").run();else s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=?").run(s.other);const before=s.db.serialize(),r=await s.app.inject({url:'/api/v2/activities/draft-results/'+key,headers:s.browser()});expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);}
});

it('keeps the enabled music gate ahead of path parsing for members and visitors',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp));
 for(const domain of ['draft','management','lifecycle','registration'])for(const actor of ['alice','bob',null])expect((await s.compare(domain,'invalid',s.browser(actor))).statusCode).toBe(actor?403:401);
});
