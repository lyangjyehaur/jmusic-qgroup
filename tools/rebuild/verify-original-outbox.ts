/** Explicit fixed-production-bundle oracle. Controlled synthetic intents only;
 * this does not prove latest-data, whole bot, cutover or deployment acceptance. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire,syncBuiltinESMExports} from 'node:module';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import type {DB} from '@qgroup/database';
import {BotOutboxWorker,type OutboxAPI} from '../../apps/bot/src/outbox';
import {loadBotConfig} from '../../apps/bot/src/config';
import type {BotAPIResult} from '../../apps/bot/src/api';
import {originalOutboxFixture,originalJob,originalTarget,originalTime,originalGroupId} from '../../apps/bot/testsupport/original-outbox';
import {activityReminderPlan} from '../../apps/api/src/activity-bot-message';
import {eventRow} from '../../apps/api/src/activity-arrangements';
const [outboxPath,transportPath,outputPath]=process.argv.slice(2);
assert(outboxPath&&transportPath&&outputPath,'Fixed outbox, fixed transport and private output paths required');
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const candidateRoot=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const git=(...args:string[])=>execFileSync('git',args,{cwd:candidateRoot,encoding:'utf8'}).trim();
const candidateCommit=git('rev-parse','HEAD');
const candidateClean=()=>git('status','--porcelain','--','apps','packages','tools/rebuild')==='';
assert(candidateClean(),'Candidate application and verifier sources must be committed');
const pins=[{path:resolve(outboxPath),sha256:'7c734495ab5d7e503980bf481ceee5eb1f6c788acae288d45a34d8ab56e5e51f'},
 {path:resolve(transportPath),sha256:'0d0b2b7493f123f5982624bacf0b44a5f3cb1c03643105b4f7f36941a0f5c8a9'}];
for(const pin of pins)assert.equal(hash(readFileSync(pin.path)),pin.sha256);
const original=await import(pathToFileURL(pins[0]!.path).href) as {BotOutboxWorker:typeof BotOutboxWorker};
const transport=await import(pathToFileURL(pins[1]!.path).href) as {loadBotConfig:typeof loadBotConfig};
assert.equal(typeof original.BotOutboxWorker,'function');assert.equal(typeof transport.loadBotConfig,'function');
const output=resolve(outputPath);mkdirSync(output,{recursive:true,mode:0o700});
const crypto=createRequire(import.meta.url)('node:crypto') as typeof import('node:crypto');
const uuid=crypto.randomUUID,wallClock=Date.now,fetch=globalThis.fetch;
let now=originalTime;
crypto.randomUUID=()=> 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';syncBuiltinESMExports();
Date.now=()=>now.getTime();globalThis.fetch=async()=>{throw Error('Fixed outbox oracle forbids HTTP transport');};
const ok:BotAPIResult={ok:true,code:0,status:200,data:{id:'synthetic'},kind:'ok',platformTrace:null};
type Scenario={name:string;prepare?:(db:DB)=>void;groups?:'inherited'|'explicit';env?:NodeJS.ProcessEnv;fault?:'transient'|'unconfirmed'|'permanent'|'abort';times?:number[];afterMigration?:boolean;beforePoll?:(db:DB,step:number,groupId?:string)=>void};
const basic=(db:DB)=>{originalJob(db,'one');};
const scenarios:Scenario[]=[
 {name:'empty-inherited',times:[0,1000,2500]},{name:'empty-explicit',groups:'explicit',times:[0,1000,2500]},
 {name:'empty-policy-changes',times:[0,1000,2500],beforePoll:(db,step,groupId)=>{
  if(!step)return;
  const where='WHERE id=1'+(groupId?' AND group_id=?':''),args=groupId?[groupId]:[];
  const row=db.prepare('SELECT config_json FROM bot_settings '+where).get(...args) as {config_json:string};
  const policy=JSON.parse(row.config_json) as Record<string,unknown>;
  db.prepare('UPDATE bot_settings SET revision=revision+1,config_json=? '+where).run(JSON.stringify({...policy,enabled:step===2}),...args);
 }},
 {name:'plain-inherited',prepare:basic},{name:'plain-explicit',groups:'explicit',prepare:basic},
 {name:'private-and-wrong-target',prepare:db=>{originalJob(db,'private',{channel:'private'});originalJob(db,'wrong',{target:'wrong-target'});}},
 {name:'due-retry-order-restart',prepare:db=>{originalJob(db,'later',{due:'2026-12-06T08:00:01+00:00'});originalJob(db,'first');originalJob(db,'retry',{retry:'2026-12-06T08:00:01+00:00'});},times:[0,1000,2000]},
 {name:'later-legacy-insert',afterMigration:true},
 {name:'dry-run',prepare:basic,env:{KANBAN_BOT_DRY_RUN:'1'}},
 {name:'transient-retry',prepare:basic,fault:'transient',times:[0,15000,45000]},
 {name:'unconfirmed-no-replay',prepare:basic,fault:'unconfirmed'},
 {name:'permanent-rejection',prepare:basic,fault:'permanent'},
 {name:'request-aborted',prepare:basic,fault:'abort'},
 {name:'terminal-no-replay',prepare:db=>{originalJob(db,'sent',{status:'sent',sent:'before'});originalJob(db,'simulated',{status:'skipped',simulated:'before'});originalJob(db,'failed',{status:'failed'});}},
 {name:'expired-sending',prepare:db=>originalJob(db,'sending',{status:'sending',claimedAt:'2026-12-06T07:00:00+00:00',claimToken:'old-claim'})},
 {name:'uncertain-pending',prepare:db=>originalJob(db,'unknown',{error:'請先核對，不確定是否已送出'})},
 {name:'invalid-empty-text',prepare:db=>originalJob(db,'empty-text',{payload:'{"text":"","msg_type":0}'})},
 {name:'maximum-attempts',prepare:db=>originalJob(db,'attempts',{attempts:5})},
 {name:'rich-keyboard',env:{KANBAN_BOT_MARKDOWN:'1',KANBAN_BOT_KEYBOARD:'1'},prepare:db=>originalJob(db,'rich',{payload:JSON.stringify({text:'原通知',msg_type:0,markdown_text:'## 原通知',keyboard:{content:{rows:[{buttons:[{id:'original-link',render_data:{label:'查看安排',visited_label:'查看安排',style:1},action:{type:0,data:'https://example.test/?event=listen',permission:{type:2}}}]}]}}})})},
 {name:'deadline-reminder',env:{KANBAN_BOT_KEYBOARD:'1',KANBAN_BOT_MARKDOWN:'1'},prepare:db=>{
  db.prepare("UPDATE events SET deadline='2026-12-06T09:00:00+00:00' WHERE id='listen'").run();
  const raw=JSON.parse(String((db.prepare('SELECT config_json FROM bot_settings').get() as {config_json:string}).config_json));
  const plan=activityReminderPlan(eventRow(db,'listen')!,'deadline_reminder',raw)!;
  originalJob(db,'reminder',{kind:'deadline_reminder',due:plan.due,payload:JSON.stringify({text:'原提醒',msg_type:0,_schedule_key:plan.key})});
 }},
 {name:'poll-announcement',env:{KANBAN_BOT_MARKDOWN:'1',KANBAN_BOT_KEYBOARD:'1'},prepare:db=>{
  db.exec("INSERT INTO time_polls(id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,created_at,time_mode,bot_enabled) VALUES('original-poll','alice','原投票','约K','原地點','','Asia/Taipei',3,5,1,'','2099-12-10T00:00:00+00:00','before','exact',1);INSERT INTO time_poll_options VALUES('original-option','original-poll',0,'2099-12-11T00:00:00+00:00')");
  originalJob(db,'poll',{kind:'time_poll_published',eventId:null,pollId:'original-poll'});
 }},
 {name:'fresh-sending-timeout-boundary',env:{KANBAN_BOT_CLAIM_TIMEOUT:'60'},prepare:db=>
  originalJob(db,'fresh-sending',{status:'sending',claimedAt:'2026-12-06T08:00:00+00:00',claimToken:'original-owner'}),times:[0,59000,60000,61000]},
 {name:'sending-null-claimed-at',prepare:db=>originalJob(db,'no-claim-time',{status:'sending',claimedAt:null,claimToken:'original-owner'})},
 {name:'sending-future-due-retry',env:{KANBAN_BOT_CLAIM_TIMEOUT:'60'},prepare:db=>originalJob(db,'future-gates',{status:'sending',
  claimedAt:'2026-12-06T07:59:00+00:00',claimToken:'original-owner',due:'2099-01-01T00:00:00+00:00',retry:'2099-01-01T00:00:00+00:00'})},
 {name:'sending-batch-order',env:{KANBAN_BOT_BATCH:'1',KANBAN_BOT_CLAIM_TIMEOUT:'60'},prepare:db=>{
  originalJob(db,'sending-later',{status:'sending',claimedAt:'2026-12-06T07:59:00+00:00',due:'2026-12-06T08:00:01+00:00'});
  originalJob(db,'pending-first');originalJob(db,'sending-last',{status:'sending',claimedAt:null,due:'2099-01-01T00:00:00+00:00'});
 },times:[0,1000,2000,3000]},
 {name:'uncertain-pending-retry-gate',prepare:db=>originalJob(db,'unknown-delayed',{error:'unconfirmed，請先核對',retry:'2026-12-06T08:00:01+00:00'}),times:[0,1000,2000]},
 {name:'sending-dry-run-no-replay',env:{KANBAN_BOT_DRY_RUN:'1'},prepare:db=>originalJob(db,'old-sending',{status:'sending',claimedAt:null})},
 {name:'sending-transient-retry',fault:'transient',prepare:db=>originalJob(db,'old-sending',{status:'sending',claimedAt:null}),times:[0,15000,45000]},
 {name:'sending-request-aborted',fault:'abort',prepare:db=>originalJob(db,'old-sending',{status:'sending',claimedAt:null})},
];
const observations:Record<string,unknown>[]=[];let differences=0,tablePairs=0,scalarPairs=0;
try{
 for(const [i,scenario] of scenarios.entries()){
  now=originalTime;const s=originalOutboxFixture(scenario.prepare,scenario.groups);const rows:Record<string,unknown>[]=[];
  try{
   s.bind();s.confirm();
   const env={QQBOT_APP_ID:'app',KANBAN_DB:join(output,'synthetic-memory'),KANBAN_BOT_GROUP:originalTarget,KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_ALLOWED_HOSTS:'example.test',KANBAN_BOT_BATCH:'100',KANBAN_BOT_LOG_DIR:join(output,scenario.name+'-logs'),...scenario.env};
   const config=loadBotConfig(env),oldConfig=transport.loadBotConfig(env);assert.deepEqual(config,oldConfig);
   const calls:{path:string;body:Record<string,unknown>}[]=[],oldCalls:typeof calls=[];
   const api=(target:typeof calls):OutboxAPI=>({post:async(path,body,_signal,beforeSend)=>{
    beforeSend?.();target.push({path,body});
    if(scenario.fault==='abort')throw new DOMException('Controlled abort after request started','AbortError');
    if(scenario.fault==='transient')return {...ok,ok:false,code:null,status:503,kind:'transient'};
    if(scenario.fault==='unconfirmed')return {...ok,ok:false,status:202,kind:'unconfirmed',data:{id:'synthetic-unconfirmed',_unconfirmed_http:202}};
    if(scenario.fault==='permanent')return {...ok,ok:false,code:40034007,status:400,kind:'permanent'};
    return ok;
   }});
   let current=new BotOutboxWorker(s.db,config,api(calls),{now:()=>now}),old=new original.BotOutboxWorker(s.old,oldConfig,api(oldCalls),{now:()=>now});
   if(scenario.afterMigration){originalJob(s.old,'after');originalJob(s.db,'after',{groupId:originalGroupId});}
   for(const [step,offset] of (scenario.times??[0,1000]).entries()){
    now=new Date(originalTime.getTime()+offset);
    scenario.beforePoll?.(s.old,step);scenario.beforePoll?.(s.db,step,originalGroupId);
    if(step>0){current=new BotOutboxWorker(s.db,config,api(calls),{now:()=>now});old=new original.BotOutboxWorker(s.old,oldConfig,api(oldCalls),{now:()=>now});}
    const outcome=await current.pollOnce(),oldOutcome=await old.pollOnce();
    const delta:Record<string,unknown>[]=[];
    if(JSON.stringify(outcome)!==JSON.stringify(oldOutcome))delta.push({kind:'result',old:oldOutcome,candidate:outcome});
    if(JSON.stringify(calls)!==JSON.stringify(oldCalls))delta.push({kind:'complete-api-calls',old:oldCalls,candidate:calls});
    for(const table of s.compareTables()){
     tablePairs++;scalarPairs+=Math.max(table.old.length,table.candidate.length)*(Object.keys((table.old[0]??table.candidate[0]??{}) as object).length);
     if(JSON.stringify(table.old)!==JSON.stringify(table.candidate))delta.push({kind:'original-table',...table});
    }
    assert.deepEqual(s.schemaVersions(),{old:{version:19,baseline:'8da877857f163853c449474e168534e2e493121b'},candidate:{version:20,baseline:'8da877857f163853c449474e168534e2e493121b'}});
    differences+=delta.length;rows.push({scenario:scenario.name,step,now:now.toISOString(),oldOutcome,outcome,delta});
   }
  }finally{
   for(const [side,db] of [['old',s.old],['candidate',s.db]] as const){const raw=db.serialize(),packed=gzipSync(raw,{level:9});assert.equal(hash(gunzipSync(packed)),hash(raw));writeFileSync(join(output,i+'-'+scenario.name+'-'+side+'.sqlite3.gz'),packed,{mode:0o600});db.close();}
   observations.push(...rows);
  }
 }
}finally{
 crypto.randomUUID=uuid;syncBuiltinESMExports();Date.now=wallClock;globalThis.fetch=fetch;
 const raw=Buffer.from(observations.map(row=>JSON.stringify(row)).join('\n')+'\n');
 writeFileSync(join(output,'observations.jsonl.gz'),gzipSync(raw,{level:9}),{mode:0o600});
 assert.equal(git('rev-parse','HEAD'),candidateCommit,'Candidate source commit changed during verification');
 assert(candidateClean(),'Candidate sources changed during verification');
 const result={version:2,candidateCommit,candidateApplicationSourcesClean:true,fixedOriginalCommit:'4563395fff44e62e88a6292f73377dd904b68328',pins,scenarioCount:scenarios.length,steps:observations.length,tablePairs,scalarPairs,differences,
  runtime:{version:process.version,platform:process.platform,architecture:process.arch},observationsSha256:hash(raw),controlledSyntheticIntents:true,
  originalCompiledBundleExecuted:true,latestProductionDataVerified:false,fullOriginalAcceptanceComplete:false,releaseEligible:false,networkTransport:'denied',actualQQ:false};
 writeFileSync(join(output,'result.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
 for(const pin of pins)assert.equal(hash(readFileSync(pin.path)),pin.sha256);
 console.log(JSON.stringify(result));
}
if(differences)process.exitCode=1;
