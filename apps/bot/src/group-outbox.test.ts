import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,configureGroupBotBinding,requirePlatformRole,enqueueGroupDelivery,type GroupDeliveryInput} from '@qgroup/database';
import {defaultBotPolicy,botReplaceButtonLinks} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {buildActivityBotMessage} from '../../api/src/activity-bot';
import {activityBotPayload} from '../../api/src/activity-bot-message';
import {withNotificationButtons,outboxBody} from './outbox-planning';
import {createGroupActivityBot} from '../../api/src/group-activity-bot';
import {eventRow} from '../../api/src/activity-arrangements';
import {attachPaymentCodes} from '../../api/src/payment-codes';
import {imageDigest} from '../../api/src/payment-media';
import {testPNG} from '../../api/testsupport/payment-fixture';
import {BOT_KINDS,CreateTimePoll} from '@qgroup/contracts';
import {createGroupTimePoll} from '../../api/src/group-time-poll-command';
import {BotOutboxWorker,type OutboxAPI} from './outbox';
import {loadBotConfig} from './config';
import type {BotAPIResult} from './api';
import {QQBotAPI} from './api';
import {localPlatform,until} from '../testsupport/platform';
import {createBotObserver} from './observability';
const a='g_'+'a'.repeat(32),initial=new Date('2026-12-06T08:00:00Z'),site='https://example.test';
const ok:BotAPIResult={ok:true,code:0,status:200,data:{id:'synthetic-sent'},kind:'ok',platformTrace:null};
const cleanup:(()=>void|Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
function setup(){
 const folder=mkdtempSync(join(tmpdir(),'group-outbox-')),path=join(folder,'candidate.sqlite3'),db=openDatabase(path);fixture(db);let now=initial;
 // The bounded runner removes successful temporaries and preserves failed
 // inputs. Closing this connection must not erase a failed fixture first.
 cleanup.push(()=>{db.close();});
 db.exec("UPDATE events SET bot_enabled=1,starts_at='2099-12-12T08:00:00Z',deadline='2099-12-11T08:00:00Z',duration_hours=3 WHERE id='listen'");
 const policy=defaultBotPolicy({enabled:true,dry_run:false,groups:null});db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(policy));
 const raw=testPNG(),image={kind:'wechat' as const,name:'image',digest:imageDigest(raw)};
 db.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES('listen',1,100,1,'','unit','alice','payer','detailed_published','[]')").run();
 db.prepare("INSERT INTO settlement_details VALUES('listen',1,?)").run(JSON.stringify({group_notice:true}));attachPaymentCodes(db,'listen',1,[{meta:image,raw}],now);
 const kinds=Object.keys(BOT_KINDS).filter(kind=>!['time_poll_published','deadline_reminder','estimated_over_reminder','settlement_updated'].includes(kind)) as Parameters<typeof buildActivityBotMessage>[2][];
 const expected=new Map(kinds.map(kind=>[kind,buildActivityBotMessage(db,eventRow(db,'listen')!,kind,policy,now,{baseURL:site})]));
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},now);
 db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')").run();const platform=requirePlatformRole(db,'alice','group_operations');
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',now).id;
 db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify(policy),b);
 db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,bot_enabled,created_at) VALUES(?,'b-event','alice','B only title','其他','B location','2099-12-12T08:00:00Z','2099-12-11T08:00:00Z',8,'B only body',1,'unit')").run(b);
 const bind=(id:string,revision=0,target=id)=>configureGroupBotBinding(db,platform,id,{provider:'qq',appId:'app',platformGroupId:target,qqGroupNumber:null,status:'active',revision},now);bind(a);bind(b);
 const config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_DB:path,KANBAN_BOT_GROUP:'unused-deployment-group',KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:site,KANBAN_BOT_MARKDOWN:'1',KANBAN_BOT_ALLOWED_HOSTS:'example.test'});
 const calls:{path:string;body:Record<string,unknown>}[]=[],api:OutboxAPI={post:async(path,body,_signal,beforeSend)=>{beforeSend?.();calls.push({path,body});return path.endsWith('/files')?{...ok,data:{file_info:'synthetic-file'}}:ok;}};
 const options={now:()=>now,composition:{baseURL:site,keyboard:true}},worker=new BotOutboxWorker(db,config,api,options);
 const enqueue=(id:string,key:string,payload:Record<string,unknown>={text:id+' '+key},kind:GroupDeliveryInput['kind']='activity_published',channel:'group'|'private'='group')=>{
  enqueueGroupDelivery(db,requireGroupMember(db,id,'alice'),{entity:{kind:'activity',id:id===a?'listen':'b-event'},kind,channel,payload,factKey:key,...(channel==='private'?{recipientUserId:'alice'}:{})},now);
 };
 const bot=(id:string)=>createGroupActivityBot(db,requireGroupMember(db,id,'alice'),()=>now,options.composition);
 const rows=(id:string)=>db.prepare('SELECT * FROM bot_outbox WHERE group_id=? ORDER BY id').all(id) as Record<string,unknown>[];
 const setPolicy=(id:string,patch:Partial<typeof policy>)=>db.prepare('UPDATE bot_settings SET revision=revision+1,config_json=? WHERE group_id=?').run(JSON.stringify({...policy,...patch}),id);
 return {db,b,config,api,options,worker,calls,enqueue,bot,rows,setPolicy,bind,expected,kinds,raw,image,clock:(value:Date)=>{now=value;}};
}
it('delivers real producer notifications through fixed group destinations and preserves original templates',async()=>{
 const s=setup();for(const kind of s.kinds)expect(s.bot(a).broadcast('listen',kind)).toBe(true);
 expect(s.bot(s.b).broadcast('b-event','activity_published')).toBe(true);
 s.config.batch=100;const outcome=await s.worker.pollOnce();expect(outcome.sent).toBe(s.kinds.length+1);
 for(const [index,kind] of s.kinds.entries()){
  const row=s.rows(a).find(row=>row.kind===kind)!,payload=JSON.parse(String(row.delivered_payload_json));
  const expected=activityBotPayload(eventRow(s.db,'listen')!,s.expected.get(kind)!,{factKey:'unit'},true);
  expect(payload.markdown.content,kind).toBe(botReplaceButtonLinks(s.expected.get(kind)!.markdown!,payload.keyboard));
  const delivered=s.calls.filter(call=>call.path==='/v2/groups/'+a+'/messages');
  expect(delivered[index]!.body,kind).toEqual(outboxBody(withNotificationButtons(expected,kind,true),true,['example.test'],true).body);
 }
 const b=s.calls.find(call=>call.path==='/v2/groups/'+s.b+'/messages')!;
 expect(JSON.stringify(b.body)).toContain('B only title');expect(JSON.stringify(b.body)).toContain('/g/'+s.b+'/activities/b-event');
 expect(JSON.stringify(s.calls.filter(call=>call.path==='/v2/groups/'+a+'/messages'))).not.toContain('B only');
 expect(s.calls.some(call=>call.path.includes('unused-deployment-group'))).toBe(false);
});

it('keeps single-group policy, dry-run and private notification decisions away from the other group',async()=>{
 const s=setup();s.enqueue(a,'a');s.enqueue(s.b,'b');s.enqueue(s.b,'private',{text:'private'},'promoted','private');
 s.setPolicy(s.b,{dry_run:true});const beforeA=s.rows(a);const outcome=await s.worker.pollOnce();
 expect(outcome).toMatchObject({sent:1,simulated:1,skipped:1});expect(s.calls).toHaveLength(1);expect(s.calls[0]!.path).toBe('/v2/groups/'+a+'/messages');
 expect(s.rows(a)[0]!.payload_json).toBe(beforeA[0]!.payload_json);
 expect(s.rows(s.b).find(row=>row.channel==='private')!.last_error).toContain('不能改发到群');
});

it('rebuilds poll announcements only from their group and rejects a cancelled poll after claiming',async()=>{
 const s=setup(),definition=CreateTimePoll.parse({title:'poll',category:'约K',location:'location',description:'details',timezone:'Asia/Taipei',capacity:8,minimum_participants:1,fee_policy:'actual',deadline:'2026-12-08T08:00:00Z',time_mode:'exact',duration_hours:3,options:[{starts_at:'2026-12-10T10:00:00Z'},{starts_at:'2026-12-11T10:00:00Z'}],bot_enabled:true});
 const aPoll=createGroupTimePoll(s.db,requireGroupMember(s.db,a,'alice'),{...definition,title:'A poll'},initial,s.options.composition);
 const bPoll=createGroupTimePoll(s.db,requireGroupMember(s.db,s.b,'alice'),{...definition,title:'B poll'},initial,s.options.composition);
 const rows=s.worker.claim();expect(rows).toHaveLength(2);
 s.db.prepare("UPDATE time_polls SET status='cancelled',revision=revision+1 WHERE group_id=? AND id=?").run(s.b,bPoll);
 expect(await s.worker.deliver(rows.find(row=>row.poll_id===bPoll)!)).toBe('skipped');
 expect(await s.worker.deliver(rows.find(row=>row.poll_id===aPoll)!)).toBe('sent');
 expect(s.calls).toHaveLength(1);expect(JSON.stringify(s.calls[0]!.body)).toContain(site+'/?poll='+aPoll);expect(JSON.stringify(s.calls[0]!.body)).not.toContain('B poll');
});

it('uses the group schedule key and current arrangements for due reminders',async()=>{
 const s=setup();s.db.prepare("UPDATE events SET starts_at=?,deadline=? WHERE group_id=? AND id='listen'").run(new Date(initial.getTime()+48*3600000).toISOString(),new Date(initial.getTime()+24*3600000+30000).toISOString(),a);
 s.bot(a).schedule('listen');expect(s.rows(a).filter(row=>row.kind==='deadline_reminder')).toHaveLength(1);
 expect((await s.worker.pollOnce()).claimed).toBe(0);s.clock(new Date(initial.getTime()+30000));
 expect((await s.worker.pollOnce()).sent).toBe(1);expect(JSON.stringify(s.calls[0]!.body)).toContain(site+'/?event=listen');
});

it('rechecks the group, binding, policy and public visibility after delayed QQ token acquisition',async()=>{
 for(const changed of ['binding','policy','visibility','disabled'] as const){
  const s=setup();s.enqueue(a,'a');s.enqueue(s.b,'b');let requested=false,posts=0,release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});
  const platform=await localPlatform((request,response)=>{
   if(request.url==='/app/getAppAccessToken'){requested=true;void wait.then(()=>response.end('{"access_token":"synthetic","expires_in":7200}'));return;}
   if(request.url?.endsWith('/messages'))posts++;response.end('{}');
  });cleanup.push(()=>platform.close());
  const api=new QQBotAPI({...s.config,apiBase:platform.base},{tokenHosts:[platform.base]});cleanup.push(()=>api.close());
  const worker=new BotOutboxWorker(s.db,s.config,api,s.options),rows=worker.claim(),aRow=rows.find(row=>(row as any).group_id===a)!;
  const work=worker.deliver(aRow);void work.catch(()=>{});await until(()=>requested,5000);
  if(changed==='binding')s.bind(a,1,'new-target');else if(changed==='policy')s.setPolicy(a,{enabled:false});else if(changed==='visibility')s.db.prepare("UPDATE events SET visibility='invite' WHERE group_id=? AND id='listen'").run(a);else s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(a);
  release();expect(await work).toMatch(/skipped|deferred/);expect(posts,changed).toBe(0);
  expect(await s.worker.deliver(rows.find(row=>(row as any).group_id===s.b)!)).toBe('sent');expect(s.calls).toHaveLength(1);
 }
},20000);

it('reserves platform and group pacing at the actual send and persists deferred work for another group',async()=>{
 const s=setup();s.enqueue(a,'one');s.enqueue(s.b,'two');s.db.prepare('UPDATE bot_platform_pacing SET min_interval_seconds=5').run();
 const outcome=await s.worker.pollOnce();expect(outcome).toMatchObject({sent:1,deferred:1});expect(s.calls).toHaveLength(1);
 s.clock(new Date(initial.getTime()+5000));expect((await s.worker.pollOnce()).sent).toBe(1);expect(s.calls).toHaveLength(2);
 expect(new Set(s.calls.map(call=>call.path)).size).toBe(2);
});

it('sends settlement text and media only from the same group/version and checks the publisher grant',async()=>{
 const s=setup();s.enqueue(a,'text',{text:'settlement text',_settlement_version:1},'settlement_updated');s.enqueue(a,'image',{msg_type:7,_settlement_version:1,_settlement_image:s.image},'settlement_updated');
 expect((await s.worker.pollOnce()).sent).toBe(2);expect(s.calls.map(call=>call.path)).toEqual(['/v2/groups/'+a+'/messages','/v2/groups/'+a+'/files','/v2/groups/'+a+'/messages']);
 expect(s.calls[1]!.body.file_data).toBe(s.raw.toString('base64'));
 s.enqueue(s.b,'foreign-image',{msg_type:7,_settlement_version:1,_settlement_image:s.image},'settlement_updated');
 expect((await s.worker.pollOnce()).skipped).toBe(1);expect(s.calls).toHaveLength(3);
});

it('preserves unknown delivery and releases unstarted work without replaying sending leases',async()=>{
 const s=setup();s.enqueue(a,'one');s.enqueue(s.b,'two');let started!:()=>void;const entered=new Promise<void>(resolve=>{started=resolve;});
 const api:OutboxAPI={post:async(_path,_body,_signal,beforeSend)=>{beforeSend?.();started();return new Promise(()=>{});}},worker=new BotOutboxWorker(s.db,s.config,api,s.options),stop=new AbortController();
 const work=worker.pollOnce(stop.signal);void work.catch(()=>{});await entered;stop.abort();await expect(work).rejects.toThrow();
 const rows=[...s.rows(a),...s.rows(s.b)];expect(rows.filter(row=>row.status==='skipped'&&String(row.last_error).includes('未确认'))).toHaveLength(1);expect(rows.filter(row=>row.status==='pending')).toHaveLength(1);
 expect((await s.worker.pollOnce()).sent).toBe(1);expect(s.calls).toHaveLength(1);
});

it('contains a confirmed-delivery persistence failure and prevents a second send',async()=>{
 const s=setup();s.enqueue(a,'one');s.db.exec("CREATE TRIGGER fail_sent BEFORE UPDATE OF status ON bot_outbox WHEN NEW.status='sent' BEGIN SELECT RAISE(ABORT,'unit failure'); END");
 expect((await s.worker.pollOnce()).skipped).toBe(1);expect(s.rows(a)[0]!.last_error).toContain('平台已确认送出');expect(s.calls).toHaveLength(1);
 expect((await s.worker.pollOnce()).claimed).toBe(0);expect(s.calls).toHaveLength(1);
});

it('keeps private exception details out of persisted retries and continues another group',async()=>{
 const s=setup();s.enqueue(a,'one');s.enqueue(s.b,'two');const worker=new BotOutboxWorker(s.db,s.config,{post:async(path,body,signal,beforeSend)=>{beforeSend?.();if(path.includes(a))throw Error('PRIVATE secret');return s.api.post(path,body,signal);}}, {...s.options,observer:createBotObserver(()=>{})});
 expect((await worker.pollOnce()).sent).toBe(1);expect(JSON.stringify([s.rows(a),s.rows(s.b)])).not.toContain('PRIVATE secret');
});
