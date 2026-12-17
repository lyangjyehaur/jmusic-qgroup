import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import Database from 'better-sqlite3';
import {afterEach,expect,it,vi} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {GroupNameWebhook,webhookMAC} from './group-name-webhook';
import {createOriginalGroupNameWebhook} from './group-original-name-webhook';

const cleanups:(()=>void)[]=[],groupId='g_'+'a'.repeat(32),secret='1'.repeat(64),stamp=new Date('2026-12-13T00:00:00Z');
afterEach(()=>{for(const close of cleanups.splice(0).reverse())close();vi.useRealTimers();});
function setup(){
 vi.useFakeTimers();vi.setSystemTime(stamp);
 const root=mkdtempSync(join(tmpdir(),'qgroup-original-name-')),old=openDatabase(':memory:');fixture(old);
 old.exec("UPDATE events SET bot_enabled=1 WHERE id IN ('listen','invite','draft')");
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-name-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},stamp);
 cleanups.push(()=>{db.close();old.close();rmSync(root,{recursive:true,force:true});});
 const fingerprint=createHash('sha256').update(JSON.stringify(old.prepare("SELECT id,location,starts_at,duration_hours,lifecycle,status,archived_at FROM events WHERE visibility='public' AND lifecycle!='draft' AND status!='deleted' AND bot_enabled=1 ORDER BY id").all())).digest('hex');
 const initial={version:1,fingerprint,pendingId:'11111111-2222-4333-8444-555555555555',deliveredAt:null};
 const config=(name:string)=>({url:'http://127.0.0.1:3002/activity-changed',secret,stateFile:join(root,name+'.json')});
 for(const name of ['old','new'])writeFileSync(config(name).stateFile,JSON.stringify(initial)+'\n',{mode:0o600});
 const read=(name:string)=>JSON.parse(readFileSync(config(name).stateFile,'utf8'));
 const sent:unknown[]=[];
 const fetcher:typeof fetch=async(url,input)=>{
  const headers=new Headers(input!.headers),body=String(input!.body);
  sent.push({url,method:input!.method,body,headers:[...headers],redirect:input!.redirect});
  return new Response(null,{status:202,headers:{'x-reminder-ack':webhookMAC(secret,headers.get('x-reminder-timestamp')!,body,true)}});
 };
 const reference=new GroupNameWebhook(old,config('old'),()=>{},fetcher),candidate=createOriginalGroupNameWebhook(db,config('new'),()=>{},fetcher);
 cleanups.push(()=>{reference.close();candidate.close();});
 return {old,db,config,read,sent,fetcher,reference,candidate,initial};
}
it('continues the exact pending v1 state and signed request after migration without new configuration',async()=>{
 const s=setup();s.reference.observe();s.candidate.observe();expect(s.read('new')).toEqual(s.read('old'));
 await s.reference.deliver();await s.candidate.deliver();expect(s.sent).toHaveLength(2);expect(s.sent[1]).toEqual(s.sent[0]);
 expect(s.read('new')).toEqual(s.read('old'));expect(s.read('new').pendingId).toBeNull();
});
it('keeps failed acknowledgement retryable across restart with the original state and payload',async()=>{
 const s=setup();s.candidate.close();
 const failed=createOriginalGroupNameWebhook(s.db,s.config('new'),()=>{},async()=>new Response(null,{status:202}));cleanups.push(()=>failed.close());
 failed.observe();await failed.deliver();expect(s.read('new').pendingId).toBe(s.initial.pendingId);failed.close();
 const restarted=createOriginalGroupNameWebhook(s.db,s.config('new'),()=>{},s.fetcher);cleanups.push(()=>restarted.close());
 restarted.observe();await restarted.deliver();await s.reference.deliver();expect(s.sent[0]).toEqual(s.sent[1]);expect(s.read('new')).toEqual(s.read('old'));
});
it('excludes another group from the original fingerprint and never turns its changes into original invalidations',async()=>{
 const s=setup();await s.reference.deliver();await s.candidate.deliver();
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',stamp).id;
 const row={...(s.db.prepare("SELECT * FROM events WHERE group_id=? AND id='listen'").get(groupId) as Record<string,unknown>),group_id:other,id:'other-listen',invite_token:null};
 s.db.prepare('INSERT INTO events('+Object.keys(row).map(name=>'"'+name+'"').join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));
 s.db.prepare("UPDATE events SET location='其他群地點',bot_enabled=1 WHERE group_id=?").run(other);
 s.candidate.observe();expect(s.read('new')).toEqual(s.read('old'));await s.candidate.deliver();expect(s.sent).toHaveLength(2);
 for(const db of [s.old,s.db])db.prepare("UPDATE events SET location='原群地點' WHERE id='listen'").run();
 s.reference.observe();s.candidate.observe();expect(s.read('new').fingerprint).toBe(s.read('old').fingerprint);expect(s.read('new').pendingId).toBeTruthy();
});
it('retains pending evidence and suppresses delivery after the original group is disabled or storage requires recovery',async()=>{
 for(const change of ['disabled','recovery']){
  const s=setup();if(change==='disabled')s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(groupId);else s.db.prepare('UPDATE rebuild_storage SET recovery_required=1').run();
  s.candidate.observe();await s.candidate.deliver();expect(s.sent).toEqual([]);expect(s.read('new').pendingId).toBe(s.initial.pendingId);
 }
});
