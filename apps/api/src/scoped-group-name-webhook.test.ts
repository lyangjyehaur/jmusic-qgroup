import {mkdtempSync,readFileSync,rmSync,writeFileSync,mkdirSync,statSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {groupServiceFixture,serviceGroupA as a} from '../testsupport/group-service-fixture';
import {ScopedGroupNameWebhook,scopedGroupNameWebhookConfigs} from './scoped-group-name-webhook';
import {webhookMAC} from './group-name-webhook';
const closes:(()=>void)[]=[];afterEach(()=>{for(const close of closes.splice(0).reverse())close();});
const secrets={a:'1'.repeat(64),b:'2'.repeat(64)};
function setup(){const s=groupServiceFixture(),root=mkdtempSync(join(tmpdir(),'qgroup-scoped-notify-'));closes.push(()=>{s.close();rmSync(root,{recursive:true,force:true});});const config=(g=a)=>({groupId:g,credential:g===a?s.keys.nameA:s.keys.nameB,secret:g===a?secrets.a:secrets.b,url:'http://127.0.0.1:3002/activity-changed',stateFile:join(root,g+'.json')});const notifier=(g=a,fetcher:typeof fetch=async(_url,init)=>ack(config(g).secret,init!))=>{const n=new ScopedGroupNameWebhook(s.db,config(g),()=>{},fetcher);closes.push(()=>n.close());return n;};const state=(g=a)=>JSON.parse(readFileSync(config(g).stateFile,'utf8'));return {...s,root,config,notifier,state};}
function ack(secret:string,init:RequestInit){const headers=new Headers(init.headers);return new Response(null,{status:202,headers:{'x-reminder-ack':webhookMAC(secret,headers.get('x-reminder-timestamp')!,String(init.body),true)}});}
it('isolates fingerprint/pending/ACK and source writes from all other groups',async()=>{
 const s=setup(),sent:object[]=[],an=s.notifier(a,async(_url,init)=>{expect(s.state(a).pendingId).toBeTruthy();sent.push(JSON.parse(String(init!.body)));return ack(secrets.a,init!);}),bn=s.notifier(s.b,async(_url,init)=>{sent.push(JSON.parse(String(init!.body)));return ack(secrets.b,init!);});
 an.observe();bn.observe();await an.deliver();await bn.deliver();expect(sent).toHaveLength(2);expect(Object.keys(sent[0]!)).toEqual(['version','groupId','id']);expect(JSON.stringify(sent)).not.toMatch(/location|title|credential|person|room|name/);
 const b=readFileSync(s.config(s.b).stateFile);s.db.prepare("UPDATE events SET location='A changed' WHERE group_id=? AND id='0123456789abcdef'").run(a);an.observe();bn.observe();expect(s.state(a).pendingId).toBeTruthy();expect(readFileSync(s.config(s.b).stateFile)).toEqual(b);await an.deliver();await bn.deliver();expect(sent).toHaveLength(3);expect(statSync(s.config(a).stateFile).mode&0o777).toBe(0o600);
});
it('ignores title/roster/private/rolled-back changes and preserves pending over restart',async()=>{
 const s=setup(),n=s.notifier();n.observe();await n.deliver();const original=readFileSync(s.config().stateFile);
 s.db.prepare("UPDATE events SET title='title',location='private change' WHERE group_id=? AND id='invite'").run(a);s.db.prepare("UPDATE events SET title='title' WHERE group_id=?").run(a);s.db.prepare("UPDATE attendees SET name='name' WHERE group_id=?").run(a);n.observe();expect(readFileSync(s.config().stateFile)).toEqual(original);
 expect(()=>s.db.transaction(()=>{s.db.prepare("UPDATE events SET bot_enabled=0 WHERE group_id=?").run(a);n.observe();throw Error('rollback');})()).toThrow('rollback');n.observe();expect(readFileSync(s.config().stateFile)).toEqual(original);
 s.db.prepare("UPDATE events SET duration_hours=5 WHERE group_id=? AND id='0123456789abcdef'").run(a);n.observe();const pending=s.state().pendingId;n.close();const replacement=s.notifier();replacement.observe(true);expect(s.state().pendingId).toBe(pending);await replacement.deliver();expect(s.state().pendingId).toBeNull();
});
it('retains an overlapping invalidation and prevents revoked pending from hitting the network',async()=>{
 const s=setup();let release!:(r:Response)=>void,initial!:RequestInit;let sends=0;
 const n=s.notifier(a,async(_url,init)=>{sends++;initial=init!;return new Promise<Response>(resolve=>release=resolve);});n.observe();const delivery=n.deliver();
 s.db.prepare("UPDATE events SET lifecycle='ongoing' WHERE group_id=? AND id='0123456789abcdef'").run(a);n.observe();const current=s.state().pendingId;release(ack(secrets.a,initial));await delivery;expect(s.state().pendingId).toBe(current);
 s.db.prepare("UPDATE group_service_grants SET active=0,revision=revision+1 WHERE group_id=? AND purpose='group_name'").run(a);await n.deliver();expect(sends).toBe(1);expect(s.state().pendingId).toBe(current);
});
it('failed/wrong-group ACKs remain retryable while the other group completes',async()=>{
 const s=setup(),an=s.notifier(a,async(_url,init)=>ack(secrets.b,init!)),bn=s.notifier(s.b);an.observe();bn.observe();const id=s.state().pendingId;await an.deliver();await bn.deliver();expect(s.state().pendingId).toBe(id);expect(s.state(s.b).pendingId).toBeNull();
 an.close();const retry=s.notifier();await retry.deliver();expect(s.state().pendingId).toBeNull();
});
it('preserves a wake-up when ACK-state persistence fails and never sends unpersisted work',async()=>{
 const s=setup();let sends=0;const n=s.notifier(a,async(_url,init)=>{sends++;if(sends===1){rmSync(s.config().stateFile);mkdirSync(s.config().stateFile);}return ack(secrets.a,init!);});n.observe();const id=s.state().pendingId;await n.deliver();expect(sends).toBe(1);
 rmSync(s.config().stateFile,{recursive:true});await n.deliver();expect(sends).toBe(2);expect(s.state().pendingId).toBeNull();n.close();
 const other=s.notifier(s.b,async(_url,init)=>{sends++;return ack(secrets.b,init!);});mkdirSync(s.config(s.b).stateFile);other.observe();await other.deliver();expect(sends).toBe(2);rmSync(s.config(s.b).stateFile,{recursive:true});await other.deliver();expect(sends).toBe(3);expect(s.state(s.b).pendingId).toBeNull();expect(id).toBeTruthy();
});
it('rejects legacy/rebound/foreign-lineage state instead of adopting or overwriting it',()=>{
 const s=setup(),n=s.notifier();n.observe();n.close();const before=readFileSync(s.config().stateFile);
 expect(()=>new ScopedGroupNameWebhook(s.db,{...s.config(s.b),stateFile:s.config().stateFile},()=>{})).toThrow('offline review');expect(()=>new ScopedGroupNameWebhook(s.db,{...s.config(),url:'http://127.0.0.1:3003/activity-changed'},()=>{})).toThrow('offline review');expect(readFileSync(s.config().stateFile)).toEqual(before);
 writeFileSync(s.config().stateFile,JSON.stringify({version:1,fingerprint:'a'.repeat(64),pendingId:null,deliveredAt:null}),{mode:0o600});const legacy=readFileSync(s.config().stateFile);expect(()=>s.notifier()).toThrow('offline review');expect(readFileSync(s.config().stateFile)).toEqual(legacy);
});
it('loads only explicit private per-group configuration and rejects shared state files or bad permissions',()=>{
 const s=setup(),file=join(s.root,'config.json'),save=(groups:object[])=>writeFileSync(file,JSON.stringify({version:2,groups}),{mode:0o600});expect(scopedGroupNameWebhookConfigs(undefined)).toEqual([]);save([s.config(),s.config(s.b)]);expect(scopedGroupNameWebhookConfigs(file)).toHaveLength(2);
 for(const groups of [[s.config(),s.config()],[s.config(),{...s.config(s.b),stateFile:s.config().stateFile}],[{...s.config(),groupId:'wrong'}],[{...s.config(),credential:'short'}],[{...s.config(),url:'http://u:p@localhost/activity-changed'}]]){save(groups);expect(()=>scopedGroupNameWebhookConfigs(file)).toThrow();}
 save([s.config()]);chmodSync(file,0o644);expect(()=>scopedGroupNameWebhookConfigs(file)).toThrow();
});
it('captures configuration before asynchronous work so caller mutation cannot redirect a pending group',async()=>{
 const s=setup(),config=s.config(),sent:{url:unknown;body:unknown}[]=[];
 const notifier=new ScopedGroupNameWebhook(s.db,config,()=>{},async(url,init)=>{sent.push({url,body:JSON.parse(String(init!.body))});return ack(secrets.a,init!);});closes.push(()=>notifier.close());notifier.observe();const pending=s.state().pendingId;
 Object.assign(config,s.config(s.b));await notifier.deliver();expect(sent).toEqual([{url:'http://127.0.0.1:3002/activity-changed',body:{version:2,groupId:a,id:pending}}]);expect(s.state().pendingId).toBeNull();
});
