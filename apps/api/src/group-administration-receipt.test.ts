import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,readGroupPolicy,changeGroupMemberships} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {registerGroups} from './groups';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
const groupId='g_'+'a'.repeat(32),origin='https://receipt.invalid',time=new Date('2026-12-07T00:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
 migrateGroupIsolation(db,{sourceId:'receipt-unit',groupId,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((e,_req,reply)=>e instanceof DomainError?reply.code(e.status).send({code:e.code,message:e.message}):e instanceof z.ZodError?reply.code(400).send({code:'INVALID_INPUT'}):reply.code(500).send({code:'INTERNAL_ERROR'}));
 registerGroups(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const headers=(group=groupId,user='alice')=>({cookie:'kanban_session=fixture-'+user,origin,'x-account-scope':accountScope(user),'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)}),'x-group-scope':groupAuthorityScope(accountScope(user),requireGroupMember(db,group,user))});
 const receipt=(payload:object,group=groupId,user='alice',patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+group+'/me/administration-receipt',headers:{...headers(group,user),...patch},payload});
 return {db,app,b,headers,receipt};
}
it('confirms an exact policy receipt under current membership after the old authority retires, without writes',async()=>{
 const s=await setup(),requestId=randomUUID(),old=s.headers(),input=readGroupPolicy(s.db,requireGroupMember(s.db,groupId,'alice'));input.policy.nameRegistrationAllowed=!input.policy.nameRegistrationAllowed;
 const write=await s.app.inject({method:'PUT',url:'/api/v2/groups/'+groupId+'/admin/policy',headers:{...old,'idempotency-key':requestId},payload:input});expect(write.statusCode,write.body).toBe(200);
 expect((await s.app.inject({method:'PUT',url:'/api/v2/groups/'+groupId+'/admin/policy',headers:{...old,'idempotency-key':requestId},payload:input})).statusCode).toBe(409);
 const snapshot=s.db.serialize(),query={requestId,operation:'policy',input};
 expect((await s.receipt(query)).json()).toEqual({committed:true});
 expect((await s.receipt({...query,requestId:randomUUID()})).json()).toEqual({committed:false});
 expect((await s.receipt({...query,input:{...input,policy:{...input.policy,nameRegistrationAllowed:!input.policy.nameRegistrationAllowed}}})).statusCode).toBe(409);
 expect((await s.receipt(query,s.b)).json()).toEqual({committed:false});expect((await s.receipt(query,groupId,'bob')).json()).toEqual({committed:false});
 expect(s.db.serialize()).toEqual(snapshot);
});
it('allows only a caller’s exact result after self-demotion and rejects revoked membership and stale boundaries',async()=>{
 const s=await setup(),requestId=randomUUID(),old=s.headers(),input={members:[{userId:'alice',role:'member',status:'active',revision:1}]};
 const result=await s.app.inject({method:'POST',url:'/api/v2/groups/'+groupId+'/admin/members',headers:{...old,'idempotency-key':requestId},payload:input});expect(result.statusCode,result.body).toBe(200);
 const query={requestId,operation:'members',input},snapshot=s.db.serialize();expect((await s.receipt(query)).json()).toEqual({committed:true});expect(s.db.serialize()).toEqual(snapshot);
 for(const [patch,status] of [[{'x-group-scope':old['x-group-scope']},409],[{origin:'https://evil.invalid'},403],[{'x-account-scope':'wrong'},409],[{'x-csrf-token':'wrong'},403]] as const)expect((await s.receipt(query,groupId,'alice',patch)).statusCode).toBe(status);
 const current=s.headers();changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'alice',role:'admin',status:'suspended',revision:1}]},time);
 expect((await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/me/administration-receipt',headers:current,payload:query})).statusCode).toBe(404);
});
