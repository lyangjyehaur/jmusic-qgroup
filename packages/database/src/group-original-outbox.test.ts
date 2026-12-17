import {preserveOriginalOutboxTestState} from '../../../apps/bot/testsupport/original-outbox-evidence';
import {afterEach,expect,it} from 'vitest';
import {adoptOriginalGroupOutbox,confirmOriginalBotHandover,configureGroupBotBinding,readVerifiedDeliveryContract,originalDeliveryAdopted,provisionGroup,recordOriginalBotPoll,recordBotDeployment,readBotPolicy,markBotPolicyApplied,type DB} from './index';
import {claimGroupOutbox} from '../../../apps/bot/src/group-outbox-store';
import {originalOutboxFixture,originalJob,originalGroupId as group,originalTime as time,originalTarget} from '../../../apps/bot/testsupport/original-outbox';
const databases:DB[]=[];let snapshot=0;
afterEach(()=>{for(const [i,db] of databases.splice(0).entries()){
 preserveOriginalOutboxTestState(db,'original-outbox-db-'+process.pid+'-'+snapshot+++'-'+i);db.close();
}});
function setup(prepare?:Parameters<typeof originalOutboxFixture>[0]){const s=originalOutboxFixture(prepare);databases.push(s.db,s.old);return s;}
function rows(db:DB){return db.prepare('SELECT * FROM bot_outbox ORDER BY id').all();}

it('preserves every original table while recording all original jobs, including terminal and uncertain states',()=>{
 const s=setup(db=>{for(const status of ['pending','sending','sent','failed','skipped'])originalJob(db,status,{status});});
 expect(s.schemaVersions()).toEqual({old:{version:21,baseline:'8da877857f163853c449474e168534e2e493121b'},candidate:{version:22,baseline:'8da877857f163853c449474e168534e2e493121b'}});
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
 expect(s.db.prepare('SELECT COUNT(*) AS n FROM group_original_outbox_sources').get()).toEqual({n:5});
 const before=rows(s.db);s.bind();expect(adoptOriginalGroupOutbox(s.db,'app',time)).toBe(0);expect(claimGroupOutbox(s.db,'app',time,100)).toEqual([]);expect(rows(s.db)).toEqual(before);
});
it('retains original jobs without a runtime row and grants no delivery authority',()=>{
 const states=['pending','sending','sent','failed','skipped'];
 const s=setup(db=>{
  db.prepare('DELETE FROM bot_runtime WHERE id=1').run();
  for(const status of states)originalJob(db,status,{status,error:status==='pending'?'請先核對，不確定是否已送出':''});
 });
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
 expect(s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(group)).toBeUndefined();
 expect(s.db.prepare('SELECT deployment_group,config_json FROM group_original_bot_sources WHERE group_id=?').get(group))
  .toEqual({deployment_group:'',config_json:(s.old.prepare('SELECT config_json FROM bot_settings WHERE id=1').get() as {config_json:string}).config_json});
 expect(s.db.prepare('SELECT COUNT(*) AS n FROM group_original_outbox_sources WHERE group_id=?').get(group)).toEqual({n:states.length});
 const before=rows(s.db);s.bind();
 expect(adoptOriginalGroupOutbox(s.db,'app',time)).toBe(0);
 expect(claimGroupOutbox(s.db,'app',time,100)).toEqual([]);
 expect(rows(s.db)).toEqual(before);
 const id=originalJob(s.db,'later-original',{groupId:group});
 expect(s.db.prepare('SELECT outbox_id FROM group_original_outbox_sources WHERE group_id=? AND outbox_id=?').get(group,id)).toEqual({outbox_id:id});
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('requires the exact original source, policy, deployment, app and binding before explicit handover',()=>{
 const s=setup(db=>originalJob(db,'pending'));s.bind();
 for(const patch of [{sourceId:'other'},{sourceDigest:'0'.repeat(64)},{sourcePolicyDigest:'0'.repeat(64)},{sourceDeploymentGroup:'new-fallback'},{appId:'other'},{platformGroupId:'foreign'},{bindingRevision:2},{groupId:'g_'+'b'.repeat(32)}]){
  const before=s.db.serialize();expect(()=>confirmOriginalBotHandover(s.db,s.platform,{...s.input,...patch},time)).toThrow();expect(s.db.serialize()).toEqual(before);
 }
 s.confirm();const before=s.db.serialize();s.confirm();expect(s.db.serialize()).toEqual(before);
});
it('adopts original pending and sending work without rewriting payload, target, dedupe or delivery state',()=>{
 const s=setup(db=>{
  originalJob(db,'pending');originalJob(db,'retry',{retry:'2099-01-01T00:00:00Z'});
  originalJob(db,'private',{channel:'private'});originalJob(db,'mismatched-target',{target:'old-destination'});
  originalJob(db,'sending',{status:'sending'});originalJob(db,'sent',{status:'sent',sent:'unit'});
  originalJob(db,'failed',{status:'failed'});originalJob(db,'simulated',{status:'skipped',simulated:'unit'});
  originalJob(db,'pending-already-sent',{sent:'unit'});originalJob(db,'pending-simulated',{simulated:'unit'});
  originalJob(db,'pending-uncertain',{error:'請先核對，不確定是否已送出'});
 });s.bind();s.confirm();const before=rows(s.db);
 expect(adoptOriginalGroupOutbox(s.db,'other',time)).toBe(0);expect(adoptOriginalGroupOutbox(s.db,'app',time)).toBe(6);expect(rows(s.db)).toEqual(before);
 expect(adoptOriginalGroupOutbox(s.db,'app',time)).toBe(0);
 const row=s.db.prepare("SELECT * FROM bot_outbox WHERE dedupe_key='pending'").get() as any;
 expect(readVerifiedDeliveryContract(s.db,row).platformGroupId).toBe(originalTarget);expect(originalDeliveryAdopted(s.db,row)).toBe(true);
});
it('captures later original-format inserts atomically and never assigns another group to the original source',()=>{
 const s=setup();s.bind();s.confirm();const id=originalJob(s.db,'after',{groupId:group});
 const other=provisionGroup(s.db,{name:'他群',adminUserIds:['alice']},'offline:unit',time).id;
 const event=s.db.prepare("SELECT * FROM events WHERE group_id=? AND id='listen'").get(group) as Record<string,unknown>;
 const names=Object.keys(event);s.db.prepare('INSERT INTO events('+names.join(',')+') VALUES('+names.map(()=>'?').join(',')+')').run(...names.map(key=>key==='group_id'?other:key==='id'?'foreign-event':event[key]) as (string|number|null)[]);
 s.db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(?,'foreign-event','activity_published','foreign','group','foreign','{}','pending','unit')").run(other);
 expect(s.db.prepare('SELECT outbox_id FROM group_original_outbox_sources').all()).toEqual([{outbox_id:id}]);
 expect(adoptOriginalGroupOutbox(s.db,'app',time)).toBe(1);expect(s.db.prepare('SELECT group_id FROM group_delivery_contracts').all()).toEqual([{group_id:group}]);
 const count=s.db.prepare('SELECT COUNT(*) n FROM group_original_outbox_sources').get();
 expect(()=>s.db.transaction(()=>{originalJob(s.db,'rolled-back',{groupId:group});throw Error('unit');})()).toThrow();expect(s.db.prepare('SELECT COUNT(*) n FROM group_original_outbox_sources').get()).toEqual(count);
});
it('refuses edited original intent bytes and leaves the job untouched after rebinding or recovery',()=>{
 const s=setup(db=>originalJob(db,'original'));s.bind();s.confirm();
 const original=s.db.serialize();expect(()=>s.db.prepare("UPDATE bot_outbox SET payload_json='{\"text\":\"changed\"}' WHERE group_id=?").run(group)).toThrow('immutable');expect(s.db.serialize()).toEqual(original);
 s.db.exec('DROP TRIGGER bot_outbox_payload_immutable');
 s.db.prepare("UPDATE bot_outbox SET payload_json='{\"text\":\"changed\"}' WHERE group_id=?").run(group);
 const before=rows(s.db);expect(adoptOriginalGroupOutbox(s.db,'app',time)).toBe(0);expect(rows(s.db)).toEqual(before);
 originalJob(s.db,'new',{groupId:group});s.bind(1,'new-target');expect(adoptOriginalGroupOutbox(s.db,'app',time)).toBe(0);
 s.db.prepare('UPDATE rebuild_storage SET recovery_required=1').run();expect(()=>adoptOriginalGroupOutbox(s.db,'app',time)).toThrow('Recovery');
});
it('keeps provenance, handover and adoption append-only and atomically rolls back a failed adoption',()=>{
 const s=setup(db=>originalJob(db,'original'));s.bind();s.confirm();
 for(const table of ['group_original_bot_sources','group_original_outbox_sources','group_original_bot_handovers']){
  const before=s.db.serialize();expect(()=>s.db.exec('DELETE FROM '+table)).toThrow('append-only');expect(s.db.serialize()).toEqual(before);
 }
 s.db.exec("CREATE TRIGGER fail_adoption BEFORE INSERT ON group_original_delivery_adoptions BEGIN SELECT RAISE(ABORT,'unit failure'); END");
 const before=s.db.serialize();expect(()=>adoptOriginalGroupOutbox(s.db,'app',time)).toThrow('unit failure');expect(s.db.serialize()).toEqual(before);
});
it('applies the original empty-poll runtime on each clock tick after reviewed handover',()=>{
 const s=setup();s.bind();
 const before=s.db.serialize();expect(recordOriginalBotPoll(s.db,'app',time)).toBe(false);expect(s.db.serialize()).toEqual(before);
 s.confirm();
 for(const offset of [0,1000,2500]){
  const now=new Date(time.getTime()+offset),stamp=now.toISOString().slice(0,19)+'+00:00';
  recordBotDeployment(s.old,originalTarget);markBotPolicyApplied(s.old,readBotPolicy(s.old).revision,stamp);
  expect(recordOriginalBotPoll(s.db,'app',now)).toBe(true);
  expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
  expect(s.db.prepare('SELECT applied_revision,checked_at FROM group_bot_runtime WHERE group_id=?').get(group)).toEqual({applied_revision:0,checked_at:stamp});
 }
});
it('reads current original policy on an empty poll without applying another group policy',()=>{
 const s=setup();s.bind();s.confirm();const other=provisionGroup(s.db,{name:'他群',adminUserIds:['alice']},'offline:unit',time).id;
 s.db.prepare('UPDATE bot_settings SET revision=7 WHERE group_id=?').run(group);
 s.db.prepare('UPDATE bot_settings SET revision=99 WHERE group_id=?').run(other);
 const otherRuntime=s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(other);
 expect(recordOriginalBotPoll(s.db,'app',time)).toBe(true);
 expect(s.db.prepare('SELECT applied_revision FROM bot_runtime').get()).toEqual({applied_revision:7});
 expect(s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(other)).toEqual(otherRuntime);
 expect(recordOriginalBotPoll(s.db,'foreign-app',time)).toBe(false);
});
it.each(['binding-revision','binding-destination','disabled-binding','disabled-group'] as const)('leaves original runtime untouched after %s',changed=>{
 const s=setup();s.bind();s.confirm();
 if(changed==='binding-revision')s.bind(1);else if(changed==='binding-destination')s.bind(1,'new-target');
 else if(changed==='disabled-binding')configureGroupBotBinding(s.db,s.platform,group,{provider:'qq',appId:'app',platformGroupId:originalTarget,qqGroupNumber:null,status:'disabled',revision:1},time);
 else s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(group);
 const before=s.db.serialize();expect(recordOriginalBotPoll(s.db,'app',time)).toBe(false);expect(s.db.serialize()).toEqual(before);
});
it('atomically rolls back original deployment and policy updates if the scoped runtime write fails',()=>{
 const s=setup();s.bind();s.confirm();
 s.db.prepare("UPDATE bot_runtime SET deployment_group='old-runtime'").run();
 s.db.exec("CREATE TRIGGER fail_original_poll BEFORE UPDATE OF applied_revision ON group_bot_runtime BEGIN SELECT RAISE(ABORT,'unit preflight failure'); END");
 const before=s.db.serialize();expect(()=>recordOriginalBotPoll(s.db,'app',time)).toThrow('unit preflight failure');expect(s.db.serialize()).toEqual(before);
});
