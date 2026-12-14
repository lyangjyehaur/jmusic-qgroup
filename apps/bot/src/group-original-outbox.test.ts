import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it,vi} from 'vitest';
// Regression against the current unscoped library. Fixed production evidence
// is recorded separately by tools/rebuild/verify-original-outbox.ts.
import {provisionGroup,configureGroupBotBinding,requireGroupMember,enqueueGroupDelivery,type DB} from '@qgroup/database';
import {BotOutboxWorker,type OutboxAPI} from './outbox';
import {loadBotConfig} from './config';
import type {BotAPIResult} from './api';
import {originalOutboxFixture,originalJob,originalGroupId as group,originalTime as time,originalTarget} from '../testsupport/original-outbox';
import {claimGroupOutbox} from './group-outbox-store';
// Both sides receive the same external randomness; no response or table field
// is normalized away to make the comparison pass.
vi.mock('node:crypto',async(importOriginal)=>({...await importOriginal<typeof import('node:crypto')>(),randomUUID:()=> 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}));
const databases:DB[]=[];let snapshot=0;
afterEach(()=>{for(const db of databases.splice(0)){
 writeFileSync(join(tmpdir(),'original-worker-'+process.pid+'-'+(snapshot++)+'.sqlite3'),db.serialize(),{mode:0o600});db.close();
}});
const ok:BotAPIResult={ok:true,code:0,status:200,data:{id:'synthetic'},kind:'ok',platformTrace:null};
function setup(prepare:Parameters<typeof originalOutboxFixture>[0],groups:'inherited'|'explicit'='inherited'){
 const s=originalOutboxFixture(prepare,groups);databases.push(s.db,s.old);s.bind();s.confirm();
 const config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_DB:'synthetic-memory',KANBAN_BOT_GROUP:originalTarget,KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_ALLOWED_HOSTS:'example.test'});
 config.batch=100;let now=time;
 const oldCalls:{path:string;body:Record<string,unknown>}[]=[],calls:typeof oldCalls=[];
 const api=(target:typeof calls,result=ok):OutboxAPI=>({post:async(path,body,_signal,beforeSend)=>{beforeSend?.();target.push({path,body});return result;}});
 const options={now:()=>now};
 const oldWorker=new BotOutboxWorker(s.old,config,api(oldCalls),options),worker=new BotOutboxWorker(s.db,config,api(calls),options);
 const compare=()=>{expect(s.schemaVersions()).toEqual({old:{version:21,baseline:'8da877857f163853c449474e168534e2e493121b'},candidate:{version:22,baseline:'8da877857f163853c449474e168534e2e493121b'}});
  expect(calls).toEqual(oldCalls);expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);};
 return {...s,config,calls,oldCalls,api,options,oldWorker,worker,compare,clock:(value:Date)=>{now=value;}};
}
it.each(['inherited','explicit'] as const)('preserves original %s policy, payload, delivery destination and every original table',async(groups)=>{
 const s=setup(db=>{originalJob(db,'empty');originalJob(db,'explicit',{target:originalTarget});originalJob(db,'wrong-target',{target:'old-destination'});originalJob(db,'private',{channel:'private'});},groups);
 expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();
 expect(s.calls).toHaveLength(2);expect(s.calls.every(call=>call.path==='/v2/groups/'+originalTarget+'/messages')).toBe(true);
 expect(s.db.prepare('SELECT target,payload_json FROM bot_outbox WHERE group_id=? ORDER BY id').all(group)).toEqual(s.old.prepare('SELECT target,payload_json FROM bot_outbox ORDER BY id').all());
});
it.each(['inherited','explicit'] as const)('preserves empty %s polls and original runtime through restart',async(groups)=>{
 const s=setup(()=>{},groups);
 for(const offset of [0,1000,2500]){
  s.clock(new Date(time.getTime()+offset));
  const worker=new BotOutboxWorker(s.db,s.config,s.api(s.calls),s.options),old=new BotOutboxWorker(s.old,s.config,s.api(s.oldCalls),s.options);
  expect(await worker.pollOnce()).toEqual(await old.pollOnce());s.compare();
 }
});
it('preserves delayed and retry eligibility, original ordering and terminal states through polling and restart',async()=>{
 const s=setup(db=>{
  originalJob(db,'later',{due:'2026-12-06T08:00:01+00:00'});originalJob(db,'first');originalJob(db,'retry',{retry:'2026-12-06T08:00:01+00:00'});
  originalJob(db,'sent',{status:'sent',sent:'unit'});originalJob(db,'simulated',{status:'skipped',simulated:'unit'});originalJob(db,'failed',{status:'failed'});
 });
 expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();
 s.clock(new Date(time.getTime()+1000));expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();
 const restarted=new BotOutboxWorker(s.db,s.config,s.api(s.calls),s.options);expect((await restarted.pollOnce()).claimed).toBe(0);s.compare();
});
it('preserves legacy-format jobs produced after migration and does not require new payload metadata',async()=>{
 const s=setup(()=>{});for(const db of [s.old,s.db])originalJob(db,'after',{...(db===s.db?{groupId:group}:{})});
 expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();
 expect(s.db.prepare('SELECT payload_json FROM bot_outbox WHERE group_id=?').get(group)).toEqual({payload_json:'{"text":"原通知","msg_type":0}'});
});
it('preserves original pending recovery despite uncertainty text without replaying terminal jobs',async()=>{
 const s=setup(db=>{
  for(const [i,error] of ['請先核對，不確定是否已送出','请求异常，未确认结果','unconfirmed delivery'].entries())originalJob(db,'unknown-'+i,{error});
  originalJob(db,'sent',{status:'sent',sent:'before'});originalJob(db,'simulated',{status:'skipped',simulated:'before'});
 });
 expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();expect(s.calls).toHaveLength(3);
 expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();expect(s.calls).toHaveLength(3);
});
it('retains original sending timeout boundaries and ignores pending due/retry gates only for expired sending',async()=>{
 const s=setup(db=>{
  originalJob(db,'fresh',{status:'sending',claimedAt:'2026-12-06T07:59:01+00:00',claimToken:'fresh-token'});
  originalJob(db,'boundary',{status:'sending',claimedAt:'2026-12-06T07:59:00+00:00',claimToken:'boundary-token'});
  originalJob(db,'expired',{status:'sending',claimedAt:'2026-12-06T07:58:59+00:00',claimToken:'expired-token',due:'2099-01-01T00:00:00+00:00',retry:'2099-01-01T00:00:00+00:00'});
  originalJob(db,'no-claim',{status:'sending',claimedAt:null,claimToken:'null-token'});
 });s.config.claimTimeout=60;
 expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();expect(s.calls).toHaveLength(3);
 expect(s.db.prepare("SELECT status,claim_token FROM bot_outbox WHERE dedupe_key='fresh'").get()).toEqual({status:'sending',claim_token:'fresh-token'});
 s.clock(new Date(time.getTime()+1000));expect(await s.worker.pollOnce()).toEqual(await s.oldWorker.pollOnce());s.compare();expect(s.calls).toHaveLength(4);
});
it('requires an explicit original timeout for direct sending claims and keeps the returned prior status',()=>{
 const s=setup(db=>originalJob(db,'expired',{status:'sending',claimedAt:'2026-12-06T07:00:00+00:00',claimToken:'old'}));
 const original=s.db.prepare('SELECT * FROM bot_outbox').all();expect(claimGroupOutbox(s.db,'app',time,100)).toEqual([]);
 expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(original);
 const [row]=claimGroupOutbox(s.db,'app',time,100,60);expect(row?.status).toBe('sending');
 expect(s.db.prepare('SELECT status,claimed_at,claim_token FROM bot_outbox').get()).toEqual({status:'sending',claimed_at:'2026-12-06T08:00:00+00:00',claim_token:'bbbbbbbbbbbb4bbb8bbbbbbbbbbbbbbb'});
});
it('rolls original adoption, recovered claims and fair turns back together on a claim writer failure',()=>{
 const s=setup(db=>originalJob(db,'expired',{status:'sending',claimedAt:'2026-12-06T07:00:00+00:00',claimToken:'old'}));
 s.db.exec("CREATE TRIGGER fail_original_reclaim BEFORE UPDATE OF claim_token ON bot_outbox BEGIN SELECT RAISE(ABORT,'original claim failure'); END");
 const before=s.db.serialize();expect(()=>s.worker.claim()).toThrow('original claim failure');expect(s.db.serialize()).toEqual(before);
});
it.each(['foreign-app','rebound','disabled-group'] as const)('does not recover original sending under %s authority',changed=>{
 const s=setup(db=>originalJob(db,'expired',{status:'sending',claimedAt:'2026-12-06T07:00:00+00:00',claimToken:'old'}));
 if(changed==='rebound')s.bind(1,'other-destination');
 if(changed==='disabled-group')s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(group);
 const before=s.db.serialize();expect(claimGroupOutbox(s.db,changed==='foreign-app'?'other-app':'app',time,100,60)).toEqual([]);
 expect(s.db.serialize()).toEqual(before);
});
it('preserves dry-run and API failure/retry results without replaying a simulated notification',async()=>{
 for(const result of [ok,{...ok,ok:false,code:500,status:503,kind:'transient' as const}]){
  const s=setup(db=>originalJob(db,'one'));if(result===ok){s.config.dryRun=true;}
  const old=new BotOutboxWorker(s.old,s.config,s.api(s.oldCalls,result),s.options),current=new BotOutboxWorker(s.db,s.config,s.api(s.calls,result),s.options);
  expect(await current.pollOnce()).toEqual(await old.pollOnce());s.compare();
  expect(await current.pollOnce()).toEqual(await old.pollOnce());s.compare();
 }
});
it('keeps another group independent while adopting original work and rejects an original fallback override',async()=>{
 const s=setup(db=>originalJob(db,'original'));
 const other=provisionGroup(s.db,{name:'他群',adminUserIds:['alice']},'offline:unit',time).id;
 configureGroupBotBinding(s.db,s.platform,other,{provider:'qq',appId:'app',platformGroupId:'foreign-destination',qqGroupNumber:null,status:'active',revision:0},time);
 s.db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify(s.policy),other);
 s.db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,bot_enabled,created_at) VALUES(?,'foreign-event','alice','foreign','其他','test','2099-12-12T08:00:00Z','2099-12-11T08:00:00Z',8,'',1,'unit')").run(other);
 enqueueGroupDelivery(s.db,requireGroupMember(s.db,other,'alice'),{entity:{kind:'activity',id:'foreign-event'},kind:'activity_published',channel:'group',payload:{text:'foreign'},factKey:'foreign'},time);
 s.config.group='unverified-fallback';expect((await s.worker.pollOnce()).sent).toBe(2);
 expect(s.calls.map(call=>call.path).sort()).toEqual(['/v2/groups/'+originalTarget+'/messages','/v2/groups/foreign-destination/messages'].sort());
 expect(s.db.prepare('SELECT group_id FROM group_original_delivery_adoptions').all()).toEqual([{group_id:group}]);
 expect(s.db.prepare('SELECT deployment_group FROM bot_runtime').get()).toEqual({deployment_group:originalTarget});
 expect(s.db.prepare("SELECT 1 FROM bot_groups WHERE group_id='unverified-fallback'").get()).toBeUndefined();
});
