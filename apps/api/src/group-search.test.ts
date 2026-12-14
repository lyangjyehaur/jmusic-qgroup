import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships,updateGroupPolicy,readGroupPolicy} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {GroupPolicy} from '@qgroup/contracts';
import {fixture} from '../testsupport/fixture';
import {createSecurity,accountScope,hash} from './security';
import {registerGroupSearch} from './group-search';
import {registerHttpResponseValidation} from './http-responses';
const a='g_'+'a'.repeat(32),origin='https://search.invalid',time=new Date('2026-12-06T08:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{vi.restoreAllMocks();for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);db.prepare("UPDATE events SET title='Needle '||id").run();
 for(const user of ['alice','bob']){db.prepare("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,'unit')").run('profile-'+user,user);db.prepare("INSERT INTO music_profile_fields VALUES(?,?,'PRIVATE_NOTE',0,'PRIVATE_GENDER',0,1,'unit')").run('profile-'+user,'Needle '+user);db.prepare("INSERT INTO music_profile_contacts VALUES(?,?,'self_reported',1,'unit')").run('profile-'+user,user==='alice'?'130002':'130001');db.prepare("INSERT INTO music_selections VALUES(?,'sub-0',3,0)").run('profile-'+user);}
 db.prepare("INSERT INTO music_entries VALUES('term-a','Needle term A','sub')").run();
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'unit',time).id;
 db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at) VALUES(?,'event-b','alice','Needle B','其他','','2099-12-12T06:00:00Z','2099-12-11T06:00:00Z',12,'',?)").run(b,time.toISOString());
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'term-b','Needle term B','sub')").run(b);
 db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,'profile-b','alice',1,'unit')").run(b);db.prepare("INSERT INTO music_profile_fields VALUES(?,'profile-b','Needle B member','PRIVATE_B',0,'',0,1,'unit')").run(b);db.prepare("INSERT INTO music_selections VALUES(?,'profile-b','term-b',3,0)").run(b);
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((error,_req,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupSearch(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const visitorToken='synthetic-visitor',tokenHash=hash(visitorToken);db.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(tokenHash,'2099-01-01',time.toISOString());
 const headers=(user='alice')=>user==='visitor'?{cookie:'kanban_session='+visitorToken,'x-account-scope':hash('kanban-visitor-v1:'+tokenHash)}:{cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)};
 const search=(g=a,user='alice',query='q=Needle',patch:object={})=>app.inject({url:'/api/v2/groups/'+g+'/search?'+query,headers:{...headers(user),...patch}});
 const policy=(g:string,policy:Partial<z.infer<typeof GroupPolicy>>)=>{const c=requireGroupMember(db,g,'alice');updateGroupPolicy(db,c,{revision:readGroupPolicy(db,c).revision,policy},time);};
 return {db,b,app,headers,search,policy};
}
it('separates same-account activity, catalog, member results and counts across groups without writes',async()=>{
 const s=await setup(),before=s.db.serialize(),ra=await s.search(),rb=await s.search(s.b);expect(ra.statusCode,ra.body).toBe(200);expect(rb.statusCode,rb.body).toBe(200);
 expect(ra.json().activities.items.map((v:{id:string})=>v.id).sort()).toEqual(['draft','invite','karaoke','listen','past']);expect(rb.json().activities.items.map((v:{id:string})=>v.id)).toEqual(['event-b']);
 expect(ra.json().music.items.map((v:{id:string})=>v.id)).toEqual(['term-a']);expect(rb.json().music.items.map((v:{id:string})=>v.id)).toEqual(['term-b']);expect(ra.json().people.total).toBe(2);expect(rb.json().people.items).toEqual([{id:'profile-b',name:'Needle B member'}]);
 expect(ra.headers['cache-control']).toBe('no-store');expect(ra.body+rb.body).not.toMatch(/PRIVATE_|contact|gender|note|user_id|token_hash/);expect(s.db.serialize()).toEqual(before);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('resolves public activity and catalog policies independently and never reveals member names to visitors',async()=>{
 const s=await setup();expect((await s.search(s.b,'visitor')).statusCode).toBe(404);
 s.policy(s.b,{publicActivities:true,publicMusicCatalog:false});let r=await s.search(s.b,'visitor');expect(r.statusCode,r.body).toBe(200);expect(r.json().activities.total).toBe(1);expect(r.json().music.total).toBe(0);expect(r.json().people).toEqual({access:'login_required',items:[],total:0,hasMore:false});
 s.policy(s.b,{publicActivities:false,publicMusicCatalog:true});r=await s.search(s.b,'visitor');expect(r.json().activities.total).toBe(0);expect(r.json().music.total).toBe(1);expect(r.json().people.total).toBe(0);
 expect((await s.app.inject({url:'/api/v2/groups/'+s.b+'/search?q=Needle'})).statusCode).toBe(401);
});
it('does not query member names before this group music qualification, preserving catalog access',async()=>{
 const s=await setup();s.policy(s.b,{musicAccessRequired:true});s.db.prepare('DELETE FROM music_selections WHERE group_id=?').run(s.b);
 const prepare=vi.spyOn(s.db,'prepare'),r=await s.search(s.b);expect(r.statusCode,r.body).toBe(200);expect(r.json().people.access).toBe('music_required');expect(r.json().people.total).toBe(0);expect(r.json().activities.total).toBe(0);expect(r.json().music.total).toBe(1);
 expect(prepare.mock.calls.some(([sql])=>sql.includes('AS name FROM music_profiles p'))).toBe(false);expect((await s.search()).json().people.access).toBe('ready');
});
it('resource invitations do not permit enumeration, and current grants and roles control private search visibility',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO event_access VALUES(?,'event-b','bob','unit')").run(s.b);expect((await s.search(s.b,'bob')).statusCode).toBe(404);
 expect((await s.search(a,'bob')).json().activities.total).toBe(3);s.db.prepare("INSERT INTO event_access VALUES(?,'invite','bob','unit')").run(a);s.db.prepare("INSERT INTO event_roles VALUES(?,'draft-bob','draft','bob','[\"schedule\"]','unit')").run(a);
 expect((await s.search(a,'bob')).json().activities.total).toBe(5);s.db.prepare("DELETE FROM event_access WHERE group_id=? AND user_id='bob'").run(a);s.db.prepare("DELETE FROM event_roles WHERE group_id=? AND user_id='bob'").run(a);expect((await s.search(a,'bob')).json().activities.total).toBe(3);
 s.policy(s.b,{publicActivities:true});expect((await s.search(s.b,'bob')).json().activities.total).toBe(1);expect((await s.search(s.b,'bob')).json().people).toEqual({access:'group_required',items:[],total:0,hasMore:false});
});
it('excludes private fields, profile identifiers, erased and retired identities',async()=>{
 const s=await setup();for(const q of ['PRIVATE_NOTE','PRIVATE_GENDER','130001','profile-bob','fixture-bob']){const r=await s.search(a,'alice',new URLSearchParams({q}).toString());expect(r.json().people.items).toEqual([]);}
 s.db.prepare("UPDATE music_profile_fields SET name='Current member' WHERE group_id=? AND profile_id='profile-bob'").run(a);expect((await s.search(a,'alice','q=Current')).json().people.total).toBe(1);
 s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'profile_retirement',0,'{\"profileId\":\"profile-bob\"}')").run(a);expect((await s.search(a,'alice','q=Current')).json().people.total).toBe(0);
 s.db.prepare("UPDATE music_profiles SET user_id=NULL,erased_at='unit' WHERE group_id=? AND id='profile-bob'").run(a);expect((await s.search(a,'alice','q=Current')).json().people.total).toBe(0);
});
it('rejects stale accounts and group revocation and reports storage failures instead of empty results',async()=>{
 const s=await setup();expect((await s.search(a,'alice','q=Needle',{'x-account-scope':accountScope('bob')})).statusCode).toBe(409);
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'alice',role:'admin',status:'suspended',revision:1}]},time);expect((await s.search(s.b)).statusCode).toBe(404);
 s.db.prepare("INSERT INTO event_roles VALUES(?,'broken-role','draft','bob','broken','unit')").run(a);const before=s.db.serialize();expect((await s.search(a,'bob')).statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);
 s.db.prepare("DELETE FROM browser_sessions WHERE user_id='alice'").run();expect((await s.search()).statusCode).toBe(401);
});
it('paginates only the requested group and preserves alias normalization and strict query bounds',async()=>{
 const s=await setup();for(let i=0;i<23;i++)s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,'sub')").run(s.b,'paged-'+i.toString().padStart(2,'0'),'Paged '+i.toString().padStart(2,'0'));
 const ids:string[]=[];for(let p=1;p<=3;p++){const r=await s.search(s.b,'alice','q=Paged&group=music&page='+p);expect(r.statusCode,r.body).toBe(200);expect(r.json().music.total).toBe(23);expect(r.json().music.hasMore).toBe(p<3);ids.push(...r.json().music.items.map((v:{id:string})=>v.id));}expect(new Set(ids).size).toBe(23);expect((await s.search(a,'alice','q=Paged')).json().music.total).toBe(0);
 expect((await s.search(a,'alice','q=%EF%BD%99%EF%BD%92%EF%BD%93%EF%BD%8B')).json().music.items.map((v:{id:string})=>v.id)).toEqual(['sub-1']);
 for(const q of ['q=','q=a&q=b','q=x&group=unknown','q=x&page=2','q=x&group=music&page=0','q=x&private=1'])expect((await s.search(a,'alice',q)).statusCode).toBe(400);
});
