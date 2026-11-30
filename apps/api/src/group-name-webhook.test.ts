import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { createApp } from './app';
import { GroupNameWebhook, groupNameWebhookConfig, webhookMAC } from './group-name-webhook';
import { createHash, randomUUID } from 'node:crypto';
const cleanups: (() => unknown | Promise<unknown>)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); });
const secret = '1'.repeat(64), origin = 'https://rebuild.example';
function setup(fetcher?: typeof fetch) {
  const db = openDatabase(':memory:'); fixture(db);
  db.exec("UPDATE events SET bot_enabled=1 WHERE id IN ('listen','invite','draft')");
  const folder = mkdtempSync(join(tmpdir(), 'qgroup-name-notify-'));
  const config = {url:'http://127.0.0.1:3002/activity-changed', secret, stateFile:join(folder,'pending.json')};
  cleanups.push(() => {db.close();rmSync(folder,{recursive:true,force:true});});
  const outcomes:string[] = [], notifier = new GroupNameWebhook(db,config,event=>outcomes.push(event),fetcher);
  cleanups.push(()=>notifier.close());
  return {db,config,notifier,outcomes,state:()=>JSON.parse(readFileSync(config.stateFile,'utf8'))};
}
function acknowledged(init: RequestInit) { const headers = new Headers(init.headers), body=String(init.body); return new Response(null,{status:202,headers:{'x-reminder-ack':webhookMAC(secret,headers.get('x-reminder-timestamp')!,body,true)}}); }
describe('durable group-name invalidations',()=>{
  it('rejects partial config, credential URLs, queries, wrong paths and short secrets',()=>{
    expect(groupNameWebhookConfig({},'/private/state.json')).toBeUndefined();
    for(const env of [{REBUILD_GROUP_NAME_WEBHOOK_URL:'http://localhost/activity-changed'}, {REBUILD_GROUP_NAME_WEBHOOK_SECRET:secret}, ...['http://u:p@localhost/activity-changed','http://localhost/activity-changed?secret=x','http://localhost/other','file:///activity-changed'].map(url=>({REBUILD_GROUP_NAME_WEBHOOK_URL:url,REBUILD_GROUP_NAME_WEBHOOK_SECRET:secret}))]) expect(()=>groupNameWebhookConfig(env,'/private/state.json')).toThrow('Invalid group name');
  });
  it('persists before delivery and coalesces committed changes without business data in the payload',async()=>{
    const sent:Record<string,unknown>[]=[];
    const s=setup(async(_url,init)=>{expect(s.state().pendingId).toBeTruthy();sent.push(JSON.parse(String(init!.body)));return acknowledged(init!);});
    s.notifier.observe();const first=s.state().pendingId;
    s.db.exec("UPDATE events SET starts_at='2026-12-01T06:00:00Z' WHERE id='listen'");s.notifier.observe();
    expect(s.state().pendingId).not.toBe(first);await s.notifier.deliver();
    expect(sent).toHaveLength(1);expect(Object.keys(sent[0]!)).toEqual(['version','id']);expect(s.state().pendingId).toBeNull();expect(statSync(s.config.stateFile).mode&0o777).toBe(0o600);
    s.notifier.observe();await s.notifier.deliver();expect(sent).toHaveLength(1);
  });
  it('retains a concurrent invalidation when the previous notification is acknowledged',async()=>{
    let release!:(r:Response)=>void, initial!:RequestInit;
    const s=setup(async(_url,init)=>{initial=init!;return new Promise<Response>(resolve=>{release=resolve;});});
    s.notifier.observe();const delivery=s.notifier.deliver();
    s.db.exec("UPDATE events SET lifecycle='ongoing' WHERE id='listen'");s.notifier.observe();const current=s.state().pendingId;
    release(acknowledged(initial));await delivery;expect(s.state().pendingId).toBe(current);
  });
  it('ignores rolled-back transactions, private activities, roster changes and title-only edits',async()=>{
    const s=setup(async(_url,init)=>acknowledged(init!));s.notifier.observe();await s.notifier.deliver();
    expect(()=>s.db.transaction(()=>{s.db.exec("UPDATE events SET lifecycle='cancelled' WHERE id='listen'");s.notifier.observe();throw Error('rollback');})()).toThrow();s.notifier.observe();
    s.db.exec("UPDATE events SET lifecycle='ongoing' WHERE id='invite';UPDATE events SET title='new title' WHERE id='listen'");s.notifier.observe();expect(s.state().pendingId).toBeNull();
    s.db.exec("UPDATE events SET visibility='public' WHERE id='invite'");s.notifier.observe();expect(s.state().pendingId).toBeTruthy();
  });
  it('keeps failures pending, authenticates ACKs and resumes after restart',async()=>{
    const s=setup(async()=>new Response(null,{status:202}));s.notifier.observe();const pending=s.state().pendingId;
    await s.notifier.deliver();expect(s.state().pendingId).toBe(pending);s.notifier.close();
    const replacement=new GroupNameWebhook(s.db,s.config,()=>{},async(_url,init)=>acknowledged(init!));cleanups.push(()=>replacement.close());replacement.observe();await replacement.deliver();expect(s.state().pendingId).toBeNull();
  });
  it('detects cancellation, archival, deletion, publication, schedule, location and sync changes',async()=>{
    const s=setup(async(_url,init)=>acknowledged(init!));s.notifier.observe();await s.notifier.deliver();
    for(const sql of ["UPDATE events SET lifecycle='scheduled' WHERE id='draft'","UPDATE events SET duration_hours=5 WHERE id='listen'","UPDATE events SET location='新地點' WHERE id='listen'","UPDATE events SET bot_enabled=0 WHERE id='listen'","UPDATE events SET bot_enabled=1 WHERE id='listen'","UPDATE events SET lifecycle='cancelled' WHERE id='listen'","UPDATE events SET archived_at='today' WHERE id='listen'","UPDATE events SET status='deleted' WHERE id='listen'"]){s.db.exec(sql);s.notifier.observe();expect(s.state().pendingId).toBeTruthy();await s.notifier.deliver();}
  });
  it('observes actual website publication and lifecycle commits with optional official bot disabled',async()=>{
    const bodies:unknown[]=[];
    const endpoint=createServer((req,res)=>{let body='';req.on('data',chunk=>body+=String(chunk));req.on('end',()=>{bodies.push(JSON.parse(body));expect(req.headers['x-reminder-signature']).toBe(webhookMAC(secret,String(req.headers['x-reminder-timestamp']),body));res.writeHead(202,{'x-reminder-ack':webhookMAC(secret,String(req.headers['x-reminder-timestamp']),body,true)});res.end();});});
    await new Promise<void>(resolve=>endpoint.listen(0,'127.0.0.1',resolve));cleanups.push(()=>new Promise<void>(resolve=>endpoint.close(()=>resolve())));
    const port=(endpoint.address() as {port:number}).port,s=setup();
    const app=createApp({db:s.db,origin,now:()=>new Date('2026-11-17T00:00:00Z'),groupNameWebhook:{...s.config,url:`http://127.0.0.1:${port}/activity-changed`},activityBot:{enabled:false}});cleanups.push(()=>app.close());await app.ready();
    await expect.poll(()=>bodies.length,{timeout:3000}).toBe(1);
    const cookie='kanban_session=fixture-alice',session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();const headers={cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};
    const data={title:'測試活動',category:'约K',location:'測試',capacity:8,starts_at:'2026-11-20T18:00:00+08:00',deadline:'2026-11-19T00:00:00Z',client_intent:randomUUID().replaceAll('-',''),bot_enabled:true};
    const input={method:'POST',path:'/api/events',data,requestKey:createHash('sha256').update('create '+data.client_intent).digest('hex')};
    const prepared=(await app.inject({method:'POST',url:'/api/v2/me/legacy-requests/activity-create/inspect',headers,payload:input})).json();
    const create=await app.inject({method:'POST',url:'/api/v2/me/legacy-requests/activity-create/retry',headers,payload:{...input,confirm:true,recovery_token:prepared.recovery_token}});
    expect(create.statusCode,create.body).toBe(200);await expect.poll(()=>bodies.length,{timeout:3000}).toBe(2);
    const id=create.json().receipt.target.id,row=s.db.prepare('SELECT revision FROM events WHERE id=?').get(id) as {revision:number};
    const cancel=await app.inject({method:'POST',url:`/api/v2/activities/${id}/lifecycle`,headers:{...headers,'idempotency-key':randomUUID()},payload:{revision:row.revision,action:'cancel',reason:'取消測試',confirm:true}});
    expect(cancel.statusCode,cancel.body).toBe(200);await expect.poll(()=>bodies.length,{timeout:3000}).toBe(3);expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});
    const before=bodies.length;expect((await app.inject({method:'POST',url:`/api/v2/activities/${id}/lifecycle`,headers,payload:{}})).statusCode).toBeGreaterThanOrEqual(400);expect(bodies.length).toBe(before);
  });
  it('notifies an automatic start-time cancellation without any incoming request',async()=>{
    const s=setup();let now=new Date('2026-11-17T00:00:00Z');
    s.db.exec("UPDATE events SET starts_at='2026-11-17T00:01:00+00:00',deadline='2026-11-17T00:01:00+00:00',minimum_participants=2 WHERE id='listen'");
    vi.useFakeTimers({toFake:['setInterval','clearInterval']});
    const app=createApp({db:s.db,origin,now:()=>now,groupNameWebhook:s.config,activityBot:{enabled:false},activityFormationScheduling:true});cleanups.push(()=>app.close());
    try {
      await app.ready();const before=s.state().pendingId;
      now=new Date('2026-11-17T00:01:00Z');await vi.advanceTimersByTimeAsync(15000);
      expect(s.db.prepare("SELECT lifecycle FROM events WHERE id='listen'").get()).toEqual({lifecycle:'cancelled'});
      expect(s.state().pendingId).not.toBe(before);
    } finally {await app.close();vi.clearAllTimers();vi.useRealTimers();}
  });
});
