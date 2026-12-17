import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,updateGroupPolicy,changeGroupMemberships} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {registerGroupInbox} from './group-inbox';
import {registerGroupActivityHistory} from './group-activity-history';
import {registerHttpResponseValidation} from './http-responses';
import {registerInbox} from './inbox';
const a='g_'+'a'.repeat(32),origin='https://inbox.invalid',time=new Date('2026-12-06T08:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);db.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");
 for(let i=1;i<=103;i++)db.prepare("INSERT INTO notifications(id,user_id,event_id,kind,message,created_at) VALUES(?,'alice','listen','updated',?,'before')").run(9007199254740990n+BigInt(i),'通知'+i);
 db.prepare("INSERT INTO event_audit(event_id,version,actor_name,action,before_json,after_json,reason,created_at) VALUES('listen',1,'小青','event_updated','{}',?, '核對','before')").run(JSON.stringify({title:'歷史',token:'SECRET',user_id:'PRIVATE'}));
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});
 registerGroupInbox(app,db,security,()=>time);registerGroupActivityHistory(app,db,security);registerInbox(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 const write=(g=a,key=randomUUID())=>({...headers(),origin,'x-csrf-token':security.csrf({kind:'member',id:'alice',nickname:'alice',tokenHash:hash('fixture-alice'),scope:accountScope('alice')}),'x-group-scope':groupAuthorityScope(accountScope('alice'),requireGroupMember(db,g,'alice')),'idempotency-key':key});
 const get=(path:string,g=a,user='alice')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(user)});
 const post=(ids:string[],g=a,key=randomUUID(),patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/me/notifications/read',headers:{...write(g,key),...patch},payload:{ids}});
 return {db,app,b,get,post,write,headers};
}
it('isolates notification lists and lossless exclusive cursors and does not enumerate another account',async()=>{
 const s=await setup(),first=await s.get('me/notifications');expect(first.statusCode,first.body).toBe(200);expect(first.headers['cache-control']).toBe('no-store');expect(first.json()).toMatchObject({unreadCount:103,nextBefore:'9007199254740994'});expect(first.json().notifications).toHaveLength(100);
 const last=(await s.get('me/notifications?before='+first.json().nextBefore)).json();expect(last.notifications).toHaveLength(3);expect(last.nextBefore).toBeNull();expect((await s.get('me/notifications?before=0')).json().notifications).toEqual([]);
 expect((await s.get('me/notifications',s.b)).json()).toMatchObject({notifications:[],unreadCount:0});expect((await s.get('me/notifications',a,'bob')).json().notifications).toEqual([]);expect((await s.get('me/notifications',s.b,'bob')).statusCode).toBe(404);
 for(const cursor of ['-1','1e2','1.0','9999999999999999999'])expect((await s.get('me/notifications?before='+cursor)).statusCode).toBe(400);
});
it('uses same-group UUID receipts, ignores foreign notification IDs and rolls back failures',async()=>{
 const s=await setup(),id='9007199254741093',key=randomUUID();expect((await s.post([id],s.b,key)).statusCode).toBe(200);expect((await s.get('me/notifications/count')).json().unreadCount).toBe(103);
 expect((await s.post([id],a,key)).statusCode).toBe(200);expect((await s.get('me/notifications/count')).json().unreadCount).toBe(102);const frozen=s.db.prepare('SELECT * FROM notifications').all();expect((await s.post([id],a,key)).statusCode).toBe(200);expect(s.db.prepare('SELECT * FROM notifications').all()).toEqual(frozen);
 expect((await s.post(['9007199254741092'],a,key)).statusCode).toBe(409);expect((await s.get('me/operations/'+key)).json()).toEqual({committed:true});expect((await s.get('me/operations/'+randomUUID())).json()).toEqual({committed:false});expect((await s.get('admin/operations/'+key,a,'bob')).statusCode).toBe(403);
 s.db.exec("CREATE TRIGGER fail_read BEFORE UPDATE ON notifications BEGIN SELECT RAISE(ABORT,'unit read failure'); END");const failedKey=randomUUID();expect((await s.post(['9007199254741092'],a,failedKey)).statusCode).toBe(500);expect((await s.get('me/operations/'+failedKey)).json().committed).toBe(false);expect(s.db.prepare('SELECT * FROM notifications').all()).toEqual(frozen);
});
it('rechecks authority on replay and rejects bad scope, origin and revoked membership',async()=>{
 const s=await setup(),key=randomUUID();expect((await s.post([],s.b,key)).statusCode).toBe(200);
 for(const [patch,status] of [[{origin:'https://evil.invalid'},403],[{'x-account-scope':'wrong'},409],[{'x-group-scope':s.write(a)['x-group-scope']},409],[{'x-csrf-token':'wrong'},403]] as const)expect((await s.post([],s.b,randomUUID(),patch)).statusCode).toBe(status);
 const old=s.write(s.b,key);changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'alice',role:'admin',status:'suspended',revision:1}]},time);
 expect((await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/me/notifications/read',headers:old,payload:{ids:[]}})).statusCode).toBe(404);
 expect((await s.get('me/operations/'+key,s.b)).statusCode).toBe(404);
});
it('restricts audit history to same-group policy and resource and filters imported secrets',async()=>{
 const s=await setup(),response=await s.get('activities/listen/history');expect(response.statusCode,response.body).toBe(200);expect(response.json().entries[0].after).toEqual({title:'歷史'});expect(response.body).not.toMatch(/SECRET|PRIVATE/);
 expect((await s.get('activities/listen/history',s.b)).statusCode).toBe(404);expect((await s.app.inject({url:'/api/v2/groups/'+a+'/activities/listen/history'})).statusCode).toBe(200);
 updateGroupPolicy(s.db,requireGroupMember(s.db,a,'alice'),{revision:1,policy:{publicActivities:false}},time);expect((await s.app.inject({url:'/api/v2/groups/'+a+'/activities/listen/history'})).statusCode).toBe(404);
 expect((await s.get('activities/invite/history',a,'bob')).statusCode).toBe(404);
 expect((await s.get('me/todos?event=listen',s.b)).statusCode).toBe(404);expect((await s.get('me/todos',s.b)).json().todos).toEqual([]);
 for(const path of ['me/notifications','me/notifications/count','me/todos'])expect((await s.app.inject({url:'/api/v2/'+path,headers:s.headers()})).statusCode).toBe(500);
});
