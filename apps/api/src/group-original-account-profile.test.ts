import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,updateGroupNickname} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {fixture} from '../testsupport/fixture';
import {hash,accountScope} from './security';

const cleanup:(()=>Promise<void>)[]=[],groupId='g_'+'a'.repeat(32),origin='https://rebuild.example',time=new Date('2026-12-11T00:00:00.000Z');
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const old=openDatabase(':memory:');fixture(old);
 old.prepare("INSERT INTO account_audit(id,user_id,action,details_json,created_at) VALUES(17,'alice','nickname_changed','{}','unit')").run();
 old.prepare("INSERT INTO account_audit(id,user_id,action,details_json,created_at) VALUES(31,'bob','nickname_changed','{}','unit')").run();
 const reference=createApp({db:old,origin,now:()=>time,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false});await reference.ready();
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'offline-original-account-read',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const {app}=createGroupRehearsalApp({db,origin,now:()=>time,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false});await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 const pair=async(url='/api/v2/me/profile',h:Record<string,string>=headers(),method:'GET'|'HEAD'='GET')=>{
  const before=old.serialize(),current=db.serialize(),expected=await reference.inject({url,headers:h,method}),actual=await app.inject({url,headers:h,method});
  expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
  for(const name of ['content-type','content-length','cache-control'])expect(actual.headers[name]).toEqual(expected.headers[name]);
  expect(old.serialize()).toEqual(before);expect(db.serialize()).toEqual(current);return actual;
 };
 return {old,db,app,reference,headers,pair};
}
it('retains original nickname audit revisions, ignored query, HEAD and denial order without writes',async()=>{
 const s=await setup();
 expect((await s.pair()).json()).toEqual({nickname:'小青',revision:17});
 expect((await s.pair('/api/v2/me/profile',s.headers('bob'))).json()).toEqual({nickname:'小白',revision:31});
 await s.pair('/api/v2/me/profile',s.headers(),'HEAD');
});
it.each(['/api/v2/me/profile?extra=1','/api/v2/me/profile?groupId='+groupId,'/api/v2/me/profile?nickname=other'])('retains the ignored original query: %s',async url=>{const s=await setup();await s.pair(url);});
it.each(['anonymous','missing-scope','stale-scope','expired-cookie','other-origin'])('retains the original authority result: %s',async kind=>{
 const s=await setup(),h:Record<string,string>=kind==='anonymous'?{}:kind==='missing-scope'?{cookie:'kanban_session=fixture-alice'}:kind==='stale-scope'?{...s.headers(),'x-account-scope':'stale'}:kind==='expired-cookie'?{...s.headers(),cookie:'kanban_session=missing'}:{...s.headers(),origin:'https://other.example'};
 await s.pair('/api/v2/me/profile',h);
});
it('uses original group nickname and the retained audit ID without accepting another group selector',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',time).id;
 const context=requireGroupMember(s.db,other,'alice'),profile=s.db.prepare('SELECT revision FROM group_member_profiles WHERE group_id=? AND user_id=?').get(other,'alice') as {revision:number};
 updateGroupNickname(s.db,context,{nickname:'其他群稱呼',revision:profile.revision},time);
 s.db.prepare("UPDATE users SET nickname='全域身份稱呼' WHERE id='alice'").run();
 const before=s.db.serialize(),response=await s.app.inject({url:'/api/v2/me/profile?groupId='+other,headers:{...s.headers(),'x-group-id':other,'x-group-scope':hash('foreign')}});
 expect(response.statusCode,response.body).toBe(200);expect(response.json()).toEqual({nickname:'小青',revision:17});expect(s.db.serialize()).toEqual(before);
});
it('requires current original membership and never returns a foreign-only account profile',async()=>{
 const s=await setup(),id='foreign-'+randomUUID();
 s.db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(id,hash('foreign-account'),'其他群使用者',time.toISOString());
 s.db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-'+id),id,time.toISOString());
 provisionGroup(s.db,{name:'其他群',adminUserIds:[id]},'offline:unit',time);
 const before=s.db.serialize(),response=await s.app.inject({url:'/api/v2/me/profile',headers:s.headers(id)});
 expect(response.statusCode).toBe(404);expect(response.body).not.toContain('其他群使用者');expect(s.db.serialize()).toEqual(before);
});
it('preserves original closed-account and switched-session refusals',async()=>{
 const s=await setup();
 for(const db of [s.old,s.db])db.prepare("UPDATE browser_sessions SET user_id='bob' WHERE token_hash=?").run(hash('fixture-alice'));
 expect((await s.pair()).statusCode).toBe(409);
 for(const db of [s.old,s.db]){db.prepare("UPDATE browser_sessions SET user_id='alice' WHERE token_hash=?").run(hash('fixture-alice'));db.prepare("INSERT INTO privacy_requests VALUES('offline-closed','alice','pending','unit','unit','')").run();}
 expect((await s.pair()).statusCode).toBe(401);
});
