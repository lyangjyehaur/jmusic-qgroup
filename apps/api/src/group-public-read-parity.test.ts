import {afterEach,expect,it} from 'vitest';
import {isDeepStrictEqual} from 'node:util';
import Database from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicMusicCatalogGroup,updateGroupPolicy} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {adminCatalogFixture} from '../testsupport/admin-catalog-fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,hash} from './security';
import {groupCatalog,getGroupProfile} from './group-music-repository';

const groupId='g_'+'a'.repeat(32),time=new Date('2026-12-10T00:22:37Z');
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(enabled:boolean){
 const source=openDatabase(':memory:');fixture(source);adminCatalogFixture(source);
 source.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice',time.toISOString());
 source.prepare('INSERT INTO users VALUES(?,?,?,?)').run('empty',hash('fixture-empty'),'未填成分',time.toISOString());
 source.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-empty'),'empty',time.toISOString());
 source.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,?,?)").run(Number(enabled),time.toISOString());
 const db=new Database(source.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'public-read-parity',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const options={origin:'https://read-parity.invalid',now:()=>time,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const old=createApp({...options,db:source}),app=createGroupRehearsalApp({...options,db}).app;
 cleanup.push(async()=>{await old.close();await app.close();source.close();db.close();});
 await old.ready();await app.ready();return {source,db,old,app};
}

it('preserves anonymous catalog and entry responses with the activity music gate enabled',async()=>{
 const s=await setup(true);
 for(const actor of identities)for(const path of ['/music/catalog','/music/entries']){
  const old=await s.old.inject({url:'/api/v2'+path,headers:actor.headers}),actual=await s.app.inject({url:'/api/v2/groups/'+groupId+path,headers:actor.headers});
  expect(old.statusCode).toBe(200);expect(actual.statusCode).toBe(200);expect(actual.json()).toEqual(old.json());
 }
 const publicContext=requirePublicMusicCatalogGroup(s.db,groupId);
 expect(groupCatalog(s.db,publicContext).entries.length).toBeGreaterThan(0);
 expect(()=>getGroupProfile(s.db,publicContext)).toThrow();
 const b=provisionGroup(s.db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 expect((await s.app.inject('/api/v2/groups/'+b+'/music/entries')).statusCode).toBe(404);
 const before=(await s.app.inject('/api/v2/groups/'+groupId+'/music/entries')).json();
 s.db.prepare("INSERT INTO music_entries VALUES(?,'b-only','B 私有詞條','sub')").run(b);
 expect((await s.app.inject('/api/v2/groups/'+groupId+'/music/entries')).json()).toEqual(before);
 updateGroupPolicy(s.db,requireGroupMember(s.db,groupId,'alice'),{revision:1,policy:{publicMusicCatalog:false}},time);
 expect(()=>groupCatalog(s.db,publicContext)).toThrow();
 expect((await s.app.inject('/api/v2/groups/'+groupId+'/music/entries')).statusCode).toBe(404);
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

const invalidQueries=[
 '/activities?page=0','/me/activities?page=0','/activities/participation?year=bad',
 '/me/participation?year=bad','/activities/listen/history?before=bad',
 '/activities/listen/rooms/history?before=bad','/activities/listen/settlement/history?before=bad',
 '/time-polls?page=0','/music/matches?sort=bad','/music/circles?minLink=bad',
 '/music/shouts?offset=-1','/music/shouts/history?limit=0','/music/trend/members?unexpected=1',
];
const identities=[
 {label:'anonymous',headers:{}},
 {label:'expired',headers:{cookie:'kanban_session=expired','x-account-scope':'expired'}},
 {label:'empty',headers:{cookie:'kanban_session=fixture-empty','x-account-scope':accountScope('empty')}},
 {label:'member',headers:{cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')}},
 {label:'changed',headers:{cookie:'kanban_session=fixture-alice','x-account-scope':'wrong'}},
 {label:'missing scope',headers:{cookie:'kanban_session=fixture-alice'}},
];
it.each([true,false])('preserves original authorization and invalid-query precedence when the gate is %s',async enabled=>{
 const s=await setup(enabled);let address=0;const differences:unknown[]=[];
 for(const actor of identities)for(const path of invalidQueries){
  const options={headers:actor.headers,remoteAddress:'127.8.0.'+(++address)},old=await s.old.inject({url:'/api/v2'+path,...options});
  const actual=await s.app.inject({url:'/api/v2/groups/'+groupId+path,...options});
  const expected={status:old.statusCode,body:old.json()},result={status:actual.statusCode,body:actual.json()};
  if(!isDeepStrictEqual(expected,result))differences.push({actor:actor.label,path,expected,actual:result});
 }
 expect(differences).toEqual([]);
 expect(s.db.prepare('SELECT count(*) n FROM groups').get()).toEqual({n:1});
});
