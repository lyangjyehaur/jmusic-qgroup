import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, changeGroupMemberships, updateGroupNickname, requirePublicActivityGroup, type DB } from '@qgroup/database';
import { ActivityArrangementInput } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { settlementFixture } from '../testsupport/settlement-fixture';
import { createSecurity, accountScope } from './security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupBusiness } from './group-business';
import { registerGroupActivityRooms, groupActivityRoomOverview, groupRoomPlanHistory } from './group-activity-rooms';
import { activityRoomOverview } from './activity-room-overview';
import { groupActivityCapabilities } from './group-activity-capabilities';
import { memberActivityDetails } from './activity-capabilities';
import { createGroupActivity } from './group-activity-commands';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z');
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(table=>[table,db.prepare('SELECT * FROM "'+table+'" WHERE group_id=?').all(groupId)]);
async function setup(){
  const source=openDatabase(':memory:'),db=openDatabase(':memory:');fixture(source);fixture(db);settlementFixture(source);settlementFixture(db);
  cleanup.push(async()=>{source.close();db.close();});
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const app=Fastify(),security=createSecurity(db,'https://views.invalid',()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
  app.setErrorHandler((error,_request,reply)=>{
    if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});
    if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});
  });
  registerGroupBusiness(app,db,security,()=>moment,'current-app');registerGroupActivityRooms(app,db,security);await app.ready();cleanup.push(async()=>{await app.close();});
  const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
  return {db,source,app,headers,base:'/api/v2/groups/'+groupA+'/activities/'};
}

it('preserves owner/delegated capabilities, room membership and historical pagination from the source',async()=>{
  const {db,source}=await setup();
  for(const user of ['alice','bob']){
    const context=requireGroupMember(db,groupA,user);
    for(const id of ['listen','past','karaoke']){
      expect(groupActivityCapabilities(db,context,id,moment)).toEqual(memberActivityDetails(source,id,user,moment).capabilities);
      expect(groupActivityRoomOverview(db,context,id)).toEqual(activityRoomOverview(source,id,user));
    }
    expect(groupActivityRoomOverview(db,context,'past',1)).toEqual(activityRoomOverview(source,'past',user,1));
  }
  const publicContext=requirePublicActivityGroup(db,groupA);
  expect(groupActivityRoomOverview(db,publicContext,'past')).toEqual(activityRoomOverview(source,'past',null));
  const first=groupRoomPlanHistory(db,publicContext,'past'),second=groupRoomPlanHistory(db,publicContext,'past',first.next_before!);
  expect(first.revisions).toHaveLength(50);expect(first.next_before).toBe(3);
  expect([...first.revisions,...second.revisions].map(row=>row.version)).toEqual(Array.from({length:52},(_,i)=>52-i));
});

it('includes capabilities only for authenticated activity authority and reflects same-group role revocation',async()=>{
  const {db,app,headers,base}=await setup();
  const anonymous=await app.inject({url:base+'listen'});expect(anonymous.statusCode,anonymous.body).toBe(200);expect(anonymous.json()).not.toHaveProperty('capabilities');
  const response=await app.inject({url:base+'listen',headers:headers('bob')});expect(response.statusCode,response.body).toBe(200);
  expect(response.json().capabilities).toMatchObject({myScopes:['settlement'],canManageSettlement:true,settlerName:'小白'});
  db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').run(groupA,'listen','bob');
  expect((await app.inject({url:base+'listen',headers:headers('bob')})).json().capabilities).toMatchObject({myScopes:[],canManageSettlement:false,settlerName:null});
});

it('returns only the current configured owner avatar after group access and owner transfer',async()=>{
  const {db,app,headers,base}=await setup();
  db.exec(`INSERT INTO external_identities VALUES('qq','current-app','alice-subject','alice','A','before');
    INSERT INTO external_profiles VALUES('qq','current-app','alice','http://q1.qlogo.cn/alice.png');
    INSERT INTO external_identities VALUES('qq','other-app','bob-subject','bob','B','before');
    INSERT INTO external_profiles VALUES('qq','other-app','bob','https://q1.qlogo.cn/other.png');`);
  db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run('alice',groupA,'listen');
  expect((await app.inject({url:base+'listen'})).json()).not.toHaveProperty('ownerAvatarUrl');
  const read=()=>app.inject({url:base+'listen',headers:headers('bob')});
  expect((await read()).json().ownerAvatarUrl).toBe('https://q1.qlogo.cn/alice.png');
  db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run('bob',groupA,'listen');
  expect((await read()).json().ownerAvatarUrl).toBe('');
  db.exec(`INSERT INTO external_identities VALUES('qq','current-app','bob-current','bob','B','before');
    INSERT INTO external_profiles VALUES('qq','current-app','bob','https://q1.qlogo.cn/bob.png');`);
  expect((await read()).json().ownerAvatarUrl).toBe('https://q1.qlogo.cn/bob.png');
  db.exec("UPDATE external_profiles SET avatar_url='https://example.org/private' WHERE user_id='bob'");
  expect((await read()).json().ownerAvatarUrl).toBe('');
  const before=db.serialize(),other=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
  const afterProvision=db.serialize();
  expect((await app.inject({url:base.replace(groupA,other)+'listen',headers:headers()})).statusCode).toBe(404);
  expect(db.serialize()).toEqual(afterProvision);expect(afterProvision).not.toEqual(before);
});

it('keeps B capability/nickname/room history independent of A and rejects cross-group resource URLs',async()=>{
  const {db,app,headers,base}=await setup(),before=capture(db,groupA),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
  changeGroupMemberships(db,requireGroupAdmin(db,b,'alice'),{members:[{userId:'bob',role:'admin',status:'active',revision:0}]},moment);
  const context=requireGroupMember(db,b,'alice'),activity=createGroupActivity(db,context,{values:ActivityArrangementInput.parse({title:'B 活動',category:'其他',location:'地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:0}),publish:true,confirm:true,acceptConditions:true},moment);
  updateGroupNickname(db,context,{nickname:'B 稱呼',revision:1},moment);
  const other='/api/v2/groups/'+b+'/activities/'+activity.id;
  const detail=await app.inject({url:other,headers:headers('bob')});expect(detail.statusCode,detail.body).toBe(200);
  expect(detail.json().capabilities).toMatchObject({ownerName:'B 稱呼',myScopes:['owner','schedule','roster','attendance','settlement'],collaborators:[],canManageSettlement:true,isOwner:true});
  for(const url of [base+activity.id,base+activity.id+'/rooms/overview',other.replace(activity.id,'past')+'/rooms/history',other.replace(activity.id,'past')+'/rooms/history/1'])
    expect((await app.inject({url,headers:headers()})).statusCode).toBe(404);
  expect((await app.inject({url:other+'/rooms/overview',headers:headers()})).json()).toMatchObject({kind:'none',rooms:[],can_manage:true});
  expect((await app.inject({url:other+'/rooms/overview'})).statusCode).toBe(404);
  expect(capture(db,groupA)).toEqual(before);expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('reads frozen actual room names while resolving live self by attendee ID and preserves source history',async()=>{
  const {db,app,headers,base}=await setup();
  const room={id:'1111111111111111',name:'實際房',payer_id:'frozen-payer',payer_name:'小青',payer_label:'小青',person_ids:['aaaaaaaaaaaaaaaa','bbbbbbbbbbbbbbbb']};
  db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,'listen',1,100,2,'','before','alice','小青','published','[]')").run(groupA);
  db.prepare("INSERT INTO settlement_details(group_id,event_id,version,snapshot_json) VALUES(?,'listen',1,?)").run(groupA,JSON.stringify({rooms:[room],people:[{id:'aaaaaaaaaaaaaaaa',label:'小青',status:'confirmed'},{id:'bbbbbbbbbbbbbbbb',label:'小白',status:'confirmed'}]}));
  updateGroupNickname(db,requireGroupMember(db,groupA,'alice'),{nickname:'新稱呼',revision:1},moment);
  db.prepare("UPDATE attendees SET status='withdrawn' WHERE group_id=? AND event_id='listen' AND id='aaaaaaaaaaaaaaaa'").run(groupA);
  const before=capture(db,groupA),actual=await app.inject({url:base+'listen/rooms/overview',headers:headers()});expect(actual.statusCode,actual.body).toBe(200);
  expect(actual.json()).toMatchObject({kind:'actual',has_self:false,my_room_id:null,can_manage:false,rooms:[{payer_name:'小青',people:[{name:'小青',is_me:false},{name:'小白',is_me:false}]}]});
  expect(capture(db,groupA)).toEqual(before);
});

it('applies group audience and current account boundaries to room reads, with strict version/cursor validation',async()=>{
  const {app,headers,base}=await setup();
  for(const suffix of ['overview','history','history/1']){
    expect((await app.inject({url:base+'invite/rooms/'+suffix,headers:headers('bob')})).statusCode).toBe(404);
    expect((await app.inject({url:base+'deleted/rooms/'+suffix,headers:headers()})).statusCode).toBe(404);
    expect((await app.inject({url:base+'past/rooms/'+suffix,headers:{...headers(),'x-account-scope':'stale'}})).statusCode).toBe(409);
  }
  for(const suffix of ['history/0','history/1.1','history/9007199254740992','history?before=0','history?before=abc','history?extra=x'])
    expect((await app.inject({url:base+'past/rooms/'+suffix,headers:headers()})).statusCode).toBe(400);
});

it('adds a bounded card projection only to authorized pages, using the selected group nickname and current QQ client',async()=>{
  const {db,app,headers,base}=await setup();
  const url=base.slice(0,-1);
  const read=async(path:string,auth={})=>{
    const response=await app.inject({url:path,headers:auth});
    expect(response.statusCode,response.body).toBe(200);
    return response.json().events.find((e:{id:string})=>e.id==='listen');
  };
  db.exec(`INSERT INTO external_identities VALUES('qq','current-app','alice-card','alice','Alice','before');
    INSERT INTO external_profiles VALUES('qq','current-app','alice','http://q1.qlogo.cn/host.png');`);
  db.prepare("UPDATE events SET owner_id='alice' WHERE group_id=? AND id='listen'").run(groupA);
  updateGroupNickname(db,requireGroupMember(db,groupA,'alice'),{nickname:'群內稱呼',revision:1},moment);
  const party=db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,'listen','alice','individual','before')");
  const person=db.prepare(`INSERT INTO attendees(group_id,id,event_id,manager_id,party_id,name,payer_kind,status,note,created_at,updated_at)
    VALUES(?,?,'listen','alice',?,?,'manager',?,'私人備註','before','before')`);
  for(let index=1;index<=6;index++){
    const id='card-'+index;
    party.run(groupA,id);person.run(groupA,id,id,'同行'+index,index===6?'waiting':'confirmed');
  }
  expect(await read(url+'?period=history&cards=1')).not.toHaveProperty('card');
  expect(await read(url+'?period=history',headers())).not.toHaveProperty('card');
  const card=(await read(url+'?period=history&cards=1',headers('bob'))).card;
  expect(card).toEqual({ownerName:'群內稱呼',ownerAvatarUrl:'https://q1.qlogo.cn/host.png',
    faces:[5,4,3,2].map(i=>({name:'同行'+i,avatarUrl:''}))});
  expect((await read(url.replace('/activities','/me/activities')+'?cards=1',headers())).card).toEqual(card);
  const detail=async()=> (await app.inject({url:base+'listen',headers:headers('bob')})).json();
  expect((await detail()).sections.songs).toBe(false);
  db.prepare("INSERT OR REPLACE INTO activity_playlists(group_id,event_id,enabled) VALUES(?,'listen',1)").run(groupA);
  expect((await detail()).sections.songs).toBe(true);
});
