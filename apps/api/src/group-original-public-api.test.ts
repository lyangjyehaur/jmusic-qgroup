import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupApplication} from './group-application';
import {createOriginalPublicSource,originalPublicGroup,type OriginalPublicSource} from './group-original-public-source';

const cleanups:(()=>Promise<void>)[]=[],groupId='g_'+'a'.repeat(32),id='0123456789abcdef',otherId='1111111111111111',key='original-partner-key-'+'a'.repeat(32),time=new Date('2026-12-13T00:00:00Z'),origin='https://original-public.invalid';
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
async function setup(){
 const root=mkdtempSync(join(tmpdir(),'qgroup-original-public-')),old=openDatabase(join(root,'old.sqlite'));fixture(old);
 const row={...(old.prepare("SELECT * FROM events WHERE id='listen'").get() as Record<string,unknown>),id,invite_token:null};
 const insert=(db:Database.Database,value:Record<string,unknown>)=>db.prepare('INSERT INTO events('+Object.keys(value).map(name=>'"'+name+'"').join(',')+') VALUES('+Object.keys(value).map(()=>'?').join(',')+')').run(...Object.values(value));insert(old,row);
 old.prepare("INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('original-public-party',?,'alice','individual','before')").run(id);
 for(const [i,userId] of ['alice','bob'].entries())old.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,payer_kind,status,created_at,updated_at) VALUES(?,?,'alice',?,'original-public-party',?,'self','confirmed','before','before')").run(String(i+1).repeat(16),id,userId,userId);
 old.prepare('INSERT INTO event_room_plans VALUES(?,1,?,?)').run(id,JSON.stringify([{id:'original-room',name:'原房',person_ids:['1'.repeat(16),'2'.repeat(16)]}]),'before');
 const path=join(root,'new.sqlite');writeFileSync(path,old.serialize());const db=new Database(path);db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-public-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const options={origin,now:()=>time,publicAPIKeys:()=>key,pairedBackupScheduling:false};
 const reference=createApp({...options,db:old}),candidate=createGroupApplication({...options,db}).app;
 const clock=(globalThis as Record<symbol,unknown>)[Symbol.for('qgroup.isolated.native-http-clock.v1')] as {now:number}|undefined;if(clock)clock.now=time.getTime();
 await reference.ready();await candidate.ready();cleanups.push(async()=>{await candidate.close();await reference.close();db.close();old.close();rmSync(root,{recursive:true,force:true});});
 const pair=async(url:string,headers:Record<string,string>={authorization:'Bearer '+key},method:'GET'|'HEAD'|'POST'|'OPTIONS'='GET')=>{
  const before=old.serialize(),after=db.serialize(),a=await reference.inject({url,headers,method}),b=await candidate.inject({url,headers,method});
  expect({statusCode:b.statusCode,body:b.body,headers:b.headers},JSON.stringify({reference:{statusCode:a.statusCode,body:a.body,headers:a.headers},candidate:{statusCode:b.statusCode,body:b.body,headers:b.headers}})).toEqual({statusCode:a.statusCode,body:a.body,headers:a.headers});
  // Buffer.equals compares every SQLite byte directly without recursively visiting each byte.
  expect(old.serialize().equals(before),'Original SQLite bytes changed').toBe(true);expect(db.serialize().equals(after),'Candidate SQLite bytes changed').toBe(true);return b;
 };
 return {old,db,candidate,pair,insert,row};
}
it('keeps the v1 URL, original key, full responses, pagination, participant order and room assignments',async()=>{
 const s=await setup();for(const url of ['/api/public/v1','/api/public/v1/events','/api/public/v1/events?limit=1&offset=1','/api/public/v1/events?status=open&lifecycle=scheduled','/api/public/v1/events/'+id,'/api/public/v1/events/'+id+'/participants','/api/public/v1/events/'+id+'/rooms'])expect((await s.pair(url)).statusCode).toBe(200);
 expect((await s.pair('/api/public/v1/events/'+id+'/participants')).json().participants.map((row:{user_id:string})=>row.user_id)).toEqual(['alice','bob']);
});
it('preserves invalid input, read-only methods, HEAD, OPTIONS and original authorization failures',async()=>{
 const s=await setup();for(const url of ['/api/public/v1/events?unknown=1','/api/public/v1/events?limit=1&limit=2','/api/public/v1/events?lifecycle=draft','/api/public/v1/events/0000000000000000','/api/public/v1/missing'])await s.pair(url);
 const headerCases:Record<string,string>[]=[{},{authorization:'Bearer wrong-key'},{authorization:'Bearer '+key,origin:'https://foreign.invalid'}];
 for(const headers of headerCases)await s.pair('/api/public/v1/events',headers);
 for(const method of ['HEAD','POST','OPTIONS'] as const)await s.pair('/api/public/v1/events',{authorization:'Bearer '+key},method);
});
it('does not grant an original key or caller group hints access to another group',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',time).id;
 s.insert(s.db,{...s.row,group_id:other,id:otherId,title:'其他群私人標記'});
 for(const url of ['/api/public/v1/events','/api/public/v1/events/'+otherId,'/api/public/v1/events/'+id+'/rooms']){const r=await s.pair(url,{authorization:'Bearer '+key,'x-group-id':other});expect(r.body).not.toContain('其他群私人標記');}
 expect((await s.candidate.inject({url:'/api/public/v2/groups/'+other+'/events',headers:{authorization:'Bearer '+key}})).statusCode).toBe(404);
});
it('requires a sealed original source and blocks recovered or disabled storage without leaking snapshots',async()=>{
 const s=await setup(),source=createOriginalPublicSource(s.db)!;expect(()=>originalPublicGroup(s.db,{} as OriginalPublicSource)).toThrow('Invalid');
 expect(originalPublicGroup(s.db,source)).toBe(groupId);s.db.prepare('UPDATE rebuild_storage SET recovery_required=1').run();
 const r=await s.candidate.inject({url:'/api/public/v1/events',headers:{authorization:'Bearer '+key}});expect(r.statusCode).toBe(503);expect(r.body).not.toContain(id);
 s.old.prepare('UPDATE rebuild_storage SET recovery_required=1').run();
 await s.pair('/api/public/v1/events',{},'OPTIONS');await s.pair('/api/public/v1/events',{});
 const active=await setup();active.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(groupId);
 const disabled=await active.candidate.inject({url:'/api/public/v1/events',headers:{authorization:'Bearer '+key}});expect(disabled.statusCode).toBe(503);expect(disabled.body).not.toContain(id);
});
