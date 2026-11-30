import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { createApp } from './app';

it('website commit wakes the actual Python loop and reconciles a simulated QQ group before its 300-second poll',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'qgroup-name-e2e-')), db=openDatabase(':memory:');fixture(db);
  const secret='2'.repeat(64);let groupName='測試群',renames=0,output='';
  const onebot=createServer((req,res)=>{let raw='';req.on('data',chunk=>raw+=String(chunk));req.on('end',()=>{
    const {action,params}=JSON.parse(raw);let data:unknown;
    if(action==='get_login_info')data={user_id:123};else if(action==='get_status')data={online:true,good:true};else if(action==='get_group_list')data=[{group_id:456,group_name:groupName}];
    else if(action==='set_group_name'){groupName=params.group_name;renames++;data=null;}else throw Error(action);
    res.setHeader('content-type','application/json');res.end(JSON.stringify({status:'ok',retcode:0,data}));
  });});
  await new Promise<void>(resolve=>onebot.listen(0,'127.0.0.1',resolve));
  const reserved=createServer();await new Promise<void>(resolve=>reserved.listen(0,'127.0.0.1',resolve));const webhookPort=(reserved.address() as {port:number}).port;await new Promise<void>(resolve=>reserved.close(()=>resolve()));
  const origin='https://e2e.example',app=createApp({db,origin,activityBot:{enabled:false},publicAPIKeys:()=> '3'.repeat(40),groupNameWebhook:{url:`http://127.0.0.1:${webhookPort}/activity-changed`,secret,stateFile:join(folder,'pending.json')}});
  await app.listen({port:0,host:'127.0.0.1'});const apiPort=(app.server.address() as {port:number}).port;
  // Test-only constructor bypass permits isolated loopback HTTP for the data API.
  const config={api_url:`http://127.0.0.1:${apiPort}/api/public/v1`,onebot_url:`http://127.0.0.1:${(onebot.address() as {port:number}).port}/`,webhook_port:webhookPort,state:join(folder,'worker'),secret};
  const driver=String.raw`import json,sys
from deploy.qq_group_name_reminder import Config,Group,main
c=json.loads(sys.argv[1])
config=Config(api_url=c['api_url'],api_key='3'*40,onebot_url=c['onebot_url'],onebot_token='local-test',account_id=123,groups=(Group(456,'測試群','測試群'),),poll_seconds=300,webhook_port=c['webhook_port'],webhook_secret=c['secret'])
Config.load=classmethod(lambda *_:config)
sys.argv=['test-worker','--config','unused','--state-directory',c['state']]
raise SystemExit(main())`;
  const worker=spawn('python3',['-u','-c',driver,JSON.stringify(config)]);worker.stdout.on('data',chunk=>output+=String(chunk));worker.stderr.on('data',chunk=>output+=String(chunk));
  try {
    await expect.poll(()=>output.includes('webhook_processed'),{timeout:6000}).toBe(true);
    expect(groupName).toBe('測試群');expect(renames).toBe(0);
    const cookie='kanban_session=fixture-alice',session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();const headers={cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};
    const data={title:'合成活動',category:'约K',location:'合成場地',capacity:8,starts_at:new Date(Date.now()+3600000).toISOString(),deadline:new Date(Date.now()+1800000).toISOString(),client_intent:randomUUID().replaceAll('-',''),bot_enabled:false};
    const input={method:'POST',path:'/api/events',data,requestKey:createHash('sha256').update('create '+data.client_intent).digest('hex')};
    const plan=await app.inject({method:'POST',url:'/api/v2/me/legacy-requests/activity-create/inspect',headers,payload:input});expect(plan.statusCode,plan.body).toBe(200);
    const before=Date.now(),create=await app.inject({method:'POST',url:'/api/v2/me/legacy-requests/activity-create/retry',headers,payload:{...input,confirm:true,recovery_token:plan.json().recovery_token}});expect(create.statusCode,create.body).toBe(200);
    await new Promise(resolve=>setTimeout(resolve,1000));expect(groupName).toBe('測試群');expect(renames).toBe(0);
    const id=create.json().receipt.target.id;
    const sync=async(enabled:boolean)=>{
      const revision=(db.prepare('SELECT revision FROM events WHERE id=?').get(id) as {revision:number}).revision;
      const patch={method:'PATCH',path:'/api/events/'+id,data:{action:'bot_sync',base_revision:revision,bot_enabled:enabled},requestKey:createHash('sha256').update('sync '+enabled+' '+revision).digest('hex')};
      const review=await app.inject({method:'POST',url:'/api/v2/me/legacy-requests/activity/inspect',headers,payload:patch});expect(review.statusCode,review.body).toBe(200);
      const result=await app.inject({method:'POST',url:'/api/v2/me/legacy-requests/activity/retry',headers,payload:{...patch,confirm:true,recovery_token:review.json().recovery_token}});expect(result.statusCode,result.body).toBe(200);
    };
    await sync(true);await expect.poll(()=>groupName,{timeout:4000}).toContain('@合成場地');expect(Date.now()-before).toBeLessThan(5000);expect(renames).toBe(1);
    await sync(false);await expect.poll(()=>groupName,{timeout:4000}).toBe('測試群');expect(renames).toBe(2);
    const revision=(db.prepare('SELECT revision FROM events WHERE id=?').get(id) as {revision:number}).revision;
    const cancel=await app.inject({method:'POST',url:`/api/v2/activities/${id}/lifecycle`,headers:{...headers,'idempotency-key':randomUUID()},payload:{revision,action:'cancel',reason:'合成活動取消',confirm:true}});expect(cancel.statusCode,cancel.body).toBe(200);
    await new Promise(resolve=>setTimeout(resolve,1000));expect(groupName).toBe('測試群');expect(renames).toBe(2);
    await expect.poll(()=>JSON.parse(readFileSync(join(config.state,'webhook-state.json'),'utf8')).pending_id,{timeout:2000}).toBeNull();
    expect(db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});
  } finally {
    const exited=once(worker,'exit');worker.kill('SIGTERM');await exited;
    await app.close();await new Promise<void>(resolve=>onebot.close(()=>resolve()));db.close();rmSync(folder,{recursive:true,force:true});
  }
},20000);
