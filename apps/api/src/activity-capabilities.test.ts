import { afterEach, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { ActivityCapabilities } from '@qgroup/contracts';
import { fixture } from '../testsupport/fixture';
import { createApp } from './app';
import { activityArrangements } from './activity-management';
import { activityLifecycle } from './activity-lifecycle';

const closers: (() => Promise<void>)[] = [];
afterEach(async()=>{for(const close of closers.splice(0))await close();});
async function setup() {
  const db=openDatabase(':memory:');fixture(db);const time=new Date('2026-12-05T00:00:00Z');
  const app=createApp({db,origin:'https://rebuild.example',now:()=>time});await app.ready();
  closers.push(async()=>{await app.close();db.close();});
  const headers=async(account:string)=>{const cookie='kanban_session=fixture-'+account,viewer=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();return {cookie,'x-account-scope':viewer.scope};};
  const read=async(id:string,account?:string)=>app.inject({url:'/api/v2/activities/'+id,headers:account?await headers(account):{}});
  return {db,app,time,read,headers};
}

it('anonymous public detail omits capabilities, and private access stays unchanged',async()=>{
  const s=await setup(),publicDetail=await s.read('listen');
  expect(publicDetail.statusCode).toBe(200);expect(publicDetail.json()).not.toHaveProperty('capabilities');
  expect((await s.read('invite')).statusCode).toBe(404);
  expect((await s.read('invite','bob')).statusCode).toBe(404);
  expect((await s.read('draft','bob')).statusCode).toBe(404);
  expect((await s.read('invite','alice')).statusCode).toBe(200);
  const stale=await s.app.inject({url:'/api/v2/activities/listen',headers:{...await s.headers('alice'),'x-account-scope':'wrong'}});
  expect(stale.statusCode).toBe(409);
});

it('member and owner capabilities reuse existing permission rules without exposing invitations',async()=>{
  const s=await setup();
  for(const user of ['alice','bob']){
    const detail=(await s.read('listen',user)).json(),caps=ActivityCapabilities.parse(detail.capabilities);
    expect(caps.ownerName).toBe('小青');expect(caps.isOwner).toBe(user==='alice');
    expect(caps.canEditArrangements).toBe(activityArrangements(s.db,'listen',user).canEdit);
    expect(caps.lifecycle).toEqual(activityLifecycle(s.db,'listen',user,s.time));
    expect(caps.canManageSettlement).toBe(user==='alice');expect(caps.hasSettlement).toBe(false);
    for(const field of ['invitations','targets','roles','token','inviteToken'])expect(caps).not.toHaveProperty(field);
  }
  const draft=await s.read('draft','alice');expect(draft.statusCode).toBe(200);
  expect(draft.json().capabilities.canEditArrangements).toBe(false);
});

it('each delegated scope and revocation are reflected on the next detail read',async()=>{
  const s=await setup();
  for(const scope of ['schedule','roster','attendance','settlement']){
    s.db.prepare('INSERT INTO event_roles VALUES(?,?,?,?,?)').run('role','listen','bob',JSON.stringify([scope]),'before');
    const caps=(await s.read('listen','bob')).json().capabilities;
    expect(caps.myScopes).toEqual([scope]);expect(caps.isOwner).toBe(false);
    expect(caps.canEditArrangements).toBe(scope==='schedule');
    expect(caps.canManageSettlement).toBe(scope==='settlement');
    expect(caps.settlerName).toBe(scope==='settlement'?'小白':null);
    expect(caps.collaborators).toEqual(['小白']);
    expect(caps.lifecycle.actions.length>0).toBe(scope==='schedule');
    s.db.prepare("DELETE FROM event_roles WHERE id='role'").run();
    const revoked=(await s.read('listen','bob')).json().capabilities;
    expect(revoked.myScopes).toEqual([]);expect(revoked.canManageSettlement).toBe(false);
    expect(revoked.collaborators).toEqual([]);
  }
});

it('administrators have organizer capabilities and retain settled or archived restrictions',async()=>{
  const s=await setup();s.db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'before')").run();
  const assisted=(await s.read('listen','bob')).json().capabilities;
  expect(assisted.myScopes).toEqual(['owner','schedule','roster','attendance','settlement']);expect(assisted.isOwner).toBe(true);expect(assisted.canEditArrangements).toBe(true);
  s.db.prepare("UPDATE events SET archived_at='before' WHERE id='listen'").run();
  expect((await s.read('listen','bob')).json().capabilities.canEditArrangements).toBe(false);
  s.db.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES('past',1,100,1,'note','before','alice','小青','created','[]')").run();
  const terminal=(await s.read('past','alice')).json().capabilities;
  expect(terminal.hasSettlement).toBe(true);expect(terminal.canManageSettlement).toBe(true);expect(terminal.canEditArrangements).toBe(false);
});

it('attendance entries match the operation reader across phases, settlement and role revocation',async()=>{
  const s=await setup();
  for(const id of ['listen','past']){
    const caps=(await s.read(id,'alice')).json().capabilities;
    const original=(await s.app.inject({url:'/api/v2/activities/'+id+'/attendance',headers:await s.headers('alice')})).json();
    expect(caps.attendance).toEqual({canObserve:original.canObserve,canAdd:original.canAdd});
    expect((await s.read(id,'bob')).json().capabilities.attendance).toEqual({canObserve:false,canAdd:false});
  }
  s.db.prepare("INSERT INTO event_roles VALUES('attendance-role','past','bob','[\"attendance\",\"roster\"]','before')").run();
  const original=(await s.app.inject({url:'/api/v2/activities/past/attendance',headers:await s.headers('bob')})).json();
  expect((await s.read('past','bob')).json().capabilities.attendance).toEqual({canObserve:original.canObserve,canAdd:original.canAdd});
  s.db.prepare("UPDATE events SET archived_at='before' WHERE id='past'").run();
  expect((await s.read('past','bob')).json().capabilities.attendance).toEqual({canObserve:false,canAdd:false});
  s.db.prepare("UPDATE events SET archived_at=NULL WHERE id='past'").run();
  s.db.prepare("DELETE FROM event_roles WHERE id='attendance-role'").run();
  expect((await s.read('past','bob')).json().capabilities.attendance).toEqual({canObserve:false,canAdd:false});
});
