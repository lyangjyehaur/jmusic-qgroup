import Database from 'better-sqlite3';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {ActivityArrangementInput,ParticipationQuery,GroupPolicy} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityGrantGroup,requirePublicActivityGroup,changeGroupMemberships,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {participationFixture} from '../testsupport/participation-fixture';
import {createSecurity,accountScope} from './security';
import {createGroupActivity} from './group-activity-commands';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupParticipation,groupParticipationCollection,groupParticipationPeople,groupParticipationMemberKey} from './group-participation';
import {registerParticipation,legacyParticipationCollection,legacyParticipationPeople,legacyParticipationMemberKey} from './participation';
import {participationOverview} from './participation-model';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z');
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const snapshot=(db:DB,g=groupA)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(g)]);
async function setup(){
 const db=openDatabase(':memory:');fixture(db);participationFixture(db);const source=new Database(db.serialize());migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment);changeGroupMemberships(db,requireGroupMember(db,groupB,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},moment);
 const create=()=>createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'B 群活動',category:'其他',location:'B',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:8}),publish:true,confirm:true,acceptConditions:true},moment).id;
 const event=create();db.prepare("UPDATE events SET starts_at='2026-12-01T10:00:00Z',lifecycle='ended',formation_state='formed' WHERE group_id=? AND id=?").run(groupB,event);db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'b-bob',?,'alice','bob','活動保存姓名','self','confirmed',?,?),(?,'b-guest',?,'alice',NULL,'同行','manager','confirmed',?,?)").run(groupB,event,moment.toISOString(),moment.toISOString(),groupB,event,moment.toISOString(),moment.toISOString());
 const app=Fastify(),security=createSecurity(db,'https://participation.invalid',()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code,message:e.message});if(e instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:e instanceof Error?e.message:'unknown'});});registerGroupParticipation(app,db,security,()=>moment);await app.ready();cleanup.push(async()=>{await app.close();db.close();source.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 const base=(g=groupB)=>'/api/v2/groups/'+g;
 const overview=async(query='',g=groupB,auth:Record<string,string>=headers())=>{const r=await app.inject({url:base(g)+'/activities/participation'+query,headers:auth});expect(r.statusCode,r.body).toBe(200);return r.json();};
 const mine=async(query='',user='alice',g=groupB)=>{const r=await app.inject({url:base(g)+'/me/participation'+query,headers:headers(user)});expect(r.statusCode,r.body).toBe(200);return r.json();};
 return {db,source,app,groupB,event,create,headers,base,overview,mine,context:(g=groupB,user='alice')=>requireGroupMember(db,g,user)};
}
it('retains original participation filters, formation/attendance and personal projection through migration',async()=>{
 const s=await setup(),ctx=s.context(groupA);for(const raw of [{},{period:'2026-11'},{category:'聚餐'},{page:2}]){const q=ParticipationQuery.parse(raw),data=groupParticipationCollection(s.db,ctx,moment);expect(data).toEqual(legacyParticipationCollection(s.source,moment));expect(groupParticipationCollection(s.db,ctx,moment,true)).toEqual(legacyParticipationCollection(s.source,moment,'alice'));expect(participationOverview(data,q,groupParticipationPeople(s.db,ctx),legacyParticipationMemberKey)).toEqual(participationOverview(legacyParticipationCollection(s.source,moment),q,legacyParticipationPeople(s.source),legacyParticipationMemberKey));}
 expect(()=>legacyParticipationCollection(s.db,moment)).toThrow('schema 19');
});
it('scopes categories, periods, member totals and drilldowns before pagination and binds member keys to the group',async()=>{
 const s=await setup(),before=snapshot(s.db),b=await s.overview();expect(b).toMatchObject({activityCount:1,participationCount:3,memberCount:2,unclaimedCount:1,categories:['其他'],periods:['2026-12','2026']});const member=b.members.find((m:{id:string})=>m.id===groupParticipationMemberKey(s.groupB,'bob'));expect(member.count).toBe(1);
 const a=await s.overview('',groupA);expect(a.activityCount).toBeGreaterThan(b.activityCount);expect(a.members.some((m:{id:string})=>m.id===member.id)).toBe(false);
 const detail=await s.app.inject({url:s.base()+'/activities/participation/members/'+member.id,headers:s.headers()});expect(detail.statusCode,detail.body).toBe(200);expect(detail.json().records.map((r:{id:string})=>r.id)).toEqual([s.event]);
 expect((await s.app.inject({url:s.base(groupA)+'/activities/participation/members/'+member.id,headers:s.headers()})).statusCode).toBe(404);expect((await s.overview('?period=2026-11')).activityCount).toBe(0);expect((await s.overview('?category='+encodeURIComponent('聚餐'))).memberCount).toBe(0);expect((await s.overview('?page=2')).memberCount).toBe(2);expect((await s.overview('?page=2')).members).toEqual([]);expect(snapshot(s.db)).toEqual(before);
});
it('keeps personal attendance distinct from owner/manager roles, names and payment identity',async()=>{
 const s=await setup();expect((await s.mine()).count).toBe(1);expect((await s.mine('','bob')).count).toBe(1);s.db.prepare("UPDATE attendees SET user_id=NULL WHERE group_id=? AND event_id=? AND user_id='alice'").run(s.groupB,s.event);expect((await s.mine()).count).toBe(0);expect((await s.overview()).unclaimedCount).toBe(2);
 s.db.prepare("UPDATE attendees SET attendance='absent' WHERE group_id=? AND user_id='bob'").run(s.groupB);expect((await s.mine('','bob')).count).toBe(0);expect((await s.overview()).participationCount).toBe(2);
});
it('excludes invitations from aggregate views while retaining only currently accessible personal invitation records',async()=>{
 const s=await setup();s.db.prepare("UPDATE events SET visibility='invitation' WHERE group_id=? AND id=?").run(s.groupB,s.event);expect((await s.overview()).activityCount).toBe(0);expect((await s.mine()).count).toBe(1);expect((await s.mine('','bob')).count).toBe(0);
 s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(s.groupB,s.event,moment.toISOString());expect((await s.mine('','bob')).count).toBe(1);s.db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id='bob'").run(s.groupB,s.event);expect((await s.mine('','bob')).count).toBe(0);
});
it('uses group nickname changes and excludes erased accounts without altering other groups or equating names',async()=>{
 const s=await setup(),before=snapshot(s.db);s.db.prepare("UPDATE group_member_profiles SET nickname='同名',revision=revision+1 WHERE group_id=? AND user_id IN ('alice','bob')").run(s.groupB);const b=await s.overview();expect(b.members.filter((m:{name:string})=>m.name==='同名')).toHaveLength(2);expect((await s.mine()).name).toBe('同名');expect(snapshot(s.db)).toEqual(before);
 s.db.prepare("INSERT INTO privacy_requests VALUES('unit-erased','bob','shared_review',?,?,?)").run(moment.toISOString(),moment.toISOString(),'');expect((await s.overview()).members.some((m:{id:string})=>m.id===groupParticipationMemberKey(s.groupB,'bob'))).toBe(false);
});
it('requires current group membership or explicit public policy and never accepts activity-only grants for participation lists',async()=>{
 const s=await setup();expect((await s.app.inject({url:s.base()+'/activities/participation'})).statusCode).toBe(404);s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(GroupPolicy.parse({publicActivities:true})),s.groupB);expect((await s.overview('',s.groupB,{})).activityCount).toBe(1);
 expect(groupParticipationCollection(s.db,requirePublicActivityGroup(s.db,s.groupB),moment).events).toHaveLength(1);expect((await s.app.inject({url:s.base()+'/me/participation'})).statusCode).toBe(401);
 s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(GroupPolicy.parse({})),s.groupB);changeGroupMemberships(s.db,s.context(),{members:[{userId:'bob',role:'member',status:'left',revision:1}]},moment);s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(s.groupB,s.event,moment.toISOString());const grant=requireActivityGrantGroup(s.db,s.groupB,s.event,'bob');expect(()=>groupParticipationCollection(s.db,grant,moment)).toThrow();expect((await s.app.inject({url:s.base()+'/activities/participation',headers:s.headers('bob')})).statusCode).toBe(404);expect((await s.app.inject({url:s.base()+'/me/participation',headers:s.headers('bob')})).statusCode).toBe(404);
});
it('retains formation thresholds and rejects stale scopes, malformed filters and stopped group access',async()=>{
 const s=await setup(),before=snapshot(s.db);s.db.prepare("UPDATE events SET formation_state='pending',minimum_participants=4 WHERE group_id=? AND id=?").run(s.groupB,s.event);expect((await s.overview()).activityCount).toBe(0);s.db.prepare("UPDATE events SET actual_started_at='2026-12-01T10:00:00Z' WHERE group_id=? AND id=?").run(s.groupB,s.event);expect((await s.overview()).activityCount).toBe(1);
 for(const suffix of ['/activities/participation','/me/participation']){expect((await s.app.inject({url:s.base()+suffix,headers:{...s.headers(),'x-account-scope':'stale'}})).statusCode).toBe(409);expect((await s.app.inject({url:s.base()+suffix+'?userId=bob',headers:s.headers()})).statusCode).toBe(400);}
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(s.groupB);expect((await s.app.inject({url:s.base()+'/activities/participation',headers:s.headers()})).statusCode).toBe(404);expect(snapshot(s.db)).toEqual(before);
});

it('preserves exact original HTTP rankings and every retained member link while new groups keep distinct identifiers',async()=>{
 const s=await setup(),old=Fastify(),security=createSecurity(s.source,'https://participation.invalid',()=>moment,'unit-secret');
 await old.register(cookie);registerParticipation(old,s.source,security,()=>moment);await old.ready();cleanup.push(()=>old.close());
 const before=s.db.serialize();
 for(const query of ['', '?period=2026-11','?category='+encodeURIComponent('聚餐'),'?page=2']){
  const expected=await old.inject({url:'/api/v2/activities/participation'+query,headers:s.headers()}),actual=await s.app.inject({url:s.base(groupA)+'/activities/participation'+query,headers:s.headers()});
  expect(actual.statusCode).toBe(expected.statusCode);expect(actual.json()).toEqual(expected.json());
  for(const member of expected.json().members){
   const suffix='/activities/participation/members/'+member.id+query,original=await old.inject({url:'/api/v2'+suffix,headers:s.headers()}),retained=await s.app.inject({url:s.base(groupA)+suffix,headers:s.headers()});
   expect(retained.statusCode).toBe(original.statusCode);expect(retained.json()).toEqual(original.json());
   expect((await s.app.inject({url:s.base()+suffix,headers:s.headers()})).statusCode).toBe(404);
  }
 }
 expect(s.db.serialize()).toEqual(before);
});
