import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, changeGroupMemberships, type DB } from '@qgroup/database';
import { SaveRoomPlan, ActivityArrangementInput } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { settlementFixture } from '../testsupport/settlement-fixture';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupActivityRooms } from './group-activity-rooms';
import { saveGroupRoomPlan } from './group-room-plan-command';
import { executeRoomPlan } from './room-plan-command';
import { groupSettlementRoster } from './group-settlement-context';
import { settlementRoster } from './settlement-context';
import { accountKey } from './finance-context';
import { eventRow } from './activity-arrangements';
import { createGroupActivity } from './group-activity-commands';
import { readGroupActivityResult } from './group-activity-results';
import { saveGroupProfile } from './group-music-repository';
import { groupMusicRoomSource } from './group-music-room-source';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://plans.invalid',roomId='1111111111111111';
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(table=>[table,db.prepare('SELECT * FROM "'+table+'" WHERE group_id=?').all(groupId)]);
async function setup(){
  const source=openDatabase(':memory:'),db=openDatabase(':memory:');fixture(source);fixture(db);settlementFixture(source);settlementFixture(db);cleanup.push(async()=>{source.close();db.close();});
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
  changeGroupMemberships(db,requireGroupAdmin(db,b,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},moment);
  const context=requireGroupMember(db,b,'alice'),activity=createGroupActivity(db,context,{values:ActivityArrangementInput.parse({title:'分房活動',category:'其他',location:'地點',capacity:12,startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z'}),publish:true,confirm:true,acceptConditions:true},moment);
  const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
  app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});
  registerGroupActivityRooms(app,db,security,()=>moment);await app.ready();cleanup.push(async()=>{await app.close();});
  const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
  const writeHeaders=(groupId=b,id='alice')=>{const user={kind:'member' as const,id,nickname:id,tokenHash:hash('fixture-'+id),scope:accountScope(id)};return {...headers(id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,groupId,id)),'idempotency-key':randomUUID()};};
  const person=(db.prepare('SELECT id FROM attendees WHERE group_id=? AND event_id=? AND user_id=?').get(b,activity.id,'alice') as {id:string}).id;
  const input={revision:activity.revision,rooms:[{id:roomId,name:'一房',payer_id:accountKey(activity.id,'alice'),person_ids:[person]}],confirm:true};
  return {db,source,app,b,id:activity.id,base:'/api/v2/groups/'+b+'/activities/'+activity.id,headers,writeHeaders,input};
}

it('matches original roster/payers, room save results and immutable history after migration',async()=>{
  const {db,source}=await setup(),context=requireGroupMember(db,groupA,'alice'),user={id:'alice',nickname:'小青'};
  expect(groupSettlementRoster(db,context,'listen')).toEqual(settlementRoster(source,eventRow(source,'listen')!,user));
  const input=SaveRoomPlan.parse({revision:eventRow(source,'listen')!.revision,rooms:[{id:roomId,name:'一房',payer_id:accountKey('listen','alice'),person_ids:['aaaaaaaaaaaaaaaa','cccccccccccccccc']}],confirm:true});
  const expected=source.transaction(()=>executeRoomPlan(source,eventRow(source,'listen')!,user,input,moment))();
  expect(saveGroupRoomPlan(db,context,'listen',input,moment)).toEqual(expected);
  expect((db.prepare('SELECT event_id,version,snapshot_json,created_at FROM event_room_plans WHERE group_id=? AND event_id=?').all(groupA,'listen')))
    .toEqual(source.prepare('SELECT * FROM event_room_plans WHERE event_id=?').all('listen'));
});

it('saves/replays B plans and returns typed recovery without changing any A table',async()=>{
  const {db,app,b,base,headers,writeHeaders,input}=await setup(),before=capture(db,groupA);
  const request={method:'POST' as const,url:base+'/rooms',headers:writeHeaders(),payload:input},saved=await app.inject(request);expect(saved.statusCode,saved.body).toBe(200);
  expect((await app.inject(request)).json()).toEqual(saved.json());
  expect((await app.inject({url:'/api/v2/groups/'+b+'/activities/rooms-results/'+request.headers['idempotency-key'],headers:headers()})).json()).toEqual({state:'completed',result:saved.json()});
  const view=await app.inject({url:base+'/rooms',headers:headers()});expect(view.statusCode,view.body).toBe(200);expect(view.json()).toMatchObject({version:1,can_manage:true,rooms:[{name:'一房'}]});
  const unchanged=await app.inject({...request,headers:writeHeaders(),payload:{...input,revision:saved.json().revision}});expect(unchanged.statusCode,unchanged.body).toBe(200);expect(unchanged.json()).toMatchObject({version:1,changed:false});
  expect(capture(db,groupA)).toEqual(before);expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rejects foreign people, payer IDs and group resources; revoked management cannot replay or recover owner work',async()=>{
  const {db,app,b,id,base,headers,writeHeaders,input}=await setup();
  expect((await app.inject({method:'POST',url:base+'/rooms',headers:writeHeaders(),payload:{...input,rooms:[{...input.rooms[0],person_ids:['aaaaaaaaaaaaaaaa']}]}})).statusCode).toBe(400);
  expect((await app.inject({method:'POST',url:base+'/rooms',headers:writeHeaders(),payload:{...input,rooms:[{...input.rooms[0],payer_id:accountKey('listen','alice')}]}})).statusCode).toBe(400);
  expect((await app.inject({method:'POST',url:base.replace(b,groupA)+'/rooms',headers:writeHeaders(groupA),payload:input})).statusCode).toBe(404);
  expect((await app.inject({method:'POST',url:base+'/rooms',headers:writeHeaders(b,'bob'),payload:input})).statusCode).toBe(403);
  const request={method:'POST' as const,url:base+'/rooms',headers:writeHeaders(),payload:input},saved=await app.inject(request);expect(saved.statusCode,saved.body).toBe(200);
  db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run('bob',b,id);
  expect((await app.inject(request)).statusCode).toBe(200);
  db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(b);
  expect((await app.inject(request)).statusCode).toBe(409);
  expect((await app.inject({...request,headers:{...request.headers,...writeHeaders()}})).statusCode).toBe(403);
  expect((await app.inject({url:'/api/v2/groups/'+b+'/activities/rooms-results/'+request.headers['idempotency-key'],headers:headers()})).statusCode).toBe(403);
});

it('rolls back a failed room audit and rejects stale trial sources before saving',async()=>{
  const {db,app,b,base,writeHeaders,input}=await setup();
  db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b,'entry','詞條','main');
  saveGroupProfile(db,requireGroupMember(db,b,'alice'),{profileId:null,revision:0,musicEpoch:0,selections:[{entryId:'entry',level:3}]},moment);
  const before=capture(db,b);
  expect((await app.inject({method:'POST',url:base+'/rooms',headers:writeHeaders(),payload:{...input,music_source_version:'a'.repeat(64)}})).statusCode).toBe(409);
  db.exec("CREATE TRIGGER fail_room_audit BEFORE INSERT ON event_audit BEGIN SELECT RAISE(ABORT,'unit failure'); END");
  expect((await app.inject({method:'POST',url:base+'/rooms',headers:writeHeaders(),payload:input})).statusCode).toBe(500);expect(capture(db,b)).toEqual(before);
});

it('accepts the exact same-group trial source and protects rooms referenced by active finance entries',async()=>{
  const {db,app,b,id,base,writeHeaders,input}=await setup(),context=requireGroupMember(db,b,'alice');
  db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b,'entry','詞條','main');
  saveGroupProfile(db,context,{profileId:null,revision:0,musicEpoch:0,selections:[{entryId:'entry',level:3}]},moment);
  const source=groupMusicRoomSource(db,context,id);
  const saved=await app.inject({method:'POST',url:base+'/rooms',headers:writeHeaders(),payload:{...input,music_source_version:source.source.sourceVersion}});expect(saved.statusCode,saved.body).toBe(200);
  db.prepare("INSERT INTO finance_entries(group_id,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES(?,?,?,'expense',?,?,'alice','小青',?)")
    .run(b,'ffffffffffffffff',id,JSON.stringify({amount_cents:100,funding:'payer',payer_id:accountKey(id,'alice'),room_id:roomId}),moment.toISOString(),moment.toISOString());
  const before=capture(db,b);
  const removed=await app.inject({method:'POST',url:base+'/rooms',headers:writeHeaders(),payload:{...input,revision:saved.json().revision,rooms:[]}});expect(removed.statusCode,removed.body).toBe(409);
  expect(capture(db,b)).toEqual(before);
});

it('migrates only proven original room receipts and preserves the original response bytes',()=>{
  const db=openDatabase(':memory:');fixture(db);cleanup.push(async()=>{db.close();});
  db.prepare("INSERT INTO event_room_plans VALUES('listen',1,'[]','before')").run();
  const raw=JSON.stringify({id:'listen',revision:3,version:1,changed:true});
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice','room-key','rooms:listen:'+'a'.repeat(64),raw,'before');
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice','unproven','rooms:listen:'+'a'.repeat(64),JSON.stringify({id:'listen',revision:3,version:2,changed:true}),'before');
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  expect(readGroupActivityResult(db,requireGroupMember(db,groupA,'alice'),'room-key')).toEqual({id:'listen',revision:3,removed:false});
  expect(readGroupActivityResult(db,requireGroupMember(db,groupA,'alice'),'unproven')).toBeUndefined();
  expect(db.prepare('SELECT response_json FROM group_request_results WHERE group_id=? AND request_key=?').get(groupA,'room-key')).toEqual({response_json:raw});
});
