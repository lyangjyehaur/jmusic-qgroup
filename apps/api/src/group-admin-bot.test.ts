import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,configureGroupBotBinding,requirePlatformRole,changeGroupMemberships,enqueueGroupDelivery,requireActivityGrantGroup,type DB} from '@qgroup/database';
import {defaultBotPolicy,DomainError} from '@qgroup/domain';
import {BotPolicyView,BOT_KINDS} from '@qgroup/contracts';
import {fixture} from '../testsupport/fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {registerGroupAdminBot,groupAdminBotView} from './group-admin-bot';
import {registerGroupBotDeliveries} from './group-bot-deliveries';
import {registerHttpResponseValidation} from './http-responses';
import {adminBotView,previewBotPolicy} from './admin-bot';
import {BotOutboxWorker} from '../../bot/src/outbox';
import {loadBotConfig} from '../../bot/src/config';
const a='g_'+'a'.repeat(32),time=new Date('2026-12-06T08:00:00Z'),origin='https://bot-admin.invalid',cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>['events','bot_outbox','bot_settings','bot_settings_history','group_bot_runtime','group_request_results','group_bot_policy_operations','group_bot_retry_operations','event_audit'].map(table=>db.prepare('SELECT * FROM '+table+' WHERE group_id=? ORDER BY rowid').all(g));
async function setup(){
 const db=openDatabase(':memory:'),old=openDatabase(':memory:');for(const d of [db,old]){fixture(d);d.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false})));d.prepare("UPDATE events SET bot_enabled=1,starts_at='2099-12-12T08:00:00Z',deadline='2099-12-11T08:00:00Z' WHERE id='listen'").run();}
 db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
 migrateGroupIsolation(db,{sourceId:'unit-bot-admin',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')").run();const platform=requirePlatformRole(db,'alice','group_operations'),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 changeGroupMemberships(db,requireGroupMember(db,b,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},time);
 db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false})),b);
 db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,bot_enabled,created_at) VALUES(?,'b-event','alice','B title','其他','B location','2099-12-12T08:00:00Z','2099-12-11T08:00:00Z',8,'B only content',1,'unit')").run(b);
 const bind=(g:string,revision=0,target=g)=>configureGroupBotBinding(db,platform,g,{provider:'qq',appId:'app',platformGroupId:target,qqGroupNumber:null,status:'active',revision},time);bind(a);bind(b);
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});
 const defaults={baseURL:origin,keyboard:true};registerGroupAdminBot(app,db,security,()=>time,defaults);registerGroupBotDeliveries(app,db,security,()=>time,defaults);await app.ready();cleanup.push(async()=>{await app.close();db.close();old.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 const writeHeaders=(g=b,user='alice',context=requireGroupMember(db,g,user))=>({...headers(user),origin,'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)}),'x-group-scope':groupAuthorityScope(accountScope(user),context)});
 const get=(path='admin/bot',g=b,user='alice',patch:object={})=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:{...headers(user),...patch}});
 const post=(path:string,input:object,g=b,key=randomUUID(),user='alice',patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/'+path,headers:{...writeHeaders(g,user),'idempotency-key':key,...patch},payload:input});
 const read=(g=b)=>groupAdminBotView(db,requireGroupMember(db,g,'alice'),defaults);
 const save=async(patch:object={},g=b,key=randomUUID())=>{const view=read(g),input={command:'save',revision:view.revision,config:{...view.config,...patch},confirm:true},response=await post('admin/bot',input,g,key);return {input,response,key};};
 const event=(g:string)=>g===a?'listen':'b-event';
 const enqueue=(g=b,kind='activity_published',status='failed',lastError='unit failure')=>{enqueueGroupDelivery(db,requireGroupMember(db,g,'alice'),{entity:{kind:'activity',id:event(g)},kind:kind as any,channel:'group',payload:{text:'notice '+g},factKey:randomUUID()},time);const row=db.prepare('SELECT CAST(id AS TEXT) id FROM bot_outbox WHERE group_id=? ORDER BY id DESC LIMIT 1').get(g) as {id:string};db.prepare('UPDATE bot_outbox SET status=?,last_error=? WHERE group_id=? AND id=?').run(status,lastError,g,BigInt(row.id));return row.id;};
 const review=async(id:string,g=b,user='alice')=>{const response=await get('activities/'+event(g)+'/bot-deliveries/'+id,g,user);expect(response.statusCode,response.body).toBe(200);return response.json();};
 const retry=(id:string,token:string,g=b,key=randomUUID(),user='alice',patch:object={})=>post('activities/'+event(g)+'/bot-deliveries/'+id+'/retry',{reviewToken:token,confirm:true},g,key,user,patch);
 return {db,old,app,security,b,bind,headers,writeHeaders,get,post,read,save,enqueue,review,retry,event,defaults};
}
it('preserves the original bot policy projection and exact original previews',async()=>{
 const s=await setup(),legacy=adminBotView(s.old,s.defaults),view=BotPolicyView.parse((await s.get('admin/bot',a)).json());
 expect({...view,config:{...view.config,groups:null},group_status:legacy.group_status}).toEqual(legacy);
 for(const kind of Object.keys(BOT_KINDS) as (keyof typeof BOT_KINDS)[]){
  const original=previewBotPolicy(view.config,kind,time,s.defaults),response=await s.post('admin/bot/preview',{config:view.config,kind},a);
  expect(response.statusCode,response.body).toBe(200);expect(response.json(),kind).toEqual(original);
 }
 for(const [kind,path] of [['activity_published','/activities/preview'],['time_poll_published','/time-polls/preview']] as const){
  const response=await s.post('admin/bot/preview',{config:s.read().config,kind});expect(response.statusCode,response.body).toBe(200);
  expect(JSON.stringify(response.json())).toContain(origin+'/g/'+s.b+path);expect(JSON.stringify(response.json())).not.toMatch(/\/\?poll=|\/\?event=/);
 }
 expect((await s.get()).headers['cache-control']).toBe('no-store');
});
it('saves/reverts with CAS, exact replay and per-group unknown-operation recovery',async()=>{
 const s=await setup(),beforeA=snapshot(s.db,a),first=await s.save({deadline_hours:12});expect(first.response.statusCode,first.response.body).toBe(200);const result=first.response.json(),second=await s.save({deadline_hours:24});expect(second.response.statusCode).toBe(200);
 const before=snapshot(s.db,s.b);expect((await s.post('admin/bot',first.input,s.b,first.key)).json()).toEqual(result);expect(snapshot(s.db,s.b)).toEqual(before);expect((await s.get('admin/bot/operation-results/'+first.key)).json()).toEqual({state:'completed',result});expect((await s.get('admin/bot/operation-results/'+first.key,a)).json()).toEqual({state:'not_found'});
 expect((await s.post('admin/bot',{...first.input,config:{...first.input.config,deadline_hours:11}},s.b,first.key)).statusCode).toBe(409);expect((await s.post('admin/bot',first.input)).statusCode).toBe(409);
 expect((await s.post('admin/bot',{command:'revert',revision:s.read().revision,confirm:true})).statusCode).toBe(200);expect(s.read().config.deadline_hours).toBe(12);expect(snapshot(s.db,a)).toEqual(beforeA);
});
it('never accepts another source group in policy, previews or a previous revision after rebind',async()=>{
 const s=await setup(),before=snapshot(s.db,s.b),other={...s.read().config,groups:[{id:a,name:'foreign',replies:true,broadcast:true,welcome:false}]};expect((await s.save(other)).response.statusCode).toBe(409);
 const input={command:'save',revision:s.read().revision,config:other,confirm:true};expect((await s.post('admin/bot',input)).statusCode).toBe(409);expect((await s.post('admin/bot/preview',{config:other,kind:'activity_published'})).statusCode).toBe(409);expect(snapshot(s.db,s.b)).toEqual(before);
 const saved=await s.save({deadline_hours:12});expect(saved.response.statusCode).toBe(200);expect((await s.save({deadline_hours:24})).response.statusCode).toBe(200);s.bind(s.b,1,'new-target');expect((await s.post('admin/bot',{command:'revert',revision:2,confirm:true})).statusCode).toBe(409);
});
it('requires this group administrator and device scope on writes, replay and results',async()=>{
 const s=await setup(),saved=await s.save({deadline_hours:12});for(const path of ['admin/bot','admin/bot/operation-results/'+saved.key,'admin/bot/deliveries'])expect((await s.get(path,s.b,'bob')).statusCode).toBe(403);
 for(const patch of [{origin:'https://evil.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{'x-group-scope':s.writeHeaders(a)['x-group-scope']}])expect((await s.post('admin/bot',saved.input,s.b,saved.key,'alice',patch)).statusCode).toBeGreaterThanOrEqual(400);
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'alice',role:'member',status:'active',revision:1}]},time);expect((await s.post('admin/bot',saved.input,s.b,saved.key)).statusCode).toBe(403);expect((await s.get('admin/bot/operation-results/'+saved.key)).statusCode).toBe(403);
});
it('changes pending work and schedule only in the configured group and retains simulation history',async()=>{
 const s=await setup(),source=s.enqueue(a,'activity_published','pending'),pending=s.enqueue(s.b,'activity_published','pending'),simulated=s.enqueue(s.b,'activity_published','skipped','dry-run');s.db.prepare("UPDATE bot_outbox SET simulated_at='unit' WHERE id=?").run(BigInt(simulated));
 const beforeA=snapshot(s.db,a);expect((await s.save({enabled:false})).response.statusCode).toBe(200);expect(s.db.prepare('SELECT status FROM bot_outbox WHERE id=?').get(BigInt(source))).toEqual({status:'pending'});expect(s.db.prepare('SELECT status FROM bot_outbox WHERE id=?').get(BigInt(pending))).toEqual({status:'skipped'});expect(s.db.prepare('SELECT simulated_at FROM bot_outbox WHERE id=?').get(BigInt(simulated))).toEqual({simulated_at:'unit'});expect(snapshot(s.db,a)).toEqual(beforeA);
 expect((await s.save({enabled:true})).response.statusCode).toBe(200);expect(s.db.prepare("SELECT count(*) n FROM bot_outbox WHERE group_id=? AND kind IN ('deadline_reminder','estimated_over_reminder')").get(s.b)).toMatchObject({n:1});
});
it('contains delivery lists, titles, review tokens and retries inside a single group',async()=>{
 const s=await setup(),old=s.enqueue(a),id=s.enqueue(),beforeA=snapshot(s.db,a),view=await s.review(id),key=randomUUID();expect(view.blocker).toBeNull();expect((await s.get('admin/bot/deliveries')).json().entries.map((row:any)=>row.id)).toEqual([id]);expect((await s.get('admin/bot/deliveries/'+old)).statusCode).toBe(404);
 expect((await s.retry(id,(await s.review(old,a)).reviewToken)).statusCode).toBe(409);const response=await s.retry(id,view.reviewToken,s.b,key);expect(response.statusCode,response.body).toBe(200);const result=response.json();
 expect((await s.get('bot-delivery-results/'+key)).json()).toEqual({state:'completed',result});expect((await s.retry(id,view.reviewToken,s.b,key)).json()).toEqual(result);expect((await s.get('bot-delivery-results/'+key,a)).json()).toEqual({state:'not_found'});
 expect(s.db.prepare('SELECT target,status FROM bot_outbox WHERE group_id=? AND id=?').get(s.b,BigInt(result.queuedId))).toEqual({target:s.b,status:'pending'});expect(snapshot(s.db,a)).toEqual(beforeA);
 expect((await s.get('admin/bot/deliveries/'+id)).json().reviewToken).toBeNull();expect((await s.get('admin/bot/deliveries/'+id)).json().blocker).toContain('授權入口');expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it.each(['policy','binding','visibility'] as const)('rejects stale retry review after %s changes without modifying another group',async changed=>{
 const s=await setup(),id=s.enqueue(),view=await s.review(id),beforeA=snapshot(s.db,a);if(changed==='policy')expect((await s.save({deadline_hours:12})).response.statusCode).toBe(200);else if(changed==='binding')s.bind(s.b,1,'new-target');else s.db.prepare("UPDATE events SET visibility='invite' WHERE group_id=? AND id='b-event'").run(s.b);
 const before=snapshot(s.db,s.b),response=await s.retry(id,view.reviewToken);expect(response.statusCode,response.body).toBe(409);expect(snapshot(s.db,s.b)).toEqual(before);expect(snapshot(s.db,a)).toEqual(beforeA);
});
it('blocks confirmed, sending, pending, unknown and unadopted legacy notifications',async()=>{
 const s=await setup();for(const [status,error] of [['sent','unit'],['sending','unit'],['pending','unit'],['skipped','平台結果未確認']] as const){const id=s.enqueue(s.b,'activity_published',status,error);expect((await s.review(id)).reviewToken).toBeNull();}
 const id=String(s.db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,channel,target,payload_json,status,created_at) VALUES(?,'b-event','activity_published','legacy','group',?,'{}','failed','unit')").run(s.b,s.b).lastInsertRowid);expect((await s.review(id)).blocker).toContain('契約');
});
it('retains only immutable operation evidence, masks transport secrets and rejects receipt corruption',async()=>{
 const s=await setup(),id=s.enqueue(s.b,'activity_published','failed','https://transport.invalid/?access_token=secret Bearer credential'),view=await s.review(id);expect(view.delivery.lastError).not.toContain('secret');expect(view.delivery.lastError).not.toContain('credential');const key=randomUUID(),response=await s.retry(id,view.reviewToken,s.b,key);expect(response.statusCode,response.body).toBe(200);
 expect(()=>s.db.prepare('UPDATE group_bot_retry_operations SET original_id=queued_id').run()).toThrow('immutable');expect(()=>s.db.prepare('INSERT OR REPLACE INTO group_bot_retry_operations SELECT * FROM group_bot_retry_operations').run()).toThrow('replacement');
 s.db.prepare('UPDATE group_request_results SET response_json=? WHERE group_id=? AND request_key=?').run(JSON.stringify({...response.json(),queuedId:id}),s.b,key);expect((await s.get('bot-delivery-results/'+key)).statusCode).toBe(409);
});
it('permits a settlement grant to review/retry only its activity notifications and rechecks that grant on receipt recovery',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,'b-event','bob','unit')").run(s.b);
 s.db.prepare("INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,'settlement-role','b-event','bob','[\"settlement\"]','unit')").run(s.b);
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'bob',role:'member',status:'left',revision:1}]},time);
 const other=s.enqueue(),id=s.enqueue(s.b,'settlement_updated');expect((await s.get('activities/b-event/bot-deliveries/'+other,s.b,'bob')).statusCode).toBe(403);
 const grant=requireActivityGrantGroup(s.db,s.b,'b-event','bob'),view=await s.review(id,s.b,'bob'),key=randomUUID();expect(view.blocker).toBeNull();
 const response=await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/activities/b-event/bot-deliveries/'+id+'/retry',headers:{...s.writeHeaders(s.b,'bob',grant),'idempotency-key':key},payload:{reviewToken:view.reviewToken,confirm:true}});expect(response.statusCode,response.body).toBe(200);
 expect((await s.get('bot-delivery-results/'+key,s.b,'bob')).json()).toEqual({state:'completed',result:response.json()});
 s.db.prepare("DELETE FROM event_roles WHERE group_id=? AND event_id='b-event' AND user_id='bob'").run(s.b);expect((await s.get('bot-delivery-results/'+key,s.b,'bob')).statusCode).toBe(403);
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('allows current group administrators to inspect private event delivery and rechecks revocation',async()=>{
 const s=await setup(),id=s.enqueue();s.db.prepare("UPDATE events SET owner_id='bob',visibility='invitation' WHERE group_id=? AND id='b-event'").run(s.b);
 expect((await s.get('admin/bot/deliveries/'+id)).statusCode).toBe(200);expect((await s.get('activities/b-event/bot-deliveries/'+id)).statusCode).toBe(200);
 s.db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.b);
 expect((await s.get('admin/bot/deliveries/'+id)).statusCode).toBe(403);expect((await s.get('activities/b-event/bot-deliveries/'+id)).statusCode).toBe(404);
});
it('offers a disabled administrative recovery after rebinding while workers keep rejecting the stale policy',async()=>{
 const s=await setup();expect((await s.save({deadline_hours:12})).response.statusCode).toBe(200);const beforeA=snapshot(s.db,a);s.bind(s.b,1,'new-target');
 const view=(await s.get()).json();expect(view).toMatchObject({bindingReviewRequired:true,config:{enabled:false,groups:[]},group_status:{groups:[{id:'new-target',configured:false,broadcast:false}]}});expect(JSON.stringify(view)).not.toContain(s.b);
 const response=await s.save({enabled:true,groups:[{id:'new-target',name:'',replies:true,broadcast:true,welcome:false}]});expect(response.response.statusCode,response.response.body).toBe(200);expect(s.read().bindingReviewRequired).toBe(false);
 expect((await s.post('admin/bot',{command:'revert',revision:s.read().revision,confirm:true})).statusCode).toBe(409);expect(snapshot(s.db,a)).toEqual(beforeA);
});
it('preserves the in-flight delivery claim when administrators close notifications and records the confirmed result',async()=>{
 const s=await setup(),id=s.enqueue(s.b,'activity_published','pending'),beforeA=snapshot(s.db,a);let entered!:()=>void,release!:()=>void;
 const starting=new Promise<void>(resolve=>{entered=resolve;}),reply=new Promise<void>(resolve=>{release=resolve;}),config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_ALLOWED_HOSTS:'bot-admin.invalid',KANBAN_BOT_BASE_URL:origin});
 const worker=new BotOutboxWorker(s.db,config,{post:async(_path,_body,_signal,beforeSend)=>{beforeSend?.();entered();await reply;return {ok:true,code:0,status:200,data:{id:'synthetic-confirmed'},kind:'ok',platformTrace:null};}},{now:()=>time}),work=worker.pollOnce();await starting;
 expect((await s.save({enabled:false})).response.statusCode).toBe(200);expect(s.db.prepare('SELECT status FROM bot_outbox WHERE id=?').get(BigInt(id))).toEqual({status:'sending'});release();expect((await work).sent).toBe(1);
 expect(s.db.prepare('SELECT status,sent_at FROM bot_outbox WHERE id=?').get(BigInt(id))).toEqual({status:'sent',sent_at:time.toISOString().slice(0,19)+'+00:00'});expect(snapshot(s.db,a)).toEqual(beforeA);
});
