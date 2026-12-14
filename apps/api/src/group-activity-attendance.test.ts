import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, changeGroupMemberships, type DB } from '@qgroup/database';
import { AddOnsite, ChangeAttendance, ActivityArrangementInput } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupActivityAttendance } from './group-activity-attendance-routes';
import { registerGroupActivityDrafts } from './group-activity-drafts';
import { registerActivityAttendance, activityAttendanceCommands } from './activity-attendance';
import { groupActivityAttendance, addGroupOnsite, changeGroupAttendance } from './group-activity-attendance';
import { createGroupActivity } from './group-activity-commands';
import { changeGroupActivityLifecycle } from './group-activity-lifecycle';
import { eventRow } from './activity-arrangements';
import { readGroupActivityResult } from './group-activity-results';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://attendance.invalid';
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(table=>[table,db.prepare('SELECT * FROM "'+table+'" WHERE group_id=?').all(groupId)]);
async function appFor(db:DB,grouped=true){
  const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
  app.setErrorHandler((error,_request,reply)=>{
    if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});
    if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});
  });
  if(grouped){registerGroupActivityAttendance(app,db,security,()=>moment);registerGroupActivityDrafts(app,db,security,()=>moment);}
  else registerActivityAttendance(app,db,security,()=>moment);
  await app.ready();cleanup.push(async()=>{await app.close();});
  const headers=(userId='alice')=>({cookie:'kanban_session=fixture-'+userId,'x-account-scope':accountScope(userId)});
  const writeHeaders=(groupId:string,userId='alice')=>{
    const user={kind:'member' as const,id:userId,nickname:userId,tokenHash:hash('fixture-'+userId),scope:accountScope(userId)};
    return {...headers(userId),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,groupId,userId)),'idempotency-key':randomUUID()};
  };
  return {app,headers,writeHeaders};
}
async function setup(){
  const db=openDatabase(':memory:');fixture(db);cleanup.push(async()=>{db.close();});
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
  changeGroupMemberships(db,requireGroupAdmin(db,b,'alice'),{members:[{userId:'bob',role:'admin',status:'active',revision:0}]},moment);
  const context=requireGroupMember(db,b,'alice'),activity=createGroupActivity(db,context,{values:ActivityArrangementInput.parse({title:'出席活動',category:'其他',location:'地點',
    startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:1}),publish:true,confirm:true,acceptConditions:true},moment);
  const started=changeGroupActivityLifecycle(db,context,activity.id,{revision:activity.revision,action:'start',reason:'',confirm:true},moment);
  const harness=await appFor(db),base='/api/v2/groups/'+b+'/activities/'+activity.id;
  return {db,b,context,id:activity.id,revision:started.revision,base,...harness};
}

it('matches original attendance states, onsite recording and observation using the same event data',async()=>{
  const source=openDatabase(':memory:'),db=openDatabase(':memory:');fixture(source);fixture(db);cleanup.push(async()=>{source.close();db.close();});
  for(const conn of [source,db])conn.exec(`UPDATE events SET lifecycle='ongoing',actual_started_at='2026-12-06T07:00:00+00:00' WHERE id='listen';
    INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party','listen','alice','individual','before');
    INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,payer_kind,status,created_at,updated_at)
      VALUES('person','listen','alice','alice','party','小青','self','confirmed','before','before');`);
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const old=await appFor(source,false),context=requireGroupMember(db,groupA,'alice'),user={id:'alice',nickname:'小青'},commands=activityAttendanceCommands(source,()=>moment);
  const compare=async()=>{
    const legacy=(await old.app.inject({url:'/api/v2/activities/listen/attendance',headers:old.headers()})).json();
    const grouped=groupActivityAttendance(db,context,'listen',moment);
    const normalize=(value:typeof grouped)=>({...value,people:value.people.map(({id:_id,...person})=>person)});
    expect(normalize(grouped)).toEqual(normalize(legacy));
  };
  await compare();
  const onsite=AddOnsite.parse({revision:eventRow(source,'listen')!.revision,conditionsVersion:1,people:[{isSelf:false,name:'同行',payerKind:'manager'}],reason:'現場核對',acceptConditions:true,allowOverCapacity:false,overrideWaitlist:false,confirm:true});
  source.transaction(()=>commands.onsite(commands.prepareOnsite(eventRow(source,'listen')!,user,onsite),user,moment))();
  addGroupOnsite(db,context,'listen',onsite,moment);await compare();
  const input=ChangeAttendance.parse({revision:eventRow(source,'listen')!.revision,attendance:'late',note:'遲到',arrivedAt:'2026-12-06T07:30:00Z',leftAt:null,reason:'',confirm:true});
  source.transaction(()=>commands.change(commands.prepareChange(eventRow(source,'listen')!,user,'person',input),user,moment))();
  changeGroupAttendance(db,context,'listen','person',input,moment);await compare();
});

it('requires onsite confirmations and records/replays B without changing any A table',async()=>{
  const {db,b,app,id,base,headers,writeHeaders,revision}=await setup(),before=capture(db,groupA);
  const input={revision,conditionsVersion:1,people:[{isSelf:false,name:'現場同行',payerKind:'manager'}],reason:'已核對',acceptConditions:true,allowOverCapacity:false,overrideWaitlist:false,confirm:true};
  expect((await app.inject({method:'POST',url:base+'/onsite',headers:writeHeaders(b),payload:input})).json().code).toBe('ONSITE_CAPACITY');
  const request={method:'POST' as const,url:base+'/onsite',headers:writeHeaders(b),payload:{...input,allowOverCapacity:true}};
  const saved=await app.inject(request);expect(saved.statusCode,saved.body).toBe(200);expect(Object.keys(saved.json()).sort()).toEqual(['id','revision']);
  expect((await app.inject(request)).json()).toEqual(saved.json());
  expect((await app.inject({url:'/api/v2/groups/'+b+'/activities/operation-results/'+request.headers['idempotency-key'],headers:headers()})).json())
    .toEqual({state:'completed',result:{...saved.json(),removed:false}});
  expect(db.prepare('SELECT count(*) AS n FROM attendees WHERE group_id=? AND event_id=?').get(b,id)).toEqual({n:2});
  const state=(await app.inject({url:base+'/attendance',headers:headers()})).json();expect(state.confirmed).toBe(2);expect(state.people[1].attendance).toBe('present');
  expect(capture(db,groupA)).toEqual(before);expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rejects other group/person IDs and rechecks attendance/roster rights before replay or recovery',async()=>{
  const {db,b,app,id,base,headers,writeHeaders,revision}=await setup();
  db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(b);
  const person=(db.prepare('SELECT id FROM attendees WHERE group_id=? AND event_id=?').get(b,id) as {id:string}).id;
  const request={method:'POST' as const,url:base+'/attendance/'+person,headers:writeHeaders(b,'bob'),payload:{revision,attendance:'present',note:'',arrivedAt:null,leftAt:null,reason:'',confirm:true}};
  expect((await app.inject(request)).statusCode).toBe(403);
  db.prepare('INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,?,?,?,?,?)').run(b,randomUUID(),id,'bob','["attendance"]',moment.toISOString());
  expect((await app.inject({...request,url:request.url.replace(b,groupA),headers:writeHeaders(groupA,'bob')})).statusCode).toBe(404);
  expect((await app.inject({...request,url:base+'/attendance/missing'})).statusCode).toBe(404);
  const saved=await app.inject(request);expect(saved.statusCode,saved.body).toBe(200);
  const receipt='/api/v2/groups/'+b+'/activities/operation-results/'+request.headers['idempotency-key'];
  expect((await app.inject({url:receipt,headers:headers('bob')})).statusCode).toBe(200);
  expect((await app.inject({method:'POST',url:base+'/onsite',headers:writeHeaders(b,'bob'),payload:{revision:saved.json().revision,conditionsVersion:1,people:[{isSelf:false,name:'同行',payerKind:'manager'}],reason:'核對',acceptConditions:true,allowOverCapacity:true,overrideWaitlist:true,confirm:true}})).statusCode).toBe(403);
  db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').run(b,id,'bob');
  expect((await app.inject(request)).statusCode).toBe(403);expect((await app.inject({url:receipt,headers:headers('bob')})).statusCode).toBe(403);
});

it('preserves time/reason restrictions and rolls back an onsite operation when audit recording fails',async()=>{
  const {db,b,app,base,headers,writeHeaders,revision}=await setup(),state=(await app.inject({url:base+'/attendance',headers:headers()})).json();
  const change={method:'POST' as const,url:base+'/attendance/'+state.people[0].id,headers:writeHeaders(b),payload:{revision,attendance:'present',note:'',arrivedAt:'2099-12-12T06:00:00Z',leftAt:null,reason:'',confirm:true}};
  expect((await app.inject(change)).json().code).toBe('ATTENDANCE_TIME');
  const before=capture(db,b);db.exec("CREATE TRIGGER fail_attendance_audit BEFORE INSERT ON event_audit BEGIN SELECT RAISE(ABORT,'unit failure'); END");
  const result=await app.inject({method:'POST',url:base+'/onsite',headers:writeHeaders(b),payload:{revision,conditionsVersion:1,people:[{isSelf:false,name:'同行',payerKind:'manager'}],reason:'核對',acceptConditions:true,allowOverCapacity:true,overrideWaitlist:true,confirm:true}});
  expect(result.statusCode).toBe(500);expect(capture(db,b)).toEqual(before);
});

it('migrates original attendance receipt bytes and recovers them only under current attendance scopes',()=>{
  const db=openDatabase(':memory:');fixture(db);cleanup.push(async()=>{db.close();});
  db.exec(`INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party','listen','alice','individual','before');
    INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,payer_kind,status,created_at,updated_at)
      VALUES('person','listen','alice','alice','party','小青','self','confirmed','before','before');`);
  const raw=JSON.stringify({id:'listen',revision:5}),digest='a'.repeat(64);
  for(const [key,person] of [['attendance','person'],['onsite','onsite'],['unproven','missing']])
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice',key,'activity-attendance:listen:'+person+':'+digest,raw,moment.toISOString());
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const context=requireGroupMember(db,groupA,'alice');
  for(const key of ['attendance','onsite']){
    expect(readGroupActivityResult(db,context,key)).toEqual({id:'listen',revision:5,removed:false});
    expect(db.prepare('SELECT response_json FROM group_request_results WHERE group_id=? AND request_key=?').get(groupA,key)).toEqual({response_json:raw});
  }
  expect(readGroupActivityResult(db,context,'unproven')).toBeUndefined();
  db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run('bob',groupA,'listen');
  expect(()=>readGroupActivityResult(db,context,'attendance')).toThrow();expect(()=>readGroupActivityResult(db,context,'onsite')).toThrow();
});
