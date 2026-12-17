import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import Database from 'better-sqlite3';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createApp,hash} from './app';
import {createGroupApplication} from './group-application';
import {accountScope} from './security';
import {MemberObservation} from '../../bot/src/member-observation';
import {loadBotConfig} from '../../bot/src/config';
import {createBotObserver} from '../../bot/src/observability';

const cleanups:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
const groupId='g_'+'a'.repeat(32),origin='https://admission-parity.invalid';

async function setup(users=0){
 const root=mkdtempSync(join(tmpdir(),'admission-parity-')),old=openDatabase(':memory:');fixture(old);
 old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')").run();
 for(let i=0;i<users;i++){
  const id='allowed-'+String(i).padStart(2,'0');
  old.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(id,hash(id),id,'before');
  old.prepare("INSERT INTO external_identities VALUES('qq','12345',?,?,?,'before')").run(i.toString(16).padStart(32,'0'),id,id);
 }
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');
 let time=new Date('2026-12-15T12:00:00.000Z'),seq=0;
 migrateGroupIsolation(db,{sourceId:'current-admission-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const config=loadBotConfig({QQBOT_APP_ID:'synthetic-bot',QQBOT_APP_SECRET:'synthetic',KANBAN_DB:join(root,'site.sqlite3'),KANBAN_BOT_GROUP:'synthetic-group',KANBAN_BOT_LOG_DIR:join(root,'logs'),KANBAN_BOT_MEMBER_OBSERVE:'1',KANBAN_BOT_BOUND_QQ_APP_ID:'12345'});
 const store=new MemberObservation(config,createBotObserver(()=>{}),()=>time);
 store.state({connected:true,last_ack:null,last_ready:null,sequence:null,reconnects:0});
 const groupAdmission={mode:'enforce' as const,directory:join(config.logDirectory,'membership-observation'),appId:config.appId,clientId:'12345',group:config.group,since:time.toISOString()};
 const frontendRoot=join(root,'frontend'),directory=join(frontendRoot,'releases','fixture');mkdirSync(directory,{recursive:true});
 writeFileSync(join(directory,'frontend-release.json'),JSON.stringify({version:1,source:'origin-main',commit:'b'.repeat(40),tree:'c'.repeat(40),apiCommit:'a'.repeat(40),buildId:hash('auth-shell')}));
 writeFileSync(join(directory,'index.html'),`<html lang="zh-Hant"><head><meta name="qgroup-build" content="${hash('auth-shell')}" /></head><body>auth-shell</body></html>`);symlinkSync(directory,join(frontendRoot,'current'));
 const options={origin,now:()=>time,csrfSecret:'admission-parity',qq:{clientId:'12345',authorize:()=>'',exchange:async()=>({subject:'A'.repeat(32),nickname:'QQ',avatarUrl:'',unionId:''})},groupAdmission,frontendRoot,
  runtimeInfo:{service:'web' as const,runtime:'typescript' as const,version:1 as const,source:'origin-main' as const,commit:'a'.repeat(40),tree:'d'.repeat(40)},pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const native=createApp({...options,db:old}),candidate=createGroupApplication({...options,db}).app;
 await native.ready();await candidate.ready();
 cleanups.push(async()=>{await candidate.close();await native.close();store.close();db.close();old.close();rmSync(root,{recursive:true,force:true});});
 function event(type:string,member='person',subject='A'.repeat(32)){
  seq++;store.record({op:0,t:type,s:seq,id:'event-'+seq,d:{group_openid:config.group,member_openid:member,union_openid:subject,timestamp:Math.floor(time.getTime()/1000),author:{member_openid:member,union_openid:subject}}});
 }
 function bind(){for(const database of[old,db])database.prepare("INSERT INTO external_identities VALUES('qq','12345',?,'bob','QQ','before')").run('A'.repeat(32));}
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 async function compare(url:string,user='alice'){
  const expected=await native.inject({url,headers:headers(user)}),actual=await candidate.inject({url,headers:headers(user)});
  expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
  for(const key of['content-type','cache-control','vary'])expect(actual.headers[key]).toEqual(expected.headers[key]);
  return actual;
 }
 return{old,db,store,native,candidate,event,bind,headers,compare,advance:()=>{time=new Date(time.getTime()+1000);},now:()=>time};
}

it.each(['qq_required','pending','removed','unavailable'] as const)('keeps the original QQ confirmation shell accessible for %s without granting protected operations',async state=>{
 const s=await setup();if(state!=='qq_required')s.bind();
 if(state==='removed'){s.event('GROUP_MEMBER_ADD');s.advance();s.event('GROUP_MEMBER_REMOVE');}
 if(state==='unavailable')s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});
 for(const app of[s.native,s.candidate])expect((await app.inject({url:'/api/v2/session',headers:s.headers('bob')})).json().groupAccess.state).toBe(state);
 for(const url of['/auth/confirm','/auth/confirm?status=invalid'])expect((await s.compare(url,'bob')).statusCode).toBe(200);
 for(const url of['/api/v2/activities','/api/v2/me/music','/auth/confirm/other']){
  const response=await s.compare(url,'bob');expect(response.json().code).toBe('GROUP_ACCESS_REQUIRED');
 }
});

it('keeps original admission filters, ordering, pagination, blacklist and durable offline results while excluding a later foreign group',async()=>{
 const s=await setup(23);
 for(let i=0;i<23;i++)s.event('GROUP_MESSAGE_CREATE','allowed-'+String(i).padStart(2,'0'),i.toString(16).padStart(32,'0'));
 let response=await s.compare('/api/v2/admin/users?access=allowed');expect(response.json().total).toBe(23);expect(response.json().users).toHaveLength(20);
 response=await s.compare('/api/v2/admin/users?access=allowed&offset=20');expect(response.json().users.map((u:{id:string})=>u.id)).toEqual(['allowed-20','allowed-21','allowed-22']);
 expect((await s.compare('/api/v2/admin/users?access=allowed&search=allowed-22')).json().total).toBe(1);
 for(const database of[s.old,s.db])database.prepare('INSERT INTO panel_blacklist VALUES(?,1,1,?)').run('allowed-00',s.now().toISOString());
 expect((await s.compare('/api/v2/admin/users?access=blocked')).json().users[0]).toMatchObject({id:'allowed-00',blacklistedAt:s.now().toISOString()});
 s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});
 response=await s.compare('/api/v2/admin/users?access=allowed');expect(response.json().total).toBe(22);expect(response.json().admission.available).toBe(false);
 for(const database of[s.old,s.db])database.exec("INSERT INTO privacy_requests(id,user_id,note,status,created_at,updated_at) VALUES('closing','allowed-00','','pending','before','before')");
 expect((await s.compare('/api/v2/admin/users?access=blocked')).json().total).toBe(0);
 expect((await s.compare('/api/v2/admin/users?access=forged')).statusCode).toBe(400);
 s.db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run('foreign',hash('foreign'),'foreign','before');
 provisionGroup(s.db,{name:'其他群',adminUserIds:['foreign']},'offline:unit',s.now());
 expect((await s.candidate.inject({url:'/api/v2/admin/users?search=foreign',headers:s.headers()})).json().total).toBe(0);
 expect((await s.candidate.inject({url:'/api/v2/admin/users?access=allowed',headers:s.headers('bob')})).statusCode).toBe(403);
});
