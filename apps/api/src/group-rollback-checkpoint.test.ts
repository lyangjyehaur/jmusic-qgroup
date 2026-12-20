import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {migrateGroupIsolation,openDatabase,provisionGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {groupErasureJournal} from './group-erasure-journal';
import {createGroupMusicPrivacy,groupErasureLineage} from './group-music-erasure';
import {hash} from './security';
import {captureGroupRollbackCheckpoint,verifyGroupRollbackCheckpoint} from '../../../tools/migration/group-rollback-checkpoint';
const a='g_'+'a'.repeat(32),now=new Date('2026-12-20T00:00:00Z'),close:(()=>void)[]=[];
afterEach(()=>{for(const cleanup of close.splice(0).reverse())cleanup();});
function setup(){
 const db=openDatabase(':memory:');close.push(()=>db.close());fixture(db);
 migrateGroupIsolation(db,{sourceId:'rollback-unit',groupId:a,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},now);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',now).id;
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'other-group','B only','sub')").run(b);
 for(const [i,status] of ['pending','sending','sent','failed','skipped','skipped'].entries())db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,status,attempts,retry_at,simulated_at,delivered_payload_json,created_at) VALUES(?,'listen','rollback',?,'disabled-local-target','{}',?,2,?,?,?,'after-switch')").run(a,'rollback-'+i,status,status==='failed'?'retry':null,i===4?'simulation':null,status==='sent'?'sent':null);
 return {db,b,journal:groupErasureJournal(db)};
}
function copy(image:Buffer){const db=new Database(image,{readonly:true});close.push(()=>db.close());return db;}
function all(db:DB){return Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name:string}[]).map(({name})=>[name,db.prepare('SELECT rowid,* FROM "'+name+'" ORDER BY rowid').safeIntegers(true).all()]));}
it('captures new original-group writes and all other groups without changing any source table or delivery state',()=>{
 const s=setup();s.db.prepare("UPDATE events SET title='after-switch activity' WHERE group_id=? AND id='listen'").run(a);
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'after-switch','新詞條','sub')").run(a);
 s.db.pragma('application_id=123');s.db.pragma('user_version=456');const before=all(s.db),raw=s.db.serialize();
 const result=captureGroupRollbackCheckpoint(s.db,s.journal),complete=copy(result.image),native=copy(result.native.image);
 expect(all(complete)).toEqual(before);expect(all(s.db)).toEqual(before);expect(s.db.serialize()).toEqual(raw);
 expect(native.prepare("SELECT title FROM events WHERE id='listen'").get()).toEqual({title:'after-switch activity'});
 expect(native.prepare("SELECT name FROM music_entries WHERE id='after-switch'").get()).toEqual({name:'新詞條'});
 expect(native.prepare("SELECT * FROM music_entries WHERE id='other-group'").all()).toEqual([]);
 expect(complete.prepare("SELECT name FROM music_entries WHERE group_id=? AND id='other-group'").get(s.b)).toEqual({name:'B only'});
 expect(native.prepare('SELECT rowid,* FROM bot_outbox ORDER BY rowid').safeIntegers(true).all()).toEqual(s.db.prepare('SELECT rowid,* FROM bot_outbox ORDER BY rowid').safeIntegers(true).all().map(row=>{const {group_id:_group,...native}=row as Record<string,unknown>;return native;}));
 expect(result.report).toMatchObject({allGroupsRetained:true,originalGroupProjectedFromLatestWrites:true,rollbackEligible:false});
});
it('keeps a frozen latest checkpoint while subsequent source writes remain intact',()=>{
 const s=setup(),result=captureGroupRollbackCheckpoint(s.db,s.journal);
 s.db.prepare("UPDATE events SET title='later than checkpoint' WHERE group_id=? AND id='listen'").run(a);
 expect(copy(result.native.image).prepare("SELECT title FROM events WHERE id='listen'").get()).not.toEqual({title:'later than checkpoint'});
 expect(s.db.prepare("SELECT title FROM events WHERE group_id=? AND id='listen'").get(a)).toEqual({title:'later than checkpoint'});
 expect(()=>s.db.transaction(()=>verifyGroupRollbackCheckpoint(s.db,result)).immediate()).toThrow('reconciliation failed');
});
it('retains signed erasure evidence and tombstones instead of reviving a post-switch deleted profile',()=>{
 const s=setup();s.db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,'new-profile','bob',0,'after-switch')").run(a);
 const privacy=createGroupMusicPrivacy(s.db,s.journal);s.db.transaction(()=>privacy.submit({version:4,kind:'group_music',lineageId:groupErasureLineage(s.db),groupId:a,actorRef:'account:bob',audience:'owner',command:'delete_profile',profiles:[{id:'new-profile',userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:now.toISOString(),secretHash:hash('secret'),signature:hash('signature')})).immediate();privacy.guard();
 const result=captureGroupRollbackCheckpoint(s.db,s.journal),native=copy(result.native.image);
 expect(result.journal).toHaveLength(1);expect(result.journal[0]).toHaveProperty('journalSignature');expect(result.native.journal).toEqual([]);
 expect(native.prepare("SELECT user_id,erased_at FROM music_profiles WHERE id='new-profile'").get()).toEqual({user_id:null,erased_at:now.toISOString()});
 expect(copy(result.image).prepare('SELECT * FROM group_erasure_results').all()).toEqual(s.db.prepare('SELECT * FROM group_erasure_results').all());
});
it('preserves exact integers, BLOB storage, rowids and high-water counters',()=>{
 const s=setup();s.db.prepare("INSERT INTO admin_audit(group_id,id,action,before_value,after_value,created_at) VALUES(?,?,'after-switch',-2,3,'kept')").run(a,9007199254740993n);
 s.db.prepare("INSERT INTO notifications(group_id,id,user_id,event_id,kind,message,created_at) VALUES(?,-8,'bob','listen','checkpoint',?,'after-switch')").run(a,Buffer.from([0,255,1]));
 s.db.prepare("UPDATE sqlite_sequence SET seq=? WHERE name='bot_outbox'").run(9223372036854775807n);
 const native=copy(captureGroupRollbackCheckpoint(s.db,s.journal).native.image);
 expect(native.prepare('SELECT id FROM admin_audit').safeIntegers(true).get()).toEqual({id:9007199254740993n});
 expect(native.prepare('SELECT rowid,message,typeof(message) AS storage FROM notifications WHERE id=-8').get()).toEqual({id:-8,message:Buffer.from([0,255,1]),storage:'blob'});
 expect(native.prepare("SELECT seq FROM sqlite_sequence WHERE name='bot_outbox'").safeIntegers(true).get()).toEqual({seq:9223372036854775807n});
});
it.each(['complete-row','native-row','native-blob','native-counter','journal'])('rejects independently modified %s without repairing the source',change=>{
 const s=setup(),result=captureGroupRollbackCheckpoint(s.db,s.journal),before=s.db.serialize();
 if(change==='journal')result.journal.push({requestId:randomUUID()} as never);
 else{
  const db=new Database(change==='complete-row'?result.image:result.native.image);try{
   if(change==='complete-row'||change==='native-row')db.prepare("UPDATE events SET title='lost write' WHERE id='listen'").run();
   if(change==='native-blob')db.prepare("UPDATE events SET title=? WHERE id='listen'").run(Buffer.from('聽歌'));
   if(change==='native-counter')db.prepare("UPDATE sqlite_sequence SET seq=999 WHERE name='bot_outbox'").run();
   const image=db.serialize();image[18]=1;image[19]=1;if(change==='complete-row')result.image=image;else result.native.image=image;
  }finally{db.close();}
 }
 expect(()=>s.db.transaction(()=>verifyGroupRollbackCheckpoint(s.db,result)).immediate()).toThrow();expect(s.db.serialize()).toEqual(before);
});
it('rejects nested capture and unavailable journals and releases the writer transaction unchanged',()=>{
 const s=setup(),before=s.db.serialize();s.db.transaction(()=>expect(()=>captureGroupRollbackCheckpoint(s.db,s.journal)).toThrow('standalone')).immediate();
 expect(()=>captureGroupRollbackCheckpoint(s.db,{read(){throw Error('unavailable journal');},append(){throw Error();}})).toThrow('unavailable journal');
 expect(s.db.inTransaction).toBe(false);expect(s.db.serialize()).toEqual(before);
 expect(()=>s.db.prepare("UPDATE events SET title='writer released' WHERE id='listen'").run()).not.toThrow();
});
