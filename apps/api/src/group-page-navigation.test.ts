import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,updateGroupPolicy,readGroupPolicy} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import type {Viewer} from '@qgroup/contracts';
import {fixture} from '../testsupport/fixture';
import {createSecurity,accountScope,hash} from './security';
import {registerGroups} from './groups';
import {registerGroupBusiness} from './group-business';
import {registerGroupActivityAccess} from './group-activity-access';
import {registerHttpResponseValidation} from './http-responses';
import {saveGroupProfile} from './group-music-repository';
import {createGroupClient} from '../../web/src/group-client';
import {readGroupPageBootstrap} from '../../web/src/group-page-bootstrap';
import {createGroupPageServices} from '../../web/src/group-page-http';
vi.mock('../../web/src/analytics',()=>({analyticsRequest:vi.fn()}));
const a='g_'+'a'.repeat(32),token='t'.repeat(32),time=new Date('2026-12-07T00:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
 db.prepare('INSERT INTO anime_entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run('a_source',null,'source','source','', '[]','','TV',null,'',null,'alice',0,time.toISOString());
 migrateGroupIsolation(db,{sourceId:'unit-navigation',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at,visibility,invite_token) VALUES(?,'private-b','alice','private','其他','here','2099-12-12T06:00:00Z','2099-12-11T06:00:00Z',12,'',?,'invitation',?)").run(b,time.toISOString(),token);
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-entry','B','main')").run(b);
 const profile=saveGroupProfile(db,requireGroupMember(db,b,'alice'),{profileId:null,musicEpoch:0,revision:0,selections:[{entryId:'b-entry',level:3}]},time);
 db.prepare("INSERT INTO music_shouts(group_id,id,profile_id,legacy_key,name,body,created_at,ordinal) VALUES(?,'b-shout',?,'','B','body',1,0)").run(b,profile.id);
 db.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('fixture-visitor'),'2099-01-01',time.toISOString());
 const app=Fastify(),security=createSecurity(db,'https://navigation.invalid',()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((error,_req,reply)=>error instanceof DomainError?reply.code(error.status).send({code:error.code,message:error.message}):error instanceof z.ZodError?reply.code(400).send({code:'INVALID_INPUT'}):reply.code(500).send({code:'INTERNAL_ERROR'}));
 registerGroups(app,db,security,()=>time);registerGroupBusiness(app,db,security,()=>time);registerGroupActivityAccess(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const viewer=(user?:string):Viewer=>({authenticated:!!user,...user?{nickname:user,administrator:true,musicEpoch:0,qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}}:{},scope:user?accountScope(user):hash('kanban-visitor-v1:'+hash('fixture-visitor')),csrf:'csrf',qqEnabled:false,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false}) as Viewer;
 const send=(user?:string):typeof fetch=>async(url,init)=>{const headers=Object.fromEntries(new Headers(init?.headers));headers.cookie='kanban_session=fixture-'+(user??'visitor');const r=await app.inject({url:String(url),method:(init?.method??'GET') as 'GET',headers,payload:init?.body as string|undefined});return new Response(r.body,{status:r.statusCode,headers:r.headers as HeadersInit});};
 const read=async(path:string,user?:string)=>{const account=viewer(user),client=createGroupClient({groupId:b,account,fetch:send(user)});try{return await readGroupPageBootstrap(client,account,path);}finally{client.close();}};
 const policy=(groupId:string,change:object)=>{const context=requireGroupMember(db,groupId,'alice'),current=readGroupPolicy(db,context);updateGroupPolicy(db,context,{...current,policy:{...current.policy,...change}},time);};
 return {db,app,b,profile,viewer,send,read,policy};
}
it('preserves anonymous invitation access and captures its distinct authority for members and nonmembers',async()=>{
 const s=await setup(),path='/activities/private-b/access/'+token;
 const guest=await s.read(path);expect(guest).toMatchObject({mode:'invitation',entryKey:path,session:undefined,authorityScope:undefined});
 const member=await s.read(path,'alice');expect(member.session?.group.id).toBe(s.b);expect(member.authorityScope).not.toBe(member.session?.scope);
 const recipient=await s.read(path,'bob');expect(recipient.session).toBeUndefined();expect(recipient.authorityScope).toMatch(/^[a-f0-9]{64}$/);
 const account=s.viewer('bob'),page=createGroupPageServices({groupId:s.b,account,bootstrap:recipient,fetch:s.send('bob'),refresh:async()=>({account,bootstrap:await s.read(path,'bob')})});
 expect(page.viewer).toMatchObject({administrator:false,musicAccess:{enabled:false}});await expect(page.http.requestContract('GET /api/v2/me/music',{})).rejects.toMatchObject({status:404});page.close();
});
it('opens public activities without granting membership and denies private details and disabled public access',async()=>{
 const s=await setup();s.db.prepare("UPDATE events SET visibility='public' WHERE group_id=? AND id='private-b'").run(s.b);s.policy(s.b,{publicActivities:true});
 const bootstrap=await s.read('/activities/private-b');expect(bootstrap.mode).toBe('public');expect(bootstrap.session).toBeUndefined();expect(bootstrap.authorityScope).toBeUndefined();
 const account=s.viewer(),page=createGroupPageServices({groupId:s.b,account,bootstrap,fetch:s.send(),refresh:async()=>({account,bootstrap:await s.read('/activities/private-b')})});
 expect(page.viewer).toMatchObject({authenticated:false,musicAccess:{enabled:false}});expect(await page.http.requestContract('GET /api/v2/activities/:id',{params:{id:'private-b'}})).toMatchObject({id:'private-b'});
 s.policy(s.b,{publicActivities:false});await expect(s.read('/activities/private-b')).rejects.toMatchObject({status:404});await expect(s.read('/me/music')).rejects.toMatchObject({status:404});page.close();
});
it('captures a resource grant for only its activity and retires it when refreshed authority changes',async()=>{
 const s=await setup();s.db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(s.b,'private-b','bob',time.toISOString());
 const bootstrap=await s.read('/activities/private-b','bob');expect(bootstrap).toMatchObject({mode:'resource'});expect(bootstrap.session).toBeUndefined();
 const account=s.viewer('bob'),page=createGroupPageServices({groupId:s.b,account,bootstrap,fetch:s.send('bob'),refresh:async()=>({account,bootstrap:{...bootstrap,authorityScope:'c'.repeat(64)}})});
 await expect(page.http.requestContract('GET /api/v2/session',{})).rejects.toBeInstanceOf(Error);expect(page.isActive()).toBe(false);await expect(page.http.requestContract('GET /api/v2/activities/:id',{params:{id:'private-b'}})).rejects.toBeInstanceOf(Error);
});
it('locates music resources by ownership and current group qualifications without modifying business data',async()=>{
 const s=await setup(),before=s.db.serialize(),headers={cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')};
 for(const [kind,id,path] of [['profile',s.profile.id,'/people/'],['entry','b-entry','/music/entries/'],['shout','b-shout','/people/shouts/']]){
  const r=await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams({kind:kind!,id:id!}),headers});expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({groupId:s.b,path:'/g/'+s.b+path+id});
  const denied=await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams({kind:kind!,id:id!}),headers:{cookie:'kanban_session=fixture-bob','x-account-scope':accountScope('bob')}}),missing=await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams({kind:kind!,id:'missing'}),headers});expect(denied.statusCode).toBe(404);expect(denied.json()).toEqual(missing.json());
 }
 expect(s.db.serialize()).toEqual(before);
});
it('uses explicit public term and anime policies and refuses erased profiles',async()=>{
 const s=await setup();s.policy(s.b,{publicMusicCatalog:true});s.policy(a,{publicAnimeCatalog:true,musicAccessRequired:true});
 for(const [kind,id,group] of [['entry','b-entry',s.b],['anime','a_source',a]]){const r=await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams({kind:kind!,id:id!})});expect(r.statusCode,r.body).toBe(200);expect(r.json().groupId).toBe(group);}
 s.db.prepare('UPDATE music_profiles SET erased_at=?,user_id=NULL WHERE group_id=? AND id=?').run(time.toISOString(),s.b,s.profile.id);
 const denied=await s.app.inject({url:'/api/v2/navigation/resource?kind=profile&id='+s.profile.id,headers:{cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')}});expect(denied.statusCode).toBe(404);
});
it('resolves old profile aliases only to a unique authorized group and never chooses a preference',async()=>{
 const s=await setup(),alias='1122334455';
 s.db.prepare("INSERT INTO music_legacy_profiles VALUES(?,?,?,'Alias',0,'','', '{}','[]','legacy')").run(s.b,s.profile.id,alias);
 const request=()=>s.app.inject({url:'/api/v2/navigation/resource?kind=profile&id='+alias,headers:{cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')}});
 const first=await request();expect(first.statusCode,first.body).toBe(200);expect(first.json()).toEqual({groupId:s.b,path:'/g/'+s.b+'/people/'+s.profile.id});
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'a-entry','A','main')").run(a);
 const profile=saveGroupProfile(s.db,requireGroupMember(s.db,a,'alice'),{profileId:null,musicEpoch:0,revision:0,selections:[{entryId:'a-entry',level:3}]},time);
 s.db.prepare("INSERT INTO music_legacy_profiles VALUES(?,?,?,'Alias',0,'','', '{}','[]','legacy')").run(a,profile.id,alias);
 const before=s.db.serialize();expect((await request()).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(a);
 expect((await request()).json()).toEqual(first.json());
});
