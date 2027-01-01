import Database from 'better-sqlite3';
import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, migrateGroupIsolation, provisionGroup } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { createOriginalBackupImage } from './group-original-backup-image';
import { createGroupPairedBackups, openGroupPairedBackup, openPairedBackup } from './paired-backups';
import { groupErasureJournal } from './group-erasure-journal';

const groupId='g_'+'a'.repeat(32),profile='m_'+'a'.repeat(24),time=new Date('2027-01-01T00:00:00Z');
const resources:(()=>void)[]=[];
afterEach(context=>{const current=resources.splice(0).reverse();for(const close of context.task.result?.state==='fail'?current.slice(0,-1):current)close();});
function setup(){
 const root=mkdtempSync(join(tmpdir(),'original-receipt-backup-'));resources.push(()=>rmSync(root,{recursive:true,force:true}));
 const db=openDatabase(join(root,'state.sqlite3'));resources.push(()=>db.close());fixture(db);
 migrateGroupIsolation(db,{sourceId:'receipt-test',groupId,name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:test'},time);
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(groupId,profile,'alice',time.toISOString());
 const result={user_id:'alice',request_key:'new-original-music',signature:'exact-scoped-signature',response_json:JSON.stringify({id:profile,revision:1}),response_status:200,created_at:time.toISOString()};
 const insert=(g=groupId,p=profile,key=result.request_key)=>{
  db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(g,result.user_id,key,result.signature,result.response_json,result.response_status,result.created_at);
  db.prepare('INSERT INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?)').run(g,result.user_id,key,p);
 };
 return {root,db,result,insert};
}
it('retains new original music receipt parents and all bytes in a full paired backup without modifying live data',()=>{
 const s=setup();s.insert();const before=s.db.serialize();
 const projection=createOriginalBackupImage(s.db,[])!;expect(projection).toBeDefined();
 const native=new Database(projection.image);try{
  expect(native.prepare('SELECT * FROM request_results WHERE request_key=?').get(s.result.request_key)).toEqual(s.result);
  expect(native.prepare('SELECT * FROM music_profile_receipts').all()).toEqual([{user_id:'alice',request_key:s.result.request_key,profile_id:profile}]);
  expect(native.pragma('foreign_key_check')).toEqual([]);
 }finally{native.close();}
 const backups=createGroupPairedBackups(s.db,groupErasureJournal(s.db),()=>time)!,record=backups.capture(),base=join(s.root,'paired-backups',record.id);
 const grouped=openGroupPairedBackup(base);try{expect(grouped.db.prepare('SELECT * FROM group_request_results').all()).toEqual(s.db.prepare('SELECT * FROM group_request_results').all());grouped.assertUnchanged();}finally{grouped.db.close();}
 const opened=openPairedBackup(join(base,'original',record.id));try{expect(opened.db.prepare('SELECT * FROM request_results WHERE request_key=?').get(s.result.request_key)).toEqual(s.result);}finally{opened.db.close();}
 expect(s.db.serialize()).toEqual(before);
});
it('deduplicates an identical retained native parent and excludes other-group parents',()=>{
 const s=setup();s.insert();s.db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(...Object.values(s.result));
 const other=provisionGroup(s.db,{name:'Other',adminUserIds:['alice']},'offline:test',time).id,p='m_'+'b'.repeat(24);
 s.db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(other,p,'alice',time.toISOString());s.insert(other,p,'other-group-only');
 const projected=createOriginalBackupImage(s.db,[])!,native=new Database(projected.image);try{
  expect(native.prepare('SELECT * FROM request_results').all()).toEqual([s.result]);expect(native.pragma('foreign_key_check')).toEqual([]);
 }finally{native.close();}
});
it('rejects a conflicting native parent and preserves live rows and the prior backup',()=>{
 const s=setup(),backups=createGroupPairedBackups(s.db,groupErasureJournal(s.db),()=>time)!,prior=backups.capture();s.insert();
 s.db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(s.result.user_id,s.result.request_key,'conflicting-original-signature','{}',200,s.result.created_at);
 const before=s.db.serialize();expect(()=>backups.capture()).toThrow('receipt parent conflicts');expect(s.db.serialize()).toEqual(before);expect(backups.list().map(x=>x.id)).toEqual([prior.id]);
});
