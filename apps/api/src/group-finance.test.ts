import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {ActivityArrangementInput,FinancePreview,FinanceView,FinanceCommand,type FinanceTransaction} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityGrantGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createSecurity,hash,accountScope} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupBusiness} from './group-business';
import {registerGroupActivityDrafts} from './group-activity-drafts';
import {registerGroupFinance} from './group-finance';
import {createGroupActivity} from './group-activity-commands';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {eventRow} from './activity-arrangements';
import {financeView,accountKey} from './finance-context';
import {previewFinance,executeFinance,financeToken} from './finance';
import {createActivityBot} from './activity-bot';
import {groupFinanceView,groupFinanceEntries} from './group-finance-context';
import {readGroupFinanceResult} from './group-finance-results';
const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://finance.invalid';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
let serial=1000;const uid=()=> (++serial).toString(16).padStart(16,'0');
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(groupId)]);
function seed(db:DB){
 fixture(db);db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('dave',hash('fixture-dave'),'管理員',moment.toISOString());
 db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-dave'),'dave',moment.toISOString());
 db.exec("INSERT INTO event_roles VALUES('helper','listen','bob','[]','before'); INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('aaaaaaaaaaaaaaaa','listen','alice','alice','小青','self','confirmed','before','before'),('bbbbbbbbbbbbbbbb','listen','bob','bob','小白','self','confirmed','before','before'),('cccccccccccccccc','listen','alice',NULL,'同行','self','confirmed','before','before')");
}
async function setup(){
 const source=openDatabase(':memory:'),db=openDatabase(':memory:');seed(source);seed(db);
 migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice','dave']},'offline:unit',moment);
 const activity=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'帳本測試',category:'其他',location:'B 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:5}),publish:true,confirm:true,acceptConditions:true},moment);
 db.prepare("INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,'resource-bob',?,'bob','[]',?)").run(groupB,activity.id,moment.toISOString());
 db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(groupB,activity.id,moment.toISOString());
 db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,name,note,payer_kind,status,created_at,updated_at) VALUES(?,'eeeeeeeeeeeeeeee',?,'bob','bob','活動保存姓名','','self','confirmed',?,?),(?,'dddddddddddddddd',?,'alice',NULL,'未綁定同行','','self','confirmed',?,?)").run(groupB,activity.id,moment.toISOString(),moment.toISOString(),groupB,activity.id,moment.toISOString(),moment.toISOString());
 db.prepare("UPDATE events SET bot_enabled=1 WHERE group_id=? AND id=?").run(groupB,activity.id);
 db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','synthetic-app','synthetic-group',NULL,'active',1,?)").run(groupB,moment.toISOString());
 db.prepare("INSERT INTO group_bot_binding_history VALUES(?,'qq',1,'offline:unit',NULL,?,?)").run(groupB,JSON.stringify({appId:'synthetic-app',platformGroupId:'synthetic-group',status:'active',revision:1}),moment.toISOString());
 db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({enabled:true,groups:[{id:'synthetic-group',name:'測試',replies:true,broadcast:true}]}),groupB);
 const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:error instanceof Error?error.message:'unknown'});});
 registerGroupBusiness(app,db,security,()=>moment);registerGroupActivityDrafts(app,db,security,()=>moment);registerGroupFinance(app,db,security,()=>moment,{enabled:true,personalQueue:true,baseURL:origin,keyboard:true});await app.ready();cleanup.push(async()=>{await app.close();db.close();source.close();});
 const headers=(actor='alice')=>({cookie:'kanban_session=fixture-'+actor,'x-account-scope':accountScope(actor)});
 const context=(groupId=groupB,id=activity.id,actor='alice')=>{try{return requireGroupMember(db,groupId,actor);}catch{return requireActivityGrantGroup(db,groupId,id,actor);}};
 const writeHeaders=(groupId=groupB,id=activity.id,actor='alice')=>{const ctx=context(groupId,id,actor),user={kind:'member' as const,id:actor,nickname:actor,tokenHash:hash('fixture-'+actor),scope:accountScope(actor)};return {...headers(actor),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,ctx),'idempotency-key':randomUUID()};};
 const base=(groupId=groupB,id=activity.id)=>'/api/v2/groups/'+groupId+'/activities/'+id;
 const revision=(groupId=groupB,id=activity.id)=>(db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,id) as {revision:number}).revision;
 const tx=(kind:z.infer<typeof FinanceTransaction>['kind'],patch:Record<string,unknown>={},id=activity.id)=>({kind,amount:'10.00',occurred_at:'2026-12-06T07:00:00Z',note:'備註',reason:'核對依據',method:'other',payer_id:accountKey(id,'alice'),custodian_id:accountKey(id,'alice'),funder_id:accountKey(id,'bob'),from_id:accountKey(id,'alice'),to_id:accountKey(id,'bob'),funding:'payer',merchant:'測試店家',custom_parties:[],...patch});
 const preview=(operation:object,actor='alice',groupId=groupB,id=activity.id)=>app.inject({method:'POST',url:base(groupId,id)+'/finance/preview',headers:writeHeaders(groupId,id,actor),payload:{revision:revision(groupId,id),operation}});
 const prepared=async(operation:object,actor='alice',groupId=groupB,id=activity.id)=>{const p=await preview(operation,actor,groupId,id);expect(p.statusCode,p.body).toBe(200);return {method:'POST' as const,url:base(groupId,id)+'/finance',headers:writeHeaders(groupId,id,actor),payload:{revision:revision(groupId,id),operation,preview_token:FinancePreview.parse(p.json()).preview_token,confirm:true}};};
 const write=async(operation:object,actor='alice',groupId=groupB,id=activity.id)=>app.inject(await prepared(operation,actor,groupId,id));
 const view=async(actor='alice',groupId=groupB,id=activity.id,query='')=>{const r=await app.inject({url:base(groupId,id)+'/finance'+query,headers:headers(actor)});expect(r.statusCode,r.body).toBe(200);return FinanceView.parse(r.json());};
 const record=async(kind:Parameters<typeof tx>[0],patch:Record<string,unknown>={})=>{const id=uid();const r=await write({command:'record',id,transaction:tx(kind,patch)});expect(r.statusCode,r.body).toBe(200);return id;};
 return {db,source,app,groupB,id:activity.id,base,headers,writeHeaders,context,revision,tx,preview,prepared,write,view,record};
}
type Setup=Awaited<ReturnType<typeof setup>>;
function bill(s:Setup,rooms=false){
 const a=accountKey(s.id,'alice'),b=accountKey(s.id,'bob'),people=s.db.prepare('SELECT id,user_id FROM attendees WHERE group_id=? AND event_id=? AND user_id IS NOT NULL').all(s.groupB,s.id) as {id:string;user_id:string}[];
 const invoice={input:{custom_payers:[]},collector:{id:a,name:'小青'},total_cents:1000,payers:[{id:a,name:'小青',label:'小青',amount_cents:500},{id:b,name:'活動保存姓名',label:'活動保存姓名',amount_cents:500}],people:people.map(p=>({id:p.id,payments:[{payer_id:accountKey(s.id,p.user_id),amount_cents:500}]})),items:rooms?people.map((p,i)=>({id:i?'2222222222222222':'1111111111111111',amount_cents:500,breakdown:[{person_id:p.id}]})):[],rooms:rooms?[{id:'1111111111111111',name:'一房',payer_id:a,payer_name:'小青'},{id:'2222222222222222',name:'二房',payer_id:a,payer_name:'小青'}]:[]};
 s.db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,1,1000,2,'','before','alice','小青','published','[]')").run(s.groupB,s.id);
 s.db.prepare('INSERT INTO settlement_details(group_id,event_id,version,snapshot_json) VALUES(?,?,1,?)').run(s.groupB,s.id,JSON.stringify(invoice));return invoice;
}
it('preserves exact original previews and unsubmitted forms through every ledger prefix',async()=>{
 const s=await setup(),expense=uid(),deposit=uid(),apply=uid(),a=accountKey('listen','alice'),b=accountKey('listen','bob');
 expect(groupFinanceView(s.db,requireGroupMember(s.db,groupA,'alice'),'listen')).toEqual(financeView(s.source,eventRow(s.source,'listen')!,'alice'));
 const operations=[
 {command:'record',id:uid(),transaction:s.tx('collection',{amount:'50',payer_id:b},'listen')},
 {command:'record',id:expense,transaction:s.tx('expense',{amount:'20',funding:'pool'},'listen')},
 {command:'record',id:deposit,transaction:s.tx('deposit',{amount:'10'},'listen')},
 {command:'record',id:uid(),transaction:s.tx('deposit_return',{amount:'2',reference_id:deposit},'listen')},
 {command:'record',id:apply,transaction:s.tx('deposit_apply',{amount:'8',reference_id:deposit},'listen')},
 {command:'record',id:uid(),transaction:s.tx('merchant_refund',{amount:'1',reference_id:apply},'listen')},
 {command:'record',id:uid(),transaction:s.tx('merchant_refund',{amount:'1',reference_id:expense,funding:'pool'},'listen')},
 {command:'record',id:uid(),transaction:s.tx('refund',{amount:'5',payer_id:b,funding:'pool'},'listen')},
 {command:'record',id:uid(),transaction:s.tx('reimbursement',{amount:'2',funding:'pool'},'listen')},
 {command:'record',id:uid(),transaction:s.tx('credit_transfer',{amount:'1',from_id:b,to_id:a},'listen')},
 {command:'record',id:uid(),transaction:s.tx('cash_transfer',{amount:'1'},'listen')},
 {command:'record',id:uid(),transaction:s.tx('refund',{amount:'1',payer_id:b,funder_id:a,funding:'payer'},'listen')}
 ];
 const user={id:'alice',nickname:'小青'},bot=createActivityBot(s.source,()=>moment,{enabled:false});
 for(const op of operations){const operation=FinanceCommand.parse(op),expected=previewFinance(s.source,eventRow(s.source,'listen')!,user,operation,moment),actual=await s.preview(op,'alice',groupA,'listen');expect(actual.statusCode,actual.body).toBe(200);expect(actual.json()).toEqual(expected);
  const event=eventRow(s.source,'listen')!;s.source.transaction(()=>executeFinance(s.source,event,user,{revision:event.revision,operation,preview_token:expected.preview_token},moment,bot,()=>{})).immediate();
  const headers=s.writeHeaders(groupA,'listen'),payload={revision:event.revision,operation,preview_token:expected.preview_token,confirm:true},request={method:'POST' as const,url:s.base(groupA,'listen')+'/finance',headers,payload};
  const saved=await s.app.inject(request);expect(saved.statusCode,saved.body).toBe(200);expect((await s.app.inject(request)).json()).toEqual(saved.json());
  expect(s.db.prepare('SELECT signature,created_at,response_json FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupA,'alice',headers['idempotency-key'])).toEqual({signature:'finance:listen:'+hash(JSON.stringify(payload)),created_at:'2026-12-06T08:00:00+00:00',response_json:saved.body});
  const conflict=await s.app.inject({...request,payload:{...payload,operation:{...operation,transaction:{...('transaction' in operation?operation.transaction:{}),note:'changed'}}}});expect(conflict.statusCode).toBe(409);expect(conflict.json().code).toBe('FINANCE_OPERATION');expect(conflict.json().message).toBe('這個操作編號已用於另一份內容');
  expect(await s.view('alice',groupA,'listen')).toEqual(financeView(s.source,eventRow(s.source,'listen')!,'alice'));
 }
});

it('rejects an unscoped finance token for a new group without writing or creating a receipt',async()=>{
 const s=await setup(),operation={command:'record',id:uid(),transaction:s.tx('expense')},request=await s.prepared(operation),preview=await s.preview(operation);
 const oldToken=financeToken(s.db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(s.groupB,s.id) as ReturnType<typeof eventRow> & {},FinancePreview.parse(preview.json()).command);
 expect(request.payload.preview_token).not.toBe(oldToken);const before=capture(s.db,s.groupB);
 const denied=await s.app.inject({...request,payload:{...request.payload,preview_token:oldToken}});expect(denied.statusCode,denied.body).toBe(409);expect(denied.json().code).toBe('FINANCE_OPERATION');expect(capture(s.db,s.groupB)).toEqual(before);
 expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND request_key=?').get(s.groupB,request.headers['idempotency-key'])).toBeUndefined();
});

it('isolates B writes, original IDs, payer/reference IDs, reports, notifications and complete recovery from A',async()=>{
 const s=await setup(),before=capture(s.db,groupA),operation={command:'record',id:uid(),transaction:s.tx('deposit')},request=await s.prepared(operation),saved=await s.app.inject(request);expect(saved.statusCode,saved.body).toBe(200);
 expect((await s.app.inject(request)).json()).toEqual(saved.json());expect(groupFinanceEntries(s.db,s.context(),s.id)).toHaveLength(1);
 const results='/api/v2/groups/'+s.groupB+'/activities/finance-results/'+request.headers['idempotency-key'];expect((await s.app.inject({url:results,headers:s.headers()})).json()).toEqual({state:'completed',result:saved.json()});
 expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/activities/operation-results/'+request.headers['idempotency-key'],headers:s.headers()})).json()).toEqual({state:'completed',result:{...saved.json(),removed:false}});
 expect((await s.app.inject({url:results.replace(s.groupB,groupA),headers:s.headers()})).json()).toEqual({state:'not_found'});
 const originRead=await s.app.inject({method:'POST',url:s.base(groupA,'listen')+'/finance/origin',headers:s.writeHeaders(groupA,'listen'),payload:{kind:'record',id:operation.id}});expect(originRead.statusCode).toBe(409);
 expect((await s.preview({command:'record',id:uid(),transaction:s.tx('expense',{payer_id:accountKey('listen','alice')})})).statusCode).toBe(400);
 expect((await s.preview({command:'record',id:operation.id,transaction:s.tx('expense',{},'listen')},'alice',groupA,'listen')).statusCode).toBe(409);
 expect((await s.preview({command:'record',id:uid(),transaction:s.tx('deposit_apply',{reference_id:operation.id},'listen')},'alice',groupA,'listen')).statusCode).toBe(400);
 const notices=s.db.prepare('SELECT group_id,event_id FROM notifications WHERE group_id=?').all(s.groupB) as {group_id:string;event_id:string}[];expect(notices.every(r=>r.event_id===s.id)).toBe(true);
 expect(capture(s.db,groupA)).toEqual(before);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('keeps resource reports private, preserves saved guest names and payer origins, and grants no group membership',async()=>{
 const s=await setup(),before=capture(s.db,groupA),payer='person:dddddddddddddddd';
 s.db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='dave'").run(s.groupB);
 s.db.prepare("INSERT INTO attendee_payment_origins(group_id,attendee_id,payer_id,payer_name,claimant_owns,payer_user_id) VALUES(?,'dddddddddddddddd',?,'原付款人',1,NULL)").run(s.groupB,payer);
 s.db.prepare("UPDATE attendees SET user_id='bob',manager_id='bob',status='withdrawn' WHERE group_id=? AND id='dddddddddddddddd'").run(s.groupB);
 s.db.prepare("UPDATE users SET nickname='全站更名' WHERE id='bob'").run();
 expect((await s.view('bob')).parties.find(p=>p.id===accountKey(s.id,'bob'))?.name).toBe('活動保存姓名');
 const operation={command:'report',id:uid(),transaction:s.tx('expense',{payer_id:payer,note:'PRIVATE_NOTE',reason:'PRIVATE_REASON'})};expect((await s.write(operation,'bob')).statusCode).toBe(200);
 const own=await s.view('bob');expect(own.entries).toHaveLength(0);expect(own.reports[0]).toMatchObject({status:'pending',can_withdraw:true,payload:{parties:[{id:payer,name:'原付款人'}]}});
 expect((await s.view('dave')).reports).toHaveLength(0);expect((await s.preview({command:'accept',report_id:operation.id,reason:''},'dave')).statusCode).toBe(403);
 const audits=s.db.prepare("SELECT before_json,after_json,reason FROM event_audit WHERE group_id=? AND action='finance_report'").all(s.groupB);expect(JSON.stringify(audits)).not.toMatch(/PRIVATE_NOTE|PRIVATE_REASON/);
 expect((await s.write({command:'accept',report_id:operation.id,reason:''})).statusCode).toBe(200);expect((await s.view()).entries[0]).toMatchObject({id:operation.id,source_report_id:operation.id,payload:{note:'PRIVATE_NOTE',payer_id:payer,parties:[{id:payer,name:'原付款人'}]}});
 expect(s.db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(s.groupB,'bob')).toBeUndefined();expect(capture(s.db,groupA)).toEqual(before);
});

it('enforces current command authority, original content, CSRF and scope on replay and resource result reads',async()=>{
 const s=await setup(),req=await s.prepared({command:'record',id:uid(),transaction:s.tx('expense')}),url='/api/v2/groups/'+s.groupB+'/activities/finance-results/'+req.headers['idempotency-key'];
 for(const patch of [{origin:'https://foreign.invalid'},{'x-csrf-token':'bad'}])expect((await s.app.inject({...req,headers:{...req.headers,...patch}})).statusCode).toBe(403);
 expect((await s.app.inject({...req,headers:{...req.headers,'x-group-scope':s.writeHeaders(groupA,'listen')['x-group-scope']}})).statusCode).toBe(409);
 const race=await Promise.all([s.app.inject(req),s.app.inject(req)]);expect(race.map(r=>r.statusCode)).toEqual([200,200]);
 expect((await s.app.inject({...req,payload:{...req.payload,operation:{command:'record',id:uid(),transaction:s.tx('expense')}}})).statusCode).toBe(409);
 expect((await s.app.inject({url,headers:s.headers('bob')})).statusCode).toBe(404);
 s.db.prepare("UPDATE events SET owner_id='bob' WHERE group_id=? AND id=?").run(s.groupB,s.id);
 expect((await s.app.inject(req)).statusCode).toBe(200);
 s.db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);
 expect((await s.app.inject(req)).statusCode).toBe(409);
 expect((await s.app.inject({...req,headers:{...req.headers,...s.writeHeaders()}})).statusCode).toBe(403);expect((await s.app.inject({url,headers:s.headers()})).statusCode).toBe(403);
 const operation={command:'report',id:uid(),transaction:s.tx('expense',{payer_id:accountKey(s.id,'bob')})},report=await s.prepared(operation,'bob');expect((await s.app.inject(report)).statusCode).toBe(200);
 s.db.prepare("UPDATE events SET visibility='invite' WHERE group_id=? AND id=?").run(s.groupB,s.id);s.db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id='bob'").run(s.groupB,s.id);s.db.prepare("UPDATE events SET owner_id='alice' WHERE group_id=? AND id=?").run(s.groupB,s.id);s.db.prepare("DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id='bob'").run(s.groupB,s.id);
 expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/activities/finance-results/'+report.headers['idempotency-key'],headers:s.headers('bob')})).statusCode).toBe(404);
});

it('rolls back required business linkage and notifications, while optional bot failure preserves the journal',async()=>{
 const s=await setup();for(const table of ['event_audit','notifications','group_request_results','group_finance_operations']){
  s.db.exec('CREATE TRIGGER synthetic_fail BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'synthetic'); END");const r=await s.write({command:'record',id:uid(),transaction:s.tx('expense',{payer_id:accountKey(s.id,'bob')})});expect(r.statusCode,table+': '+r.body).toBe(500);expect(groupFinanceEntries(s.db,s.context(),s.id)).toHaveLength(0);expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND signature LIKE ?').get(s.groupB,'group-v1:%')).toBeUndefined();s.db.exec('DROP TRIGGER synthetic_fail');
 }
 s.db.exec("CREATE TRIGGER synthetic_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'synthetic'); END");await s.record('expense');expect(groupFinanceEntries(s.db,s.context(),s.id)).toHaveLength(1);
});

it('preserves exact large sequences and close audit checkpoints, and canonical bot finance cards',async()=>{
 const s=await setup(),before=capture(s.db,groupA);bill(s);const start=9007199254740993n,a=accountKey(s.id,'alice'),b=accountKey(s.id,'bob');
 for(let i=0;i<103;i++){const seq=start+BigInt(i);s.db.prepare("INSERT INTO finance_entries(group_id,seq,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES(?,?,?,?,'expense',?,'before','alice','小青','before')").run(s.groupB,seq,uid(),s.id,JSON.stringify({kind:'expense',amount_cents:0,payer_id:a,funding:'payer'}));}
 const first=await s.view();expect(first.entries[0]?.seq).toBe(String(start+102n));const second=await s.view('alice',s.groupB,s.id,'?before='+first.next_before);expect(second.entries.map(e=>e.seq)).toEqual([String(start+2n),String(start+1n),String(start)]);
 await s.record('expense',{amount:'10'});await s.record('collection',{amount:'5',payer_id:b});await s.record('reimbursement',{amount:'5',funding:'pool'});expect((await s.view()).close_blockers).toEqual([]);
 const p=await s.preview({command:'close'}),checkpoint=p.json().command.last_seq;expect((await s.write({command:'close'})).statusCode).toBe(200);expect((await s.view()).summary.state).toBe('closed');
 const stored=s.db.prepare("SELECT payload_json FROM finance_entries WHERE group_id=? AND kind='close'").get(s.groupB) as {payload_json:string};expect(stored.payload_json).toContain('"last_seq":'+checkpoint);expect(stored.payload_json).not.toContain('"last_seq":"');
 const audit=s.db.prepare("SELECT after_json FROM event_audit WHERE group_id=? AND action='finance_close'").get(s.groupB) as {after_json:string};expect(audit.after_json).toContain('"last_seq":'+checkpoint);
 expect((await s.write({command:'reopen',reason:'補資料'})).statusCode).toBe(200);expect((await s.view()).summary.state).toBe('collecting');
 const cards=s.db.prepare("SELECT payload_json FROM bot_outbox WHERE group_id=? AND channel='group' AND kind IN ('finance_closed','finance_reopened')").all(s.groupB) as {payload_json:string}[];expect(cards).toHaveLength(2);for(const card of cards)expect(card.payload_json).toContain('/g/'+s.groupB+'/activities/'+s.id);expect(capture(s.db,groupA)).toEqual(before);
});

it('recovers provable source receipts verbatim, leaving unknown audits unresolved',async()=>{
 const db=openDatabase(':memory:');seed(db);cleanup.push(async()=>{db.close();});const now=()=>moment,bot=createActivityBot(db,now,{enabled:false}),user={id:'alice',nickname:'小青'};
 const operation=FinanceCommand.parse({command:'record',id:uid(),transaction:{kind:'expense',amount:'1',occurred_at:'2026-12-06T07:00:00Z',note:'',reason:'',funding:'payer',payer_id:accountKey('listen','alice'),merchant:'測試',method:'other'}}),event=eventRow(db,'listen')!,preview=previewFinance(db,event,user,operation,moment),input={revision:event.revision,operation,preview_token:preview.preview_token},result=db.transaction(()=>executeFinance(db,event,user,input,moment,bot,()=>{})).immediate(),key=randomUUID(),raw=JSON.stringify(result);
 db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,'finance:listen:'+hash(JSON.stringify(input)),raw,200,moment.toISOString());const unknown=randomUUID();db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,unknown,'finance:listen:'+'f'.repeat(64),JSON.stringify({...result,revision:result.revision+1}),200,moment.toISOString());
 migrateGroupIsolation(db,{sourceId:'receipt',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);expect(readGroupFinanceResult(db,requireGroupMember(db,groupA,'alice'),key)).toEqual(result);expect((db.prepare('SELECT response_json FROM group_request_results WHERE group_id=? AND request_key=?').get(groupA,key) as {response_json:string}).response_json).toBe(raw);expect(db.prepare('SELECT 1 FROM group_finance_operations WHERE request_key=?').get(unknown)).toBeUndefined();
});


it('retains own withdrawal, rejection, readonly origins and explicit public visibility without leaking private reports',async()=>{
 const s=await setup(),read=(kind:string,id:string,actor='alice')=>s.app.inject({method:'POST',url:s.base()+'/finance/origin',headers:s.writeHeaders(s.groupB,s.id,actor),payload:{kind,id}});
 expect((await read('record',uid())).json()).toEqual({state:'missing'});
 for(const action of ['withdraw','reject']){
  const operation={command:'report',id:uid(),transaction:s.tx('expense',{payer_id:accountKey(s.id,'bob'),note:'PRIVATE_REPORT'})};expect((await s.write(operation,'bob')).statusCode).toBe(200);
  expect((await read('report',operation.id,'bob')).json()).toEqual({state:'existing',id:operation.id,kind:'report',status:'pending'});
  expect((await s.preview({command:'withdraw',report_id:operation.id,reason:''})).statusCode).toBe(403);
  const result=await s.write({command:action,report_id:operation.id,reason:'核對'},action==='withdraw'?'bob':'alice');expect(result.statusCode,result.body).toBe(200);
  const before=s.db.serialize();expect((await read('report',operation.id,'bob')).json()).toEqual({state:'existing',id:operation.id,kind:'report',status:action==='withdraw'?'withdrawn':'rejected'});expect(s.db.serialize()).toEqual(before);
 }
 const row=s.db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(s.groupB) as {policy_json:string};s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify({...JSON.parse(row.policy_json),publicActivities:true}),s.groupB);
 const publicRead=await s.app.inject({url:s.base()+'/finance'});expect(publicRead.statusCode,publicRead.body).toBe(200);expect(publicRead.body).not.toMatch(/PRIVATE_REPORT|reporter_id|actor_id/);expect(publicRead.json().reports).toEqual([]);
});

it('keeps room-specific refunds and ordered reversals with no cross-room netting',async()=>{
 const s=await setup(),before=capture(s.db,groupA);bill(s,true);const one='1111111111111111',two='2222222222222222';
 expect((await s.preview({command:'record',id:uid(),transaction:s.tx('expense')})).statusCode).toBe(400);
 const deposit=await s.record('deposit',{amount:'5',room_id:one});expect((await s.preview({command:'record',id:uid(),transaction:s.tx('deposit_return',{reference_id:deposit,amount:'2',room_id:two})})).statusCode).toBe(400);
 const apply=await s.record('deposit_apply',{reference_id:deposit,amount:'5',room_id:one});expect((await s.preview({command:'reverse',entry_id:deposit,reason:'更正'})).statusCode).toBe(409);
 await s.record('expense',{amount:'5',room_id:two});expect((await s.preview({command:'close'})).statusCode).toBe(409);
 expect((await s.write({command:'reverse',entry_id:apply,reason:'核對更正'})).statusCode).toBe(200);expect((await s.write({command:'reverse',entry_id:deposit,reason:'核對更正'})).statusCode).toBe(200);
 expect((await s.view()).summary).toMatchObject({cost_cents:500,deposit_cents:0});expect(capture(s.db,groupA)).toEqual(before);
});
