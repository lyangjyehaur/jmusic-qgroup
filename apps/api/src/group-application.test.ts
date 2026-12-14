import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it,vi} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createGroupRehearsalApp,type GroupAppOptions} from '../testsupport/group-app';
import {createApp} from './app';
import {accountScope} from './security';
import {erasureJournalPath} from './erasure-journal';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import Database from 'better-sqlite3';

const a='g_'+'a'.repeat(32),pa='m_'+'a'.repeat(24),pb='m_'+'b'.repeat(24),origin='https://group-runtime.invalid',initial=new Date('2026-12-09T17:00:00Z'),start='2026-12-09T18:00:00Z';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();vi.useRealTimers();vi.unstubAllGlobals();});
const snapshot=(db:DB,g:string)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM '+t+' WHERE group_id=? ORDER BY rowid').all(g)]);
function storage(file=false){
 const root=mkdtempSync(join(tmpdir(),'qgroup-group-application-')),db=openDatabase(file?join(root,'candidate.sqlite3'):':memory:');
 cleanup.push(async()=>{db.close();rmSync(root,{recursive:true,force:true});});fixture(db);
 db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run(pa,'bob',initial.toISOString());
 db.prepare("INSERT INTO music_selections VALUES(?,'sub-0',3,0)").run(pa);
 db.prepare("UPDATE events SET starts_at=?,deadline=?,minimum_participants=2,formation_state='undecided' WHERE id='listen'").run(start,start);
 db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('a-person','listen','bob','bob','','self','confirmed','before','before')").run();
 const referenceBytes=db.serialize();
 migrateGroupIsolation(db,{sourceId:'application-unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},initial);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',initial).id;
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-entry','B entry','sub')").run(b);
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b,pb,'bob',initial.toISOString());
 db.prepare("INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,'b-entry',3,0)").run(b,pb);
 const columns=(db.pragma('table_info(events)') as {name:string}[]).map(c=>c.name),fields=columns.map(c=>'"'+c+'"').join(',');
 db.prepare('INSERT INTO events('+fields+') SELECT '+columns.map(c=>c==='group_id'||c==='id'?'?':'"'+c+'"').join(',')+' FROM events WHERE group_id=? AND id=?').run(b,'b-event',a,'listen');
 db.prepare('UPDATE events SET minimum_participants=1 WHERE group_id=?').run(b);
 db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'b-person','b-event','bob','bob','','self','confirmed','before','before')").run(b);
 let clock=new Date(initial);
 return {root,db,b,referenceBytes,now:()=>new Date(clock),clock:(value:string)=>{clock=new Date(value);}};
}
async function application(file=false,options:Partial<GroupAppOptions>={}){
 const s=storage(file),deny=async()=>{throw Error('External network forbidden');};vi.stubGlobal('fetch',deny);
 const {app,services}=createGroupRehearsalApp({db:s.db,origin,now:s.now,botEnabledDefault:false,activityBot:{enabled:false,scheduleEnabled:false},playlistParser:deny,songSearch:deny,songArtwork:deny,animePosterFetcher:deny,...options});
 cleanup.push(async()=>{await app.close();});await app.ready();
 const headers=(actor='bob')=>({cookie:'kanban_session=fixture-'+actor,'x-account-scope':accountScope(actor)});
 const writeHeaders=async(g=s.b,actor='bob')=>{
  const session=await app.inject({url:'/api/v2/session',headers:headers(actor)}),group=await app.inject({url:'/api/v2/groups/'+g+'/session',headers:headers(actor)});
  expect(session.statusCode,session.body).toBe(200);expect(group.statusCode,group.body).toBe(200);
  return {...headers(actor),origin,'x-csrf-token':session.json().csrf,'x-group-scope':group.json().scope,'idempotency-key':randomUUID()};
 };
 return {...s,app,services,headers,writeHeaders};
}
it('uses shared HTTP protections and binds original URLs only to their migration source',async()=>{
 const s=await application(),before=snapshot(s.db,a),h=await s.writeHeaders(),base='/api/v2/groups/'+s.b;
 const referenceDB=new Database(s.referenceBytes);referenceDB.pragma('foreign_keys=ON');
 const reference=createApp({db:referenceDB,origin,now:s.now,botEnabledDefault:false,pairedBackupScheduling:false,activityBot:{enabled:false,scheduleEnabled:false}});
 cleanup.push(async()=>{await reference.close();referenceDB.close();});await reference.ready();
 for(const url of [base+'/activities',base+'/music/trend','/api/v2/me/songs','/api/v2/account/privacy'])expect((await s.app.inject({url,headers:s.headers()})).statusCode).toBe(200);
 for(const suffix of ['/activities','/me/music']){
  const original=await s.app.inject({url:'/api/v2'+suffix,headers:h});
  const expected=await reference.inject({url:'/api/v2'+suffix,headers:h});
  const scoped=await s.app.inject({url:'/api/v2/groups/'+a+suffix,headers:s.headers()});
  expect(original.statusCode,original.body).toBe(200);expect(original.rawPayload).toEqual(expected.rawPayload);expect(scoped.statusCode,scoped.body).toBe(200);
 }
 const admin=await s.app.inject({url:'/api/v2/admin/registration',headers:s.headers()}),expectedAdmin=await reference.inject({url:'/api/v2/admin/registration',headers:s.headers()});
 expect(admin.statusCode).toBe(expectedAdmin.statusCode);expect(admin.rawPayload).toEqual(expectedAdmin.rawPayload);
 expect((await s.app.inject({url:'/api/public/events',headers:s.headers()})).statusCode).toBe(404);
 const state=(await s.app.inject({url:base+'/session',headers:s.headers()})).json();
 const request={method:'PUT' as const,url:base+'/me/profile',headers:h,payload:{nickname:'B 名稱',revision:state.profile.revision}};
 expect((await s.app.inject({...request,headers:{...h,origin:'https://foreign.invalid'}})).statusCode).toBe(403);
 expect((await s.app.inject({...request,url:request.url.replace(s.b,a)})).statusCode).toBe(409);
 const saved=await s.app.inject(request);expect(saved.statusCode,saved.body).toBe(200);
 expect((await s.app.inject(request)).json()).toEqual(saved.json());expect(snapshot(s.db,a)).toEqual(before);
 const health=await s.app.inject('/api/v2/health');expect(health.json()).toEqual({ok:true,project:'qgroup-unified-rebuild',schema:21});expect(health.headers['set-cookie']).toBeUndefined();expect(health.headers['content-security-policy']).toContain("default-src 'self'");
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('enrolls future formations at readiness and decides both groups before request handlers without replaying decisions',async()=>{
 const s=await application(false,{activityFormationScheduling:true});
 expect(s.db.prepare("SELECT formation_state FROM events WHERE id IN ('listen','b-event') ORDER BY id").all()).toEqual([{formation_state:'auto_pending'},{formation_state:'auto_pending'}]);
 s.clock(start);const response=await s.app.inject({url:'/api/v2/groups/'+s.b+'/activities/b-event',headers:s.headers()});expect(response.statusCode,response.body).toBe(200);
 expect(s.db.prepare("SELECT group_id,lifecycle,formation_state FROM events WHERE id IN ('listen','b-event') ORDER BY id").all()).toEqual([{group_id:s.b,lifecycle:'ongoing',formation_state:'formed'},{group_id:a,lifecycle:'cancelled',formation_state:'unformed'}]);
 const before=s.db.serialize();await s.app.inject({url:'/api/v2/groups/'+a+'/activities/listen',headers:s.headers()});expect(s.db.serialize()).toEqual(before);
 expect(s.db.prepare("SELECT group_id,action FROM event_audit WHERE action LIKE 'event_auto_%' ORDER BY group_id").all()).toEqual([{group_id:a,action:'event_auto_cancel'},{group_id:s.b,action:'event_auto_formation'}].sort((x,y)=>x.group_id.localeCompare(y.group_id)));
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});
});
it('shares the durable privacy ledger with HTTP deletion, current and historical backup projections',async()=>{
 const s=await application(true,{pairedBackupScheduling:false}),before=snapshot(s.db,a),h=await s.writeHeaders(),summary=await s.app.inject({url:'/api/v2/groups/'+s.b+'/me/privacy',headers:s.headers()});
 const old=s.services.backups!.capture(),input={requestId:randomUUID(),secret:'a'.repeat(64),confirm:true,profileId:pb,profileRevision:summary.json().profile.revision,musicEpoch:summary.json().musicEpoch};
 const erased=await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/me/privacy/erase',headers:h,payload:input});expect(erased.statusCode,erased.body).toBe(200);
 expect(s.services.journal.read()).toHaveLength(1);s.services.guard();expect(snapshot(s.db,a)).toEqual(before);
 const receipt=await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/privacy/receipt',payload:{requestId:input.requestId,secret:input.secret}});expect(receipt.json()).toEqual(erased.json());
 expect(s.services.backups!.capture().schema).toBe(21);
 const exported=await s.app.inject({url:'/api/v2/groups/'+s.b+'/admin/music-export?backup='+old.id,headers:s.headers('alice')});expect(exported.statusCode,exported.body).toBe(200);expect(exported.body).not.toContain(pb);expect(exported.body).not.toContain('sub-0');
});
it('captures startup/hourly checkpoints, stops timers and blocks every request and checkpoint on corrupt privacy evidence',async()=>{
 vi.useFakeTimers({toFake:['setInterval','clearInterval']});const s=await application(true);
 expect(s.services.backups!.list()).toHaveLength(1);s.clock('2026-12-09T18:00:00Z');await vi.advanceTimersByTimeAsync(3600000);expect(s.services.backups!.list()).toHaveLength(2);
 writeFileSync(erasureJournalPath(s.db.name),'{}\n');
 for(const url of ['/api/v2/session','/api/v2/health','/api/v2/groups/'+s.b+'/activities'])expect((await s.app.inject({url,headers:s.headers()})).statusCode).toBe(503);
 const partner=await s.app.inject('/api/public/v2/groups/'+s.b+'/events');expect(partner.statusCode).toBe(404);expect(partner.json()).toEqual({error:'Group service unavailable'});
 s.clock('2026-12-09T19:00:00Z');await vi.advanceTimersByTimeAsync(3600000);expect(s.services.backups!.list()).toHaveLength(2);
 await s.app.close();expect(vi.getTimerCount()).toBe(0);
});
it('serves group deep links through the same language and static security rules',async()=>{
 const s=storage(),web=join(s.root,'web');mkdirSync(web);writeFileSync(join(web,'index.html'),'<html lang="zh-Hant"><body>test shell</body></html>');
 const {app}=createGroupRehearsalApp({db:s.db,origin,now:s.now,staticRoot:web,pairedBackupScheduling:false});cleanup.push(async()=>{await app.close();});await app.ready();
 const r=await app.inject({url:'/g/'+a+'/activities/listen',headers:{'accept-language':'zh-CN'}});expect(r.statusCode,r.body).toBe(200);expect(r.headers['content-language']).toBe('zh-Hans');expect(r.headers['cache-control']).toBe('no-store');expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
 for(const url of ['/api/v2/missing','/music/api/missing','/.env'])expect((await app.inject(url)).statusCode).toBe(404);
});
it('retains native startup refusal and rejects inactive recovery candidates before creating group services',()=>{
 const s=storage();expect(()=>createApp({db:s.db,origin})).toThrow('unscoped runtime refused');
 s.db.prepare('UPDATE rebuild_storage SET recovery_required=1').run();expect(()=>createGroupRehearsalApp({db:s.db,origin})).toThrow('offline review');
});
