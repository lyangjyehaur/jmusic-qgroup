import Fastify,{type FastifyRequest} from 'fastify';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import {afterEach,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import Database from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope,groupWriteScopeMatches,groupMemberWrite} from './group-security';
import {bindOriginalGroupRequest} from './group-original-request';
import {originalGroupSource} from './group-original-source';
import {registerOriginalGroupHttp} from './group-original-http';
import {registerGroupBusiness} from './group-business';
import {registerHttpResponseValidation} from './http-responses';
import {createApp} from './app';
import {getProfile} from './repositories';
import {createGroupApplication} from './group-application';

const original='g_'+'a'.repeat(32),origin='https://original.invalid',time=new Date('2026-12-10T04:00:00Z');
const cleanups:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const work of cleanups.splice(0).reverse())await work();});

it.each([true,false])('preserves native financial failures and write validation order with music gate %s',async enabled=>{
 const old=openDatabase(':memory:');fixture(old);
 old.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,?,?)").run(Number(enabled),time.toISOString());
 old.prepare("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('financial-profile','alice',1,?)").run(time.toISOString());
 old.prepare("INSERT INTO music_selections VALUES('financial-profile','main-0',3,0)").run();
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-financial-http',groupId:original,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const options={origin,now:()=>time,csrfSecret:'financial-secret',pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const reference=createApp({...options,db:old}),app=createGroupApplication({...options,db}).app;
 cleanups.push(async()=>{await app.close();await reference.close();db.close();old.close();});await reference.ready();await app.ready();
 const headers:Record<string,string>[]=[];
 for(const id of ['alice','bob']){const cookie='kanban_session=fixture-'+id,session=(await reference.inject({url:'/api/v2/session',headers:{cookie}})).json();headers.push({cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf});}
 const alice=headers[0]!,missing={...alice},stale={...alice,'x-account-scope':'stale'};delete missing['x-account-scope'];
 const actors=[alice,headers[1]!,missing,stale,{...alice,'x-csrf-token':'bad'},{}];
 const revision=(old.prepare("SELECT revision FROM events WHERE id='listen'").get() as {revision:number}).revision;
 const cases:[string,Record<string,unknown>][]=[
  ['/finance/origin',{kind:'record',id:'a'.repeat(16)}],
  ['/finance/preview',{revision,operation:{command:'reopen',reason:'核對'}}],
  ['/finance',{revision,operation:{command:'reopen',reason:'核對'},preview_token:'0'.repeat(64),confirm:true}],
  ['/settlement/preview',{revision,base_version:0,people:[],reviewed_roster:true}],
  ['/settlement',{revision,base_version:0,people:[],reviewed_roster:true,preview_token:'0'.repeat(64),confirm:true}],
 ];
 let index=0;
 for(const id of ['listen','missing','a'.repeat(81)])for(const [path,input] of cases)for(const h of actors)for(const payload of [input,{}]){
  const request={method:'POST' as const,url:'/api/v2/activities/'+id+path,headers:{...h,'idempotency-key':randomUUID()},payload,remoteAddress:'127.0.0.'+(1+index++)};
  const a=await reference.inject(request),b=await app.inject(request);expect(b.statusCode,path).toBe(a.statusCode);expect(b.rawPayload,path+' actual '+b.body+' baseline '+a.body).toEqual(a.rawPayload);
 }
 const context=requireGroupMember(db,original,'alice'),explicit=await app.inject({method:'POST',url:'/api/v2/groups/'+original+'/activities/listen/finance/preview',headers:{...alice,'x-group-scope':groupAuthorityScope(alice['x-account-scope']!,context)},payload:cases[1]![1]});
 expect(explicit.statusCode).toBe(409);expect(explicit.json().messageDisplay).toBeDefined();
 for(const path of ['/settlement/preview','/settlement'])for(const groupId of [original,'invalid']){
  const response=await app.inject({method:'POST',url:'/api/v2/groups/'+groupId+'/activities/'+('a'.repeat(81))+path,payload:{}});
  expect(response.statusCode).toBe(400);expect(response.json().code).toBe('INVALID_INPUT');
 }
 expect(db.prepare('SELECT count(*) n FROM groups').get()).toEqual({n:1});
});

it.each([true,false])('retains native activity read authentication order when the music gate is %s',async enabled=>{
 const old=openDatabase(':memory:');fixture(old);
 old.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,?,?)").run(Number(enabled),time.toISOString());
 old.prepare("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('gate-profile','alice',1,?)").run(time.toISOString());
 old.prepare("INSERT INTO music_selections VALUES('gate-profile','main-0',3,0)").run();
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('gate-visitor'),new Date(time.getTime()+86400000).toISOString(),time.toISOString());
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-http-gate',groupId:original,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const other=provisionGroup(db,{name:'其他群',adminUserIds:['alice']},'offline:unit',time).id;
 const options={origin,now:()=>time,csrfSecret:'gate-secret',pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const reference=createApp({...options,db:old}),app=createGroupApplication({...options,db}).app;
 cleanups.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 await reference.ready();await app.ready();
 const actors=[
  {cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')},
  {cookie:'kanban_session=fixture-alice'},
  {cookie:'kanban_session=fixture-alice','x-account-scope':'stale'},
  {cookie:'kanban_session=fixture-bob','x-account-scope':accountScope('bob')},
  {cookie:'kanban_session=gate-visitor'},
  {cookie:'kanban_session=expired'},
  {},
 ];
 for(const suffix of ['', '/roster','/conditions','/settlement','/settlement/history/1','/rooms/overview','/finance','/playlist'])for(const headers of actors){
  const url='/api/v2/activities/listen'+suffix,a=await reference.inject({url,headers}),b=await app.inject({url,headers});
  expect(b.statusCode,url).toBe(a.statusCode);expect(b.rawPayload,url+' actual '+b.body+' baseline '+a.body).toEqual(a.rawPayload);
 }
 const missing=await app.inject({url:'/api/v2/activities/listen',headers:actors[1]});
 if(enabled)expect(missing.json().code).toBe('ACCOUNT_CHANGED');
 const foreign=await app.inject({url:'/api/v2/groups/'+other+'/activities/listen',headers:actors[1]});
 expect(foreign.statusCode).toBe(404);
 expect(db.prepare('SELECT count(*) n FROM groups').get()).toEqual({n:2});
});
async function setup(beforeMigration?: (db: ReturnType<typeof openDatabase>) => void){
 const db=openDatabase(':memory:');fixture(db);
 for(const user of ['alice','bob'])db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run(user,time.toISOString());
 beforeMigration?.(db);
 migrateGroupIsolation(db,{sourceId:'original-http-unit',groupId:original,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const other=provisionGroup(db,{name:'其他群',adminUserIds:['alice']},'offline:unit',time).id;
 const app=Fastify({bodyLimit:32768}),security=createSecurity(db,origin,()=>time,'original-unit-secret');
 // The adapter precedes plugin hooks so each route receives one fresh limiter.
 registerOriginalGroupHttp(app,db);
 await app.register(cookie);await app.register(rateLimit,{max:180,timeWindow:'1 minute'});
 registerHttpResponseValidation(app);
 app.setErrorHandler((error,_request,reply)=>{
  if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});
  if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});
  if(error instanceof Error&&'statusCode' in error&&error.statusCode===429)return reply.code(429).send({code:'RATE_LIMIT'});
  return reply.code(500).send({code:'INTERNAL_ERROR'});
 });
 cleanups.push(async()=>{await app.close();db.close();});
 const headers=(groupId?:string,key=randomUUID())=>{
  const device={kind:'member' as const,id:'alice',nickname:'Alice',tokenHash:hash('fixture-alice'),scope:accountScope('alice')};
  return {cookie:'kanban_session=fixture-alice','x-account-scope':device.scope,origin,'x-csrf-token':security.csrf(device),'idempotency-key':key,...(groupId?{'x-group-scope':groupAuthorityScope(device.scope,requireGroupMember(db,groupId,'alice'))}:{})};
 };
 return {app,db,security,other,headers};
}

it('preserves original profile response bytes while scoped reads keep their own serialization and isolation',async()=>{
 const seed=(db:ReturnType<typeof openDatabase>)=>{
  db.prepare("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('original-profile','alice',2,?)").run(time.toISOString());
  db.prepare("INSERT INTO music_selections VALUES('original-profile','main-0',3,0)").run();
 };
 const old=openDatabase(':memory:');fixture(old);seed(old);
 cleanups.push(async()=>{old.close();});
 const s=await setup(seed);
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'other-entry','其他群詞條','main')").run(s.other);
 s.db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,'other-profile','alice',9,?)").run(s.other,time.toISOString());
 s.db.prepare("INSERT INTO music_selections VALUES(?,'other-profile','other-entry',4,0)").run(s.other);
 registerGroupBusiness(s.app,s.db,s.security,()=>time);await s.app.ready();
 const before=s.db.serialize(),expected=Buffer.from(JSON.stringify(getProfile(old,'alice')));
 for(const query of ['', '?ignored=1&ignored=2']){
  const response=await s.app.inject({url:'/api/v2/me/music'+query,headers:s.headers()});
  expect(response.statusCode).toBe(200);expect(response.rawPayload).toEqual(expected);
 }
 const scoped=await s.app.inject({url:'/api/v2/groups/'+s.other+'/me/music',headers:s.headers(s.other)});
 expect(scoped.statusCode).toBe(200);expect(scoped.json().id).toBe('other-profile');
 expect(Object.keys(scoped.json())).toEqual(['id','revision','selections','updatedAt']);
 expect((await s.app.inject({url:'/api/v2/me/music',headers:{cookie:'kanban_session=fixture-bob','x-account-scope':accountScope('bob')}})).body).toBe('null');
 expect((await s.app.inject({url:'/api/v2/me/music',headers:{...s.headers(),'x-account-scope':'stale'}})).statusCode).toBe(409);
 expect(s.db.serialize()).toEqual(before);
});

it('keeps single-group schema 21 and its existing routes unchanged and blocks the unscoped composition on group schema 22',async()=>{
 const db=openDatabase(':memory:');fixture(db);const app=Fastify();registerOriginalGroupHttp(app,db);
 app.get('/api/v2/groups/:groupId/me/music',async()=>null);await app.ready();
 expect(originalGroupSource(db)).toBeUndefined();expect(app.hasRoute({method:'GET',url:'/api/v2/me/music'})).toBe(false);
 await app.close();db.close();
 const s=await setup();expect(()=>createApp({db:s.db,origin})).toThrow();
});

it('uses immutable source mapping for old reads and HEAD despite caller group hints',async()=>{
 const s=await setup();registerGroupBusiness(s.app,s.db,s.security,()=>time);await s.app.ready();
 const response=await s.app.inject({url:'/api/v2/music/entries',headers:{...s.headers(s.other),'x-group-id':s.other}});
 const scoped=await s.app.inject({url:'/api/v2/groups/'+original+'/music/entries',headers:s.headers()});
 expect(response.statusCode,response.body).toBe(200);expect(response.body).toBe(scoped.body);
 const head=await s.app.inject({method:'HEAD',url:'/api/v2/music/entries',headers:s.headers()});
 expect(head.statusCode,head.body).toBe(200);expect(head.body).toBe('');expect(head.headers['content-type']).toBe(response.headers['content-type']);
 expect(s.db.prepare('SELECT count(*) n FROM groups').get()).toEqual({n:2});
});

it('writes and replays the original URL without a group header while explicit groups retain their fence',async()=>{
 const s=await setup();registerGroupBusiness(s.app,s.db,s.security,()=>time);await s.app.ready();
 const key=randomUUID(),payload={profileId:null,musicEpoch:0,revision:0,selections:[{entryId:'main-0',level:3}]};
 const request={method:'PUT' as const,url:'/api/v2/me/music',headers:s.headers(undefined,key),payload};
 const result=await s.app.inject(request);expect(result.statusCode,result.body).toBe(200);
 const before=s.db.serialize(),repeat=await s.app.inject(request);expect(repeat.body).toBe(result.body);expect(s.db.serialize()).toEqual(before);
 expect(s.db.prepare('SELECT count(*) n FROM music_profiles WHERE group_id=?').get(s.other)).toEqual({n:0});
 expect((await s.app.inject({...request,url:'/api/v2/groups/'+s.other+'/me/music'})).statusCode).toBe(409);
 expect((await s.app.inject({...request,url:'/api/v2/groups/'+original+'/me/music',headers:s.headers(s.other,key)})).statusCode).toBe(409);
 for(const patch of [{cookie:''},{origin:'https://foreign.invalid'},{'x-account-scope':'wrong'},{'x-csrf-token':'wrong'}]){
  expect((await s.app.inject({...request,headers:{...request.headers,...patch}})).statusCode).toBeGreaterThanOrEqual(400);
 }
 changeGroupMemberships(s.db,requireGroupMember(s.db,original,'bob'),{members:[{userId:'alice',status:'suspended',role:'admin',revision:1}]},time);
 expect((await s.app.inject(request)).statusCode).toBe(404);
});

it('cannot substitute another group or database after an original request is bound',async()=>{
 const s=await setup(),request={headers:{'x-group-scope':s.headers(s.other)['x-group-scope']}} as unknown as FastifyRequest;
 bindOriginalGroupRequest(request,s.db,original);
 expect(groupWriteScopeMatches(s.db,request,accountScope('alice'),requireGroupMember(s.db,original,'alice'))).toBe(true);
 expect(groupWriteScopeMatches(s.db,request,accountScope('alice'),requireGroupMember(s.db,s.other,'alice'))).toBe(false);
 const otherDB=openDatabase(':memory:');try{expect(groupWriteScopeMatches(otherDB,request,accountScope('alice'),requireGroupMember(s.db,original,'alice'))).toBe(false);}finally{otherDB.close();}
 expect(()=>bindOriginalGroupRequest(request,s.db,s.other)).toThrow('already bound');
});

it('applies original body and 30-request limits once when the scoped route has lower limits',async()=>{
 const s=await setup();let executions=0;const routeHooks=new Map<string,number>();
 s.app.put('/api/v2/groups/:groupId/me/music',{bodyLimit:128,config:{rateLimit:{max:1,timeWindow:'1 minute'}},onRequest:async request=>{const id=String(request.headers['idempotency-key']);routeHooks.set(id,(routeHooks.get(id)??0)+1);}},async request=>{
  const {groupId}=request.params as {groupId:string};groupMemberWrite(s.db,s.security,request,groupId);executions++;
  return {id:'unit-profile',revision:0,selections:[],updatedAt:time.toISOString()};
 });
 // This valid synthetic response tests transport only; it writes no business data.
 await s.app.ready();
 for(let i=0;i<30;i++)expect((await s.app.inject({method:'PUT',url:'/api/v2/me/music',headers:s.headers(),payload:{padding:'x'.repeat(500)}})).statusCode).toBe(200);
 expect((await s.app.inject({method:'PUT',url:'/api/v2/me/music',headers:s.headers(),payload:{}})).statusCode).toBe(429);
 expect(executions).toBe(30);expect(routeHooks.size).toBe(31);
 for(const count of routeHooks.values())expect(count).toBe(1);
 expect((await s.app.inject({method:'PUT',url:'/api/v2/groups/'+original+'/me/music',headers:s.headers(original),payload:{}})).statusCode).toBe(200);
 expect((await s.app.inject({method:'PUT',url:'/api/v2/groups/'+original+'/me/music',headers:s.headers(original),payload:{}})).statusCode).toBe(429);
});

it('retains existing flat handlers and skips different response protocols',async()=>{
 const s=await setup();s.app.get('/api/v2/me/music',async()=>null);
 s.app.get('/api/v2/groups/:groupId/me/music',async()=>null);
 s.app.get('/api/v2/groups/:groupId/session',async()=>({}));await s.app.ready();
 expect((await s.app.inject('/api/v2/me/music')).body).toBe('null');
 expect(s.app.hasRoute({method:'GET',url:'/api/v2/session'})).toBe(false);
});


it('retains a privately bound original alias after the admission administrator check',async()=>{
 const s=await setup();let executions=0;
 s.app.addHook('onRequest',async request=>{
  if(request.url.split('?')[0]==='/api/v2/admin/bot/deliveries')bindOriginalGroupRequest(request,s.db,original);
 });
 s.app.get('/api/v2/groups/:groupId/admin/bot/deliveries',async request=>{
  const {groupId}=request.params as {groupId:string};
  expect(groupWriteScopeMatches(s.db,request,accountScope('alice'),requireGroupMember(s.db,groupId,'alice'))).toBe(true);
  executions++;return {entries:[],nextBefore:null,mode:'live' as const};
 });
 await s.app.ready();
 const result=await s.app.inject({url:'/api/v2/admin/bot/deliveries',headers:{...s.headers(s.other),'x-group-id':s.other}});
 expect(result.statusCode,result.body).toBe(200);expect(result.json()).toEqual({entries:[],nextBefore:null,mode:'live'});expect(executions).toBe(1);
});
