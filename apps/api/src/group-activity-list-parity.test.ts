import {afterEach,expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicActivityGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {listActivities,listMyActivities,personalHomePage} from './repositories';
import {listGroupActivities,listMyGroupActivities} from './group-activities-repository';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope} from './security';

const groupId='g_'+'a'.repeat(32),time=new Date('2026-12-06T08:00:00Z');
const cleanup:DB[]=[];
afterEach(()=>{for(const db of cleanup.splice(0))db.close();});

it('distinguishes the organizer from a collaborator and another group administrator',()=>{
 const db=openDatabase(':memory:');cleanup.push(db);fixture(db);
 db.prepare("UPDATE events SET owner_id='bob' WHERE id='listen'").run();
 db.prepare("INSERT INTO event_roles(id,event_id,user_id,permissions_json,created_at) VALUES('original-helper','listen','alice','[\"schedule\"]',?)").run(time.toISOString());
 migrateGroupIsolation(db,{sourceId:'organizer-isolation',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const a=requireGroupMember(db,groupId,'alice'),original=listMyGroupActivities(db,a,1,time);
 expect(original.events.find(e=>e.id==='listen')).toMatchObject({isOrganizer:false});
 expect(original.events.find(e=>e.id==='karaoke')).toMatchObject({isOrganizer:true});
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',time).id;
 db.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
   VALUES(?,'b-organizer-event','bob','另一群活動','其他','地點','2099-12-12T06:00:00Z','2099-12-11T06:00:00Z',1,'',?)`).run(b,time.toISOString());
 db.prepare("INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,'new-helper','b-organizer-event','alice','[\"schedule\"]',?)").run(b,time.toISOString());
 expect(listMyGroupActivities(db,requireGroupMember(db,b,'alice'),1,time).events[0]).toMatchObject({isOrganizer:false});
 expect(listMyGroupActivities(db,requireGroupMember(db,b,'bob'),1,time).events[0]).toMatchObject({isOrganizer:true});
 expect(listMyGroupActivities(db,a,1,time)).toEqual(original);
 expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('preserves the complete original list and personal-list registration projection before another group exists',()=>{
 const source=openDatabase(':memory:');cleanup.push(source);fixture(source);
 source.exec(`
  INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES
    ('early-party','listen','bob','individual','before'),('later-party','listen','alice','together','before');
  INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,payer_kind,status,confirmation_state,created_at,updated_at) VALUES
    ('own-waiting','listen','alice','alice','later-party','本人','self','waiting','pending','before','before'),
    ('first-waiting','listen','bob','bob','early-party','先報名','self','waiting','accepted','after','after'),
    ('own-confirmed','karaoke','alice','alice',NULL,'本人','self','confirmed','accepted','before','before');
 `);
 const expected=listActivities(source,1,'upcoming',time,{},'alice'),personal=listMyActivities(source,'alice',1,time);
 const anonymous=listActivities(source,1,'upcoming',time);
 expect(expected.events.find(e=>e.id==='listen')).toMatchObject({myRegistration:'waiting',myWaitingPosition:2,myConfirmationState:'pending'});
 // Use an independent copy of exactly the old initial state.
 const candidate=new Database(source.serialize());cleanup.push(candidate);
 candidate.pragma('foreign_keys=ON');
 migrateGroupIsolation(candidate,{sourceId:'list-parity',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 expect(candidate.prepare('SELECT count(*) n FROM groups').get()).toEqual({n:1});
 const member=requireGroupMember(candidate,groupId,'alice');
 expect(listGroupActivities(candidate,member,1,'upcoming',time)).toEqual(expected);
 expect(listMyGroupActivities(candidate,member,1,time)).toEqual(personal);
 const home=listMyActivities(source,'alice',1,time,{view:'home'});
 expect(listMyGroupActivities(candidate,member,1,time,{view:'home'})).toEqual(home);
 const own=personal.events.find(event=>event.myRegistration==='confirmed');
 if(own?.myRegistration!=='confirmed')throw Error('Missing confirmed fixture');
 const slot=(n:number)=>({...own,id:String(n),startsAt:new Date(time.getTime()+n*3600000).toISOString()});
 const registrations=[slot(5),slot(3),{...slot(1),myRegistration:'waiting' as const,myWaitingPosition:2},slot(2),slot(4),
   ...Array.from({length:14},(_,i)=>({...slot(-1-i),estimatedOver:true,phase:'ended' as const,minimumParticipants:0}))];
 const first=personalHomePage(registrations,1),last=personalHomePage(registrations,2);
 expect(first.agenda.map(e=>e.id)).toEqual(['1','2','3','4']);
 expect(first.events).toHaveLength(13);
 expect(first).toMatchObject({total:14,hasMore:true});
 expect(last).toMatchObject({events:[{id:'-14'}],total:14,hasMore:false});
 expect(home).toMatchObject({agenda:expect.arrayContaining([expect.objectContaining({id:'karaoke',myRegistration:'confirmed'})])});
 expect(listGroupActivities(candidate,requirePublicActivityGroup(candidate,groupId),1,'upcoming',time)).toEqual(anonymous);
 expect(listGroupActivities(candidate,member,1,'upcoming',time).events.find(e=>e.id==='karaoke'))
   .toMatchObject({myRegistration:'confirmed',myWaitingPosition:null,myConfirmationState:'accepted'});
 expect(candidate.pragma('foreign_key_check')).toEqual([]);
});

it('keeps a new group queue and confirmation state independent for the same account',()=>{
 const db=openDatabase(':memory:');cleanup.push(db);fixture(db);
 migrateGroupIsolation(db,{sourceId:'list-isolation',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const a=requireGroupMember(db,groupId,'alice'),before=listGroupActivities(db,a,1,'upcoming',time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 db.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
   VALUES(?,'b-event','alice','B 活動','其他','地點','2099-12-12T06:00:00Z','2099-12-11T06:00:00Z',1,'',?)`).run(b,time.toISOString());
 db.prepare(`INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at)
   VALUES(?,'b-party','b-event','alice','individual',?)`).run(b,time.toISOString());
 db.prepare(`INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,payer_kind,status,confirmation_state,created_at,updated_at)
   VALUES(?,'b-person','b-event','alice','alice','b-party','本人','self','waiting','declined',?,?)`).run(b,time.toISOString(),time.toISOString());
 expect(listGroupActivities(db,requireGroupMember(db,b,'alice'),1,'upcoming',time).events[0])
   .toMatchObject({myRegistration:'waiting',myWaitingPosition:1,myConfirmationState:'declined'});
 expect(listGroupActivities(db,a,1,'upcoming',time)).toEqual(before);
 expect(listMyGroupActivities(db,a,1,time).events.every(e=>e.id!=='b-event')).toBe(true);
 expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('retains the original draft-list access for a member without music while protecting activity details and other groups',async()=>{
 const source=openDatabase(':memory:');cleanup.push(source);fixture(source);
 source.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(time.toISOString());
 const candidate=new Database(source.serialize());cleanup.push(candidate);candidate.pragma('foreign_keys=ON');
 migrateGroupIsolation(candidate,{sourceId:'draft-list-parity',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const options={origin:'https://draft-list.invalid',now:()=>time,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const old=createApp({...options,db:source}),group=createGroupRehearsalApp({...options,db:candidate}).app;
 const headers={cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')};
 const path='/api/v2/groups/'+groupId;
 try{
  await old.ready();await group.ready();
  const original=await old.inject({url:'/api/v2/me/activity-drafts',headers});
  const actual=await group.inject({url:path+'/me/activity-drafts',headers});
  expect(original.statusCode).toBe(200);expect(actual.statusCode).toBe(200);expect(actual.json()).toEqual(original.json());
  expect(actual.json().drafts.map((draft:{id:string})=>draft.id)).toEqual(['draft']);
  expect((await group.inject({url:path+'/activities/draft/draft',headers})).statusCode).toBe(403);
  expect((await group.inject({url:path+'/me/activity-drafts'})).statusCode).toBe(401);
  const b=provisionGroup(candidate,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
  candidate.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at,lifecycle)
    VALUES(?,'b-draft','alice','B 草稿','其他','地點','2099-12-12T06:00:00Z','2099-12-11T06:00:00Z',1,'',?,'draft')`).run(b,time.toISOString());
  expect((await group.inject({url:path+'/me/activity-drafts',headers})).json()).toEqual(original.json());
  expect((await group.inject({url:'/api/v2/groups/'+b+'/me/activity-drafts',headers})).json().drafts.map((draft:{id:string})=>draft.id)).toEqual(['b-draft']);
  expect((await group.inject({url:'/api/v2/groups/'+b+'/me/activity-drafts',headers:{cookie:'kanban_session=fixture-bob','x-account-scope':accountScope('bob')}})).statusCode).toBe(404);
  expect(candidate.pragma('foreign_key_check')).toEqual([]);
 }finally{await old.close();await group.close();}
});
