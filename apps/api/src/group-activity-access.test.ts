import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityGrantGroup,requireActivityInvitationGroup,withGroupTransaction,listAccountGroups,updateGroupPolicy} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {createSecurity,accountScope,hash} from './security';
import {registerGroupActivityAccess} from './group-activity-access';
import {registerGroupBusiness} from './group-business';
import {registerGroupActivityDrafts} from './group-activity-drafts';
import {registerHttpResponseValidation} from './http-responses';
import {readGroupActivityResult} from './group-activity-results';
import {storedArrangement,eventRow} from './activity-arrangements';
const a='g_'+'a'.repeat(32),token='a'.repeat(32),time=new Date('2026-12-06T08:00:00.000Z'),origin='https://access.invalid',cleanup:(()=>Promise<unknown>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();const oldCopy=storedArrangement(eventRow(db,'listen')!);
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at,visibility,invite_token) VALUES(?,'private-b','alice','B private','其他','B place','2099-12-12T06:00:00Z','2099-12-11T06:00:00Z',12,'private B body','unit','invitation',?)").run(b,token);
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((error,_req,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupActivityAccess(app,db,security,()=>time);registerGroupBusiness(app,db,security,()=>time);registerGroupActivityDrafts(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const headers=(user='bob')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)}),base='/api/v2/groups/'+b+'/activities/private-b',preview=()=>app.inject({url:base+'/access/'+token,headers:headers()}),write=async(key=randomUUID(),input?:object,extra?:Record<string,string>)=>{const p=await preview(),member={kind:'member' as const,id:'bob',nickname:'Bob',tokenHash:hash('fixture-bob'),scope:accountScope('bob')};return app.inject({method:'POST',url:base+'/access/'+token+'/accept',headers:{...headers(),origin,'x-csrf-token':security.csrf(member),'x-group-scope':p.json().scope??'0'.repeat(64),'idempotency-key':key,...extra},payload:input??{revision:p.json().revision??0,confirm:true}});};
 return {db,app,security,b,base,headers,preview,write,oldCopy,snapshot:()=>groupOwnedTables.map(table=>[table,db.prepare('SELECT * FROM '+table+' WHERE group_id=? ORDER BY rowid').all(a)])};
}
it('previews only the token resource and grants that activity without group membership, other resources or administration',async()=>{
 const s=await setup(),before=s.snapshot(),list=listAccountGroups(s.db,'bob');const anonymous=await s.app.inject({url:s.base+'/access/'+token});expect(anonymous.statusCode,anonymous.body).toBe(200);expect(anonymous.json()).toEqual({id:'private-b',title:'B private',revision:0,scope:null});expect(anonymous.body).not.toMatch(/private B body|B place/);expect(anonymous.headers['cache-control']).toBe('no-store');
 expect((await s.app.inject({url:s.base,headers:s.headers()})).statusCode).toBe(404);const result=await s.write();expect(result.statusCode,result.body).toBe(200);expect(result.json()).toEqual({id:'private-b',granted:true});expect((await s.app.inject({url:s.base,headers:s.headers()})).statusCode).toBe(200);expect(()=>requireGroupMember(s.db,s.b,'bob')).toThrow();expect(listAccountGroups(s.db,'bob')).toEqual(list);expect((await s.app.inject({url:'/api/v2/groups/'+s.b+'/activities',headers:s.headers()})).statusCode).toBe(404);expect((await s.app.inject({url:s.base+'/copy-source',headers:s.headers()})).statusCode).toBe(404);expect((await s.app.inject({url:s.base+'/share',headers:s.headers()})).statusCode).toBe(403);expect(s.snapshot()).toEqual(before);
});
it('replays and recovers only the accepted receipt using current resource access, without a second grant or write',async()=>{
 const s=await setup(),p=(await s.preview()).json(),member={kind:'member' as const,id:'bob',nickname:'Bob',tokenHash:hash('fixture-bob'),scope:accountScope('bob')},key=randomUUID(),headers={...s.headers(),origin,'x-csrf-token':s.security.csrf(member),'x-group-scope':p.scope,'idempotency-key':key},payload={revision:p.revision,confirm:true};const request={method:'POST' as const,url:s.base+'/access/'+token+'/accept',headers,payload},first=await s.app.inject(request);expect(first.statusCode,first.body).toBe(200);const before=s.db.serialize(),again=await s.app.inject(request);expect(again.statusCode,again.body).toBe(200);expect(again.json()).toEqual(first.json());expect(s.db.serialize()).toEqual(before);const context=requireActivityGrantGroup(s.db,s.b,'private-b','bob');expect(readGroupActivityResult(s.db,context,key)).toEqual({id:'private-b',revision:0,removed:false});expect((await s.app.inject({...request,payload:{revision:1,confirm:true}})).statusCode).toBe(409);
 s.db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id='private-b' AND user_id='bob'").run(s.b);expect((await s.app.inject(request)).statusCode).toBe(404);expect(s.db.prepare("SELECT 1 FROM event_access WHERE group_id=? AND event_id='private-b' AND user_id='bob'").get(s.b)).toBeUndefined();
});
it('uses canonical group share paths and preserves original copy arrangements, with new dates and notification consent omitted',async()=>{
 const s=await setup(),shared=await s.app.inject({url:s.base+'/share',headers:s.headers('alice')});expect(shared.statusCode,shared.body).toBe(200);expect(shared.json()).toEqual({id:'private-b',path:'/g/'+s.b+'/activities/private-b/access/'+token,invitation:true});const original=await s.app.inject({url:'/api/v2/groups/'+a+'/activities/listen/copy-source',headers:s.headers('alice')});expect(original.statusCode,original.body).toBe(200);const {startsAt,deadline,withdrawalDeadline,botEnabled,joinOwner,...values}=s.oldCopy;expect(original.json()).toEqual({id:'listen',values});expect(Object.keys(original.json().values)).not.toContain('botEnabled');
});
it.each(['group','token','draft','deleted','disabled','scope','csrf','revision','confirmation'])('rejects %s without granting any access',async kind=>{
 const s=await setup();if(kind==='group'){expect((await s.app.inject({url:'/api/v2/groups/'+a+'/activities/private-b/access/'+token,headers:s.headers()})).statusCode).toBe(404);return;}if(kind==='token'){expect((await s.app.inject({url:s.base+'/access/'+'b'.repeat(32),headers:s.headers()})).statusCode).toBe(404);return;}if(kind==='draft')s.db.exec("UPDATE events SET lifecycle='draft' WHERE id='private-b'");if(kind==='deleted')s.db.exec("UPDATE events SET status='deleted' WHERE id='private-b'");if(kind==='disabled')s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(s.b);
 const response=await s.write(undefined,kind==='revision'?{revision:99,confirm:true}:kind==='confirmation'?{revision:0,confirm:false}:undefined,kind==='scope'?{'x-group-scope':'0'.repeat(64)}:kind==='csrf'?{'x-csrf-token':'wrong'}:undefined);expect(response.statusCode).toBe(kind==='scope'||kind==='revision'?409:kind==='csrf'?403:kind==='confirmation'?400:404);expect(s.db.prepare("SELECT 1 FROM event_access WHERE group_id=? AND event_id='private-b' AND user_id='bob'").get(s.b)).toBeUndefined();
});
it('invalidates a captured token authority after rotation and restoration, while changes in another group preserve it',async()=>{
 const s=await setup(),context=requireActivityInvitationGroup(s.db,s.b,'private-b',token,'access_accept','bob',()=>time);s.db.prepare("UPDATE events SET title='A title' WHERE group_id=? AND id='listen'").run(a);expect(()=>withGroupTransaction(s.db,context,()=>null)).not.toThrow();s.db.exec("UPDATE events SET invite_token='"+'b'.repeat(32)+"' WHERE id='private-b'");s.db.prepare("UPDATE events SET invite_token=? WHERE id='private-b'").run(token);expect(()=>withGroupTransaction(s.db,context,()=>null)).toThrow('群資格或設定已變更');
});
it('keeps access-token acceptance independent from the group music gate, then enforces the resource policy on business reads',async()=>{
 const s=await setup(),admin=requireGroupMember(s.db,s.b,'alice');const current=s.db.prepare('SELECT policy_json,revision FROM group_settings WHERE group_id=?').get(s.b) as {policy_json:string;revision:number};updateGroupPolicy(s.db,admin,{policy:{...JSON.parse(current.policy_json),musicAccessRequired:true,resourceActivityMusicRequired:true},revision:current.revision},time);const accepted=await s.write();expect(accepted.statusCode,accepted.body).toBe(200);expect((await s.app.inject({url:s.base,headers:s.headers()})).statusCode).toBe(403);expect((await s.preview()).statusCode).toBe(200);
});
it('rolls back the grant and receipt together if required access evidence cannot be recorded',async()=>{
 const s=await setup();s.db.exec("CREATE TRIGGER reject_access BEFORE INSERT ON group_activity_authority_operations WHEN NEW.protocol='access' BEGIN SELECT RAISE(ABORT,'fixture'); END");const before=s.db.serialize(),result=await s.write();expect(result.statusCode).toBe(500);expect(s.db.prepare("SELECT 1 FROM event_access WHERE group_id=? AND event_id='private-b' AND user_id='bob'").get(s.b)).toBeUndefined();expect(s.db.prepare("SELECT 1 FROM group_request_results WHERE group_id=? AND user_id='bob'").get(s.b)).toBeUndefined();expect(s.db.serialize()).toEqual(before);
});

it('locates old access links for anonymous or scoped accounts without granting general access, even with the music gate',async()=>{
 const s=await setup(),admin=requireGroupMember(s.db,s.b,'alice');
 const policy=s.db.prepare('SELECT policy_json,revision FROM group_settings WHERE group_id=?').get(s.b) as {policy_json:string;revision:number};
 updateGroupPolicy(s.db,admin,{policy:{...JSON.parse(policy.policy_json),musicAccessRequired:true,resourceActivityMusicRequired:true},revision:policy.revision},time);
 const before=s.db.serialize(),url='/api/v2/navigation/resource?'+new URLSearchParams({kind:'activity',id:'private-b',purpose:'access_accept',token});
 for(const headers of [undefined,s.headers()]){
  const located=await s.app.inject({url,headers});
  expect(located.statusCode,located.body).toBe(200);
  expect(located.json()).toEqual({groupId:s.b,path:'/g/'+s.b+'/activities/private-b/access/'+token});
  expect(located.headers['cache-control']).toBe('no-store');
 }
 expect(s.db.serialize()).toEqual(before);
 expect((await s.app.inject({url:s.base,headers:s.headers()})).statusCode).toBe(404);
 expect(()=>requireGroupMember(s.db,s.b,'bob')).toThrow();
 expect((await s.app.inject({url,headers:{...s.headers(),'x-account-scope':accountScope('alice')}})).statusCode).toBe(409);
});

it.each(['token','resource','purpose','disabled','deleted','draft'])('normalizes unavailable %s old token links to the same missing result',async kind=>{
 const s=await setup(),query={kind:'activity',id:'private-b',purpose:'access_accept',token};
 if(kind==='token')query.token='b'.repeat(32);
 if(kind==='resource')query.id='listen';
 if(kind==='purpose')query.purpose='roster_accept';
 if(kind==='disabled')s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(s.b);
 if(kind==='deleted')s.db.exec("UPDATE events SET status='deleted' WHERE id='private-b'");
 if(kind==='draft')s.db.exec("UPDATE events SET lifecycle='draft' WHERE id='private-b'");
 const actual=await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams(query)});
 const missing=await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams({...query,id:'missing'})});
 expect(actual.statusCode).toBe(404);expect(actual.json()).toEqual(missing.json());
});

it.each([
 {kind:'activity',id:'private-b',purpose:'access_accept'},
 {kind:'activity',id:'private-b',token},
 {kind:'poll',id:'private-b',purpose:'access_accept',token},
 {kind:'activity',id:'private-b',purpose:'unknown',token},
])('rejects incomplete or non-activity token locators',async query=>{
 const s=await setup();
 expect((await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams(query as Record<string,string>)})).statusCode).toBe(400);
});
