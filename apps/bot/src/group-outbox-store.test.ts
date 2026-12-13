import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,configureGroupBotBinding,requirePlatformRole,requireGroupMember,enqueueGroupDelivery,type DB} from '@qgroup/database';
import {defaultBotPolicy} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {claimGroupOutbox,ownsGroupOutbox,renewGroupOutbox,markGroupOutbox,groupOutboxContext,type GroupOutboxRow} from './group-outbox-store';
const a='g_'+'a'.repeat(32),time=new Date('2026-12-06T08:00:00Z');
const databases:DB[]=[];afterEach(()=>{for(const db of databases.splice(0))db.close();});
function setup(){
 const db=openDatabase(':memory:');databases.push(db);fixture(db);
 db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false})));
 db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES('listen','activity_published','legacy','group','original-source','{}','pending',?)").run(time.toISOString());
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')").run();
 const platform=requirePlatformRole(db,'alice','group_operations'),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id,c=provisionGroup(db,{name:'C',adminUserIds:['alice']},'offline:unit',time).id;
 for(const id of [b,c]){
  db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false})),id);
  db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at) VALUES(?,?,'alice',?,'其他','test','2099-12-12T00:00:00Z','2099-12-11T00:00:00Z',8,'','unit')").run(id,id===b?'event-b':'event-c',id===b?'B':'C');
 }
 const bind=(id:string,revision=0,target=id,appId='app')=>configureGroupBotBinding(db,platform,id,{provider:'qq',appId,platformGroupId:target,qqGroupNumber:null,status:'active',revision},time);
 for(const id of [a,b,c])bind(id);
 const enqueue=(id:string,key:string,dueAt?:Date)=>{
  enqueueGroupDelivery(db,requireGroupMember(db,id,'alice'),{entity:{kind:'activity',id:id===a?'listen':id===b?'event-b':'event-c'},kind:'activity_published',channel:'group',payload:{text:id+' '+key},factKey:key,dueAt},time);
  return (db.prepare('SELECT id FROM bot_outbox WHERE group_id=? ORDER BY id DESC LIMIT 1').get(id) as {id:number}).id;
 };
 const rows=(id:string)=>db.prepare('SELECT * FROM bot_outbox WHERE group_id=? ORDER BY id').all(id);
 return {db,b,c,bind,enqueue,rows};
}

it('interleaves groups across batches and persists fair turns for batch one and an unchanged clock',()=>{
 const s=setup();for(const id of [a,s.b,s.c])for(let i=0;i<5;i++)s.enqueue(id,String(i));
 const first=claimGroupOutbox(s.db,'app',time,6);
 expect(first.slice(0,3).map(r=>r.group_id).sort()).toEqual([a,s.b,s.c].sort());expect(first.slice(3).map(r=>r.group_id).sort()).toEqual([a,s.b,s.c].sort());
 for(const row of first)expect(markGroupOutbox(s.db,row,time,'sent','',{sent:true})).toBe(true);
 const next=Array.from({length:3},()=>claimGroupOutbox(s.db,'app',time,1)[0]!);
 expect(new Set(next.map(r=>r.group_id)).size).toBe(3);
 expect(s.db.prepare('SELECT COUNT(DISTINCT claim_sequence) AS n FROM group_bot_runtime').get()).toEqual({n:3});
 expect(Object.isFrozen(next[0])).toBe(true);
});

it('never reclaims sending, sent, simulated, failed or unadopted legacy work',()=>{
 const s=setup();for(const [i,status] of ['sending','sent','skipped','failed'].entries()){
  const id=s.enqueue(s.b,String(i));s.db.prepare("UPDATE bot_outbox SET status=?,claimed_at='2000-01-01T00:00:00Z',simulated_at=? WHERE group_id=? AND id=?").run(status,status==='skipped'?'unit':null,s.b,id);
 }
 const before=s.rows(s.b),sourceBefore=s.rows(a);expect(claimGroupOutbox(s.db,'app',time,100,60)).toEqual([]);
 expect(s.rows(s.b)).toEqual(before);expect(s.rows(a)).toEqual(sourceBefore);
});

it('respects future due and retry instants, app and active binding ownership',()=>{
 const s=setup();s.enqueue(a,'future',new Date(time.getTime()+1000));const delayed=s.enqueue(s.b,'retry');
 s.db.prepare('UPDATE bot_outbox SET retry_at=? WHERE group_id=? AND id=?').run(new Date(time.getTime()+1000).toISOString(),s.b,delayed);
 s.enqueue(s.c,'foreign');s.bind(s.c,1,s.c,'other-app');
 const before=[s.rows(a),s.rows(s.b),s.rows(s.c)];expect(claimGroupOutbox(s.db,'app',time,100)).toEqual([]);
 expect([s.rows(a),s.rows(s.b),s.rows(s.c)]).toEqual(before);
 expect(claimGroupOutbox(s.db,'app',new Date(time.getTime()+1000),100).map(r=>r.group_id).sort()).toEqual([a,s.b].sort());
});

it('requires a sealed claim, its database, exact intent and fixed app/binding for context and state updates',()=>{
 const s=setup();s.enqueue(a,'one');s.enqueue(s.b,'two');s.db.prepare('UPDATE group_bot_runtime SET claim_sequence=1 WHERE group_id=?').run(s.b);const beforeB=s.rows(s.b),row=claimGroupOutbox(s.db,'app',time,1)[0]!;
 const forged={...row} as GroupOutboxRow;
 expect(()=>ownsGroupOutbox(s.db,forged)).toThrow('Sealed');expect(()=>markGroupOutbox(s.db,forged,time,'sent')).toThrow('Sealed');
 const other=openDatabase(':memory:');databases.push(other);expect(()=>renewGroupOutbox(other,row,time)).toThrow();
 expect(()=>groupOutboxContext(s.db,'other-app',row)).toThrow('Foreign');expect(groupOutboxContext(s.db,'app',row).groupId).toBe(row.group_id);
 expect(renewGroupOutbox(s.db,row,time)).toBe(true);expect(ownsGroupOutbox(s.db,row)).toBe(true);
 expect(markGroupOutbox(s.db,row,time,'pending','retry',{failure:true,retryAt:new Date(time.getTime()+5000).toISOString()})).toBe(true);
 expect(ownsGroupOutbox(s.db,row)).toBe(false);expect(markGroupOutbox(s.db,row,time,'sent')).toBe(false);
 expect(s.rows(s.b)).toEqual(beforeB);
});

it('keeps a fixed claim capable of closing its work after rebinding without granting send authority',()=>{
 const s=setup();s.enqueue(a,'one');const row=claimGroupOutbox(s.db,'app',time,1)[0]!;
 s.bind(a,1,'changed');expect(()=>groupOutboxContext(s.db,'app',row)).toThrow();
 expect(markGroupOutbox(s.db,row,time,'skipped','binding changed')).toBe(true);
 const result=s.rows(a).find((r:any)=>r.id===row.id) as any;expect(result.target).toBe(a);expect(result.status).toBe('skipped');
 s.enqueue(a,'new');const latest=claimGroupOutbox(s.db,'app',time,1)[0]!;expect(latest.target).toBe('changed');
});

it('contains malformed notification metadata within its group instead of poisoning another group batch',()=>{
 const s=setup();const bad=Number(s.db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(?,'listen','activity_published','malformed','group',?,'{}','pending',?)").run(a,a,time.toISOString()).lastInsertRowid);
 s.db.prepare("INSERT INTO group_delivery_contracts VALUES(?,?,'qq','app',?,1,1,?)").run(a,bad,a,time.toISOString());s.enqueue(s.b,'good');
 const rows=claimGroupOutbox(s.db,'app',time,100);expect(rows.map(r=>r.group_id)).toEqual([s.b]);
 expect(s.db.prepare('SELECT status,attempts FROM bot_outbox WHERE group_id=? AND id=?').get(a,bad)).toEqual({status:'failed',attempts:0});
 const source=s.rows(a)[0] as any;expect(source.status).toBe('pending');
});

it('rolls back all claims and fair turns on a writer failure and refuses recovery candidates',()=>{
 const s=setup();s.enqueue(a,'one');s.enqueue(s.b,'two');const before=[s.rows(a),s.rows(s.b),s.db.prepare('SELECT * FROM group_bot_runtime ORDER BY group_id').all()];
 s.db.exec("CREATE TRIGGER fail_claim BEFORE UPDATE OF status ON bot_outbox WHEN NEW.status='sending' BEGIN SELECT RAISE(ABORT,'unit failure'); END");
 expect(()=>claimGroupOutbox(s.db,'app',time,100)).toThrow('unit failure');expect([s.rows(a),s.rows(s.b),s.db.prepare('SELECT * FROM group_bot_runtime ORDER BY group_id').all()]).toEqual(before);
 s.db.exec('DROP TRIGGER fail_claim');s.db.prepare('UPDATE rebuild_storage SET recovery_required=1').run();expect(()=>claimGroupOutbox(s.db,'app',time,100)).toThrow('Recovery');
});
