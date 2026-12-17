import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, changeGroupMemberships, type DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { settlementFixture } from '../testsupport/settlement-fixture';
import { groupMusicRoomSource } from './group-music-room-source';
import { musicRoomSource } from './music-room-source';
import { registerGroupMusicRooms } from './group-music-rooms';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { createMusicComputeBudget, createGroupMusicComputeBudget } from './music-compute-budget';
import { saveGroupProfile } from './group-music-repository';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://room-compute.invalid';
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(table=>[table,db.prepare('SELECT * FROM "'+table+'" WHERE group_id=?').all(groupId)]);
async function setup(beforeAcquire?:()=>void){
  const source=openDatabase(':memory:'),db=openDatabase(':memory:');fixture(source);fixture(db);settlementFixture(source);settlementFixture(db);cleanup.push(async()=>{source.close();db.close();});
  for(const conn of [source,db])conn.exec(`INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('music-alice','alice',1,'before'),('music-bob','bob',1,'before');
    INSERT INTO music_selections VALUES('music-alice','main-0',3,0),('music-alice','sub-0',4,1),('music-bob','main-0',4,0),('music-bob','sub-0',3,1);`);
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
  changeGroupMemberships(db,requireGroupAdmin(db,b,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},moment);
  db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b,'b-entry','J-POP','main');
  for(const userId of ['alice','bob'])saveGroupProfile(db,requireGroupMember(db,b,userId),{profileId:null,revision:0,musicEpoch:0,selections:[{entryId:'b-entry',level:1}]},moment);
  const platform=createMusicComputeBudget(),budgets=createGroupMusicComputeBudget({available:platform.available,acquire(){beforeAcquire?.();return platform.acquire();}});
  const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
  app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});
  registerGroupMusicRooms(app,db,security,budgets);await app.ready();cleanup.push(async()=>{await app.close();});
  const headers=(userId='alice')=>({cookie:'kanban_session=fixture-'+userId,'x-account-scope':accountScope(userId)});
  const writeHeaders=(groupId=groupA,userId='alice')=>{const user={kind:'member' as const,id:userId,nickname:userId,tokenHash:hash('fixture-'+userId),scope:accountScope(userId)};return {...headers(userId),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,groupId,userId))};};
  return {db,source,app,b,platform,budgets,headers,writeHeaders};
}

it('preserves original source/work/entry projections while binding the source digest to the group',async()=>{
  const {db,source}=await setup(),context=requireGroupMember(db,groupA,'alice');
  for(const eventId of [null,'listen','past','karaoke']){
    const before=musicRoomSource(source,'alice',eventId),after=groupMusicRoomSource(db,context,eventId);
    const {sourceVersion:_before,...original}=before.source,{sourceVersion:_after,...grouped}=after.source;
    expect(grouped).toEqual(original);expect(after.work).toEqual(before.work);expect(after.entries).toEqual(before.entries);
    expect(after.source.sourceVersion).not.toBe(before.source.sourceVersion);
  }
});

it('computes only B music and rejects A identities/source versions without changing A tables',async()=>{
  const {db,app,b,headers,writeHeaders}=await setup(),before=capture(db,groupA),url='/api/v2/groups/'+b+'/music/rooms';
  const source=(await app.inject({url:url+'/source',headers:headers()})).json();expect(source.members).toHaveLength(2);
  const selected=source.members.map((m:{id:string})=>m.id),input={command:'analyze',sourceVersion:source.sourceVersion,selected};
  const result=await app.inject({method:'POST',url:url+'/calculate',headers:writeHeaders(b),payload:input});expect(result.statusCode,result.body).toBe(200);
  expect(result.json().analysis.common.map((entry:{id:string})=>entry.id)).toEqual(['b-entry']);
  expect((await app.inject({method:'POST',url:url+'/calculate',headers:writeHeaders(b),payload:{...input,selected:['music-alice','music-bob']}})).statusCode).toBe(400);
  const a=groupMusicRoomSource(db,requireGroupMember(db,groupA,'alice'),null);
  expect((await app.inject({method:'POST',url:url+'/calculate',headers:writeHeaders(b),payload:{...input,sourceVersion:a.source.sourceVersion}})).statusCode).toBe(409);
  expect((await app.inject({url:url+'/source?eventId=listen',headers:headers()})).statusCode).toBe(404);
  expect(capture(db,groupA)).toEqual(before);expect(result.body).not.toMatch(/token_hash|legacy_key|fields_json|contact_qq/);
});

it('rechecks source and membership after CPU work and releases the platform budget on invalidation',async()=>{
  let mutate=()=>{};const {db,app,b,headers,writeHeaders,platform}=await setup(()=>mutate());
  const url='/api/v2/groups/'+b+'/music/rooms',source=(await app.inject({url:url+'/source',headers:headers('bob')})).json();
  const request={method:'POST' as const,url:url+'/calculate',headers:writeHeaders(b,'bob'),payload:{command:'analyze',sourceVersion:source.sourceVersion,selected:source.members.map((m:{id:string})=>m.id)}};
  mutate=()=>db.prepare('UPDATE music_selections SET level=2 WHERE group_id=? AND profile_id=(SELECT id FROM music_profiles WHERE group_id=? AND user_id=?)').run(b,b,'alice');
  expect((await app.inject(request)).json().code).toBe('ROOM_SOURCE_CHANGED');expect(platform.available()).toBe(true);
  mutate=()=>changeGroupMemberships(db,requireGroupAdmin(db,b,'alice'),{members:[{userId:'bob',role:'member',status:'suspended',revision:1}]},moment);
  const latest=(await app.inject({url:url+'/source',headers:headers('bob')})).json();
  expect((await app.inject({...request,headers:writeHeaders(b,'bob'),payload:{...request.payload,sourceVersion:latest.sourceVersion}})).statusCode).toBe(404);expect(platform.available()).toBe(true);
});

it('reserves one task per group while keeping the shared platform concurrency limit',()=>{
  const platform=createMusicComputeBudget(),budgets=createGroupMusicComputeBudget(platform),a=budgets.forGroup('A'),b=budgets.forGroup('B'),c=budgets.forGroup('C');
  const bTask=b.acquire()!;expect(b.available()).toBe(false);expect(b.acquire()).toBeNull();expect(a.available()).toBe(true);
  const aTask=a.acquire()!;expect(platform.available()).toBe(false);expect(c.acquire()).toBeNull();bTask();bTask();
  const cTask=c.acquire()!;expect(cTask).toBeTypeOf('function');aTask();cTask();expect(platform.available()).toBe(true);expect(a.available()).toBe(true);expect(b.available()).toBe(true);
});

it('rejects stale group authority and absent group membership even when the shared account has a profile elsewhere',async()=>{
  const {db,app,b,headers,writeHeaders}=await setup();
  const url='/api/v2/groups/'+b+'/music/rooms',source=(await app.inject({url:url+'/source',headers:headers()})).json();
  const request={method:'POST' as const,url:url+'/calculate',headers:writeHeaders(b),payload:{command:'split',sourceVersion:source.sourceVersion,selected:source.members.map((m:{id:string})=>m.id),config:{mode:'rooms',value:1},sameGender:false}};
  expect((await app.inject({...request,headers:{...request.headers,'x-group-scope':'stale'}})).statusCode).toBe(409);
  changeGroupMemberships(db,requireGroupAdmin(db,b,'alice'),{members:[{userId:'bob',role:'member',status:'suspended',revision:1}]},moment);
  expect((await app.inject({url:url+'/source',headers:headers('bob')})).statusCode).toBe(404);
  expect((await app.inject({url:url+'/source'})).statusCode).toBe(401);
});
