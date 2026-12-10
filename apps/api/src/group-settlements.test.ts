import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {ActivityArrangementInput,SettlementInput,SettlementView} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityGrantGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {testPNG} from '../testsupport/payment-fixture';
import {createSecurity,hash,accountScope} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupBusiness} from './group-business';
import {registerGroupActivityDrafts} from './group-activity-drafts';
import {registerGroupSettlements} from './group-settlements';
import {registerGroupPaymentAssets} from './group-payment-assets-routes';
import {createGroupActivity} from './group-activity-commands';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {calculateGroupSettlement} from './group-settlement-calculation';
import {groupSettlementDetail} from './group-settlement-context';
import {calculateSettlement,settlementToken,storedSettlement} from './settlement-calculation';
import {publishSettlement} from './settlement-command';
import {createActivityBot} from './activity-bot';
import {eventRow} from './activity-arrangements';
import {accountKey} from './finance-context';
import {createPaymentCode,preparePaymentCode} from './payment-codes';
import {resolveGroupSettlementReceipt,resolveGroupPaymentCodes,groupExistingPaymentCodes,groupSettlementReceipt,groupPaymentCodeDescriptors} from './group-payment-assets';
import {readGroupSettlementResult} from './group-settlement-results';
const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://settlement.invalid',item='1111111111111111';
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(groupId)]);
function seed(db:DB){fixture(db);db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('dave',hash('fixture-dave'),'管理員',moment.toISOString());db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-dave'),'dave',moment.toISOString());
 db.exec("UPDATE events SET lifecycle='ended' WHERE id='listen'; INSERT INTO event_roles VALUES('helper','listen','bob','[\"settlement\"]','before'); INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,confirmation_state,accepted_conditions_version,created_at,updated_at) VALUES('aaaaaaaaaaaaaaaa','listen','alice','alice','','self','confirmed','accepted',1,'before','before'),('bbbbbbbbbbbbbbbb','listen','bob','bob','','self','confirmed','accepted',1,'before','before'),('cccccccccccccccc','listen','alice',NULL,'同行','self','confirmed','accepted',1,'before','before')");
}
async function setup(){
 const root=mkdtempSync(join(tmpdir(),'qgroup-group-settlement-')),db=openDatabase(join(root,'state.sqlite3')),source=openDatabase(':memory:');seed(db);seed(source);
 migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice','dave']},'offline:unit',moment);
 const activity=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'结算测试',category:'其他',location:'B',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:5}),publish:true,confirm:true,acceptConditions:true},moment);
 db.prepare("UPDATE events SET lifecycle='ended',bot_enabled=1 WHERE group_id=? AND id=?").run(groupB,activity.id);
 db.prepare("INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,'resource-bob',?,'bob','[\"settlement\"]',?)").run(groupB,activity.id,moment.toISOString());
 db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(groupB,activity.id,moment.toISOString());
 db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,name,payer_kind,status,confirmation_state,accepted_conditions_version,created_at,updated_at) VALUES(?,'eeeeeeeeeeeeeeee',?,'bob','bob','保存姓名','self','confirmed','accepted',1,?,?),(?,'dddddddddddddddd',?,'alice',NULL,'同行','self','confirmed','accepted',1,?,?)").run(groupB,activity.id,moment.toISOString(),moment.toISOString(),groupB,activity.id,moment.toISOString(),moment.toISOString());
 db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','synthetic-app','synthetic-group',NULL,'active',1,?)").run(groupB,moment.toISOString());db.prepare("INSERT INTO group_bot_binding_history VALUES(?,'qq',1,'offline:unit',NULL,?,?)").run(groupB,JSON.stringify({appId:'synthetic-app',platformGroupId:'synthetic-group',status:'active',revision:1}),moment.toISOString());db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({enabled:true,groups:[{id:'synthetic-group',name:'測試',replies:true,broadcast:true}]}),groupB);
 const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:error instanceof Error?error.message:'unknown'});});
 registerGroupBusiness(app,db,security,()=>moment);registerGroupActivityDrafts(app,db,security,()=>moment);registerGroupSettlements(app,db,security,()=>moment,{enabled:true,baseURL:origin,keyboard:true,personalQueue:true});registerGroupPaymentAssets(app,db,security);await app.ready();cleanup.push(async()=>{await app.close();db.close();source.close();rmSync(root,{recursive:true,force:true});});
 const headers=(actor='alice')=>({cookie:'kanban_session=fixture-'+actor,'x-account-scope':accountScope(actor)});
 const context=(actor='alice',groupId=groupB,id=activity.id)=>{try{return requireGroupMember(db,groupId,actor);}catch{return requireActivityGrantGroup(db,groupId,id,actor);}};
 const writeHeaders=(actor='alice',groupId=groupB,id=activity.id)=>{const ctx=context(actor,groupId,id),user={kind:'member' as const,id:actor,nickname:actor,tokenHash:hash('fixture-'+actor),scope:accountScope(actor)};return {...headers(actor),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,ctx),'idempotency-key':randomUUID()};};
 const base=(groupId=groupB,id=activity.id)=>'/api/v2/groups/'+groupId+'/activities/'+id;
 const input=(patch:object={},groupId=groupB,id=activity.id)=>SettlementInput.parse({revision:(db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,id) as {revision:number}).revision,base_version:(db.prepare('SELECT COALESCE(MAX(version),0) AS n FROM settlement_history WHERE group_id=? AND event_id=?').get(groupId,id) as {n:number}).n,reviewed_roster:true,people:(db.prepare("SELECT id FROM attendees WHERE group_id=? AND event_id=? AND status='confirmed' ORDER BY seq").all(groupId,id) as {id:string}[]).map(p=>({id:p.id})),items:[{id:item,name:'消費',amount:'10.00'}],...patch});
 const preview=(data=input(),actor='alice',groupId=groupB,id=activity.id)=>app.inject({method:'POST',url:base(groupId,id)+'/settlement/preview',headers:writeHeaders(actor,groupId,id),payload:data});
 const prepared=async(data=input(),actor='alice',groupId=groupB,id=activity.id)=>{const p=await preview(data,actor,groupId,id);expect(p.statusCode,p.body).toBe(200);return {method:'POST' as const,url:base(groupId,id)+'/settlement',headers:writeHeaders(actor,groupId,id),payload:{...data,preview_token:p.json().preview_token,confirm:true}};};
 const save=async(data=input(),actor='alice',groupId=groupB,id=activity.id)=>{const r=await app.inject(await prepared(data,actor,groupId,id));expect(r.statusCode,r.body).toBe(200);return r;};
 const view=async(actor='alice',groupId=groupB,id=activity.id)=>{const r=await app.inject({url:base(groupId,id)+'/settlement',headers:headers(actor)});expect(r.statusCode,r.body).toBe(200);return SettlementView.parse(r.json());};
 return {db,source,root,app,groupB,id:activity.id,base,headers,context,writeHeaders,input,preview,prepared,save,view};
}
it('uses the source allocation rules for shares, weights, fixed, duration, refunds and payment identities',async()=>{
 const s=await setup(),base=s.input({},groupA,'listen'),p=base.people;
 const examples=[{}, {people:p.map((v,i)=>({...v,share:String(i+1),reason:'核對'}))},
 {items:[{id:item,name:'比例',amount:'10',mode:'weights',allocations:p.map((v,i)=>({person_id:v.id,weight:String(i+1)})),reason:'核對'}]},
 {items:[{id:item,name:'固定',amount:'10',mode:'fixed',allocations:p.map((v,i)=>({person_id:v.id,amount:i?'3':'4'})),reason:'核對'}]},
 {items:[{id:item,name:'時長',amount:'10',mode:'duration',allocations:p.map((v,i)=>({person_id:v.id,minutes:i+1})),reason:'核對'}]},
 {items:[{id:item,name:'消費',amount:'12'},{id:'2222222222222222',name:'折扣',amount:'2',kind:'discount',reason:'核對'}]},
 ];
 for(const patch of examples){const data=SettlementInput.parse({...base,...patch}),expected=calculateSettlement(s.source,eventRow(s.source,'listen')!,{id:'alice',nickname:'小青'},data,moment).snapshot,actual=calculateGroupSettlement(s.db,requireGroupMember(s.db,groupA,'alice'),'listen',data,moment).snapshot;expect(actual).toEqual(expected);const preview=await s.preview(data,'alice',groupA,'listen');expect(preview.statusCode,preview.body).toBe(200);expect(preview.json()).toEqual({snapshot:expected,group_preview:'',preview_token:settlementToken(eventRow(s.source,'listen')!,expected,data.base_version),base_revision:data.revision,base_version:data.base_version});}
});

it('publishes the original unsubmitted settlement and preserves its receipt, replay and conflict protocol',async()=>{
 const s=await setup(),data=s.input({},groupA,'listen'),event=eventRow(s.source,'listen')!,user={id:'alice',nickname:'小青'},prepared=calculateSettlement(s.source,event,user,data,moment),payload={...data,preview_token:settlementToken(event,prepared.snapshot,data.base_version),confirm:true},headers=s.writeHeaders('alice',groupA,'listen');
 const expected=publishSettlement(s.source,event,user,data.base_version,prepared,()=>moment,createActivityBot(s.source,()=>moment,{enabled:false}),()=>{});
 const request={method:'POST' as const,url:s.base(groupA,'listen')+'/settlement',headers,payload},saved=await s.app.inject(request);expect(saved.statusCode,saved.body).toBe(200);expect(saved.json()).toEqual(expected);
 expect((await s.app.inject(request)).json()).toEqual(expected);
 const receipt=s.db.prepare('SELECT signature,created_at,response_json FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupA,'alice',headers['idempotency-key']) as {signature:string;created_at:string;response_json:string};
 expect(receipt).toEqual({signature:'settlement:listen:'+hash(JSON.stringify(payload)),created_at:'2026-12-06T08:00:00+00:00',response_json:JSON.stringify(expected)});
 const conflict=await s.app.inject({...request,payload:{...payload,note:'changed'}});expect(conflict.statusCode).toBe(409);expect(conflict.json().code).toBe('SETTLEMENT');expect(conflict.json().message).toBe('這個操作編號已用於另一份內容');
});

it('rejects an unscoped settlement token for a new group without publishing or creating a receipt',async()=>{
 const s=await setup(),data=s.input(),request=await s.prepared(data),snapshot=calculateGroupSettlement(s.db,s.context(),s.id,data,moment).snapshot;
 const oldToken=settlementToken(s.db.prepare('SELECT * FROM events WHERE group_id=? AND id=?').get(s.groupB,s.id) as ReturnType<typeof eventRow> & {},snapshot,data.base_version);expect(request.payload.preview_token).not.toBe(oldToken);
 const before=capture(s.db,s.groupB),denied=await s.app.inject({...request,payload:{...request.payload,preview_token:oldToken}});expect(denied.statusCode,denied.body).toBe(409);expect(denied.json().code).toBe('SETTLEMENT');expect(capture(s.db,s.groupB)).toEqual(before);
 expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND request_key=?').get(s.groupB,request.headers['idempotency-key'])).toBeUndefined();
});
it('publishes immutable B invoices, merchant journal and canonical notices while A remains unchanged',async()=>{
 const s=await setup(),before=capture(s.db,groupA),data=s.input({merchant_payment:{mode:'paid',amount:'10',payer_id:accountKey(s.id,'alice'),occurred_at:'2026-12-06T07:00:00Z',merchant:'店家'},group_notice:true}),request=await s.prepared(data),saved=await s.app.inject(request);expect(saved.statusCode,saved.body).toBe(200);expect(saved.json()).toMatchObject({version:1,changed:true});
 expect((await s.app.inject(request)).json()).toEqual(saved.json());expect((await s.view()).bill?.detail?.total_cents).toBe(1000);
 const resultURL='/api/v2/groups/'+s.groupB+'/activities/settlement-results/'+request.headers['idempotency-key'];expect((await s.app.inject({url:resultURL,headers:s.headers()})).json()).toEqual({state:'completed',result:saved.json()});expect((await s.app.inject({url:resultURL.replace(s.groupB,groupA),headers:s.headers()})).json()).toEqual({state:'not_found'});
 expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/activities/operation-results/'+request.headers['idempotency-key'],headers:s.headers()})).json()).toEqual({state:'completed',result:{id:s.id,revision:saved.json().revision,removed:false}});
 expect(s.db.prepare('SELECT id FROM finance_entries WHERE group_id=?').all(s.groupB)).toHaveLength(1);const notices=s.db.prepare("SELECT payload_json FROM bot_outbox WHERE group_id=? AND kind='settlement_updated'").all(s.groupB) as {payload_json:string}[];expect(notices).toHaveLength(1);expect(notices[0]!.payload_json).toContain('/g/'+s.groupB+'/activities/'+s.id);expect(capture(s.db,groupA)).toEqual(before);
 expect(()=>s.db.prepare('UPDATE settlement_details SET snapshot_json=? WHERE group_id=?').run('{}',s.groupB)).toThrow();
});
it('rejects foreign roster/payers/rooms and platform administrators without a group role, and rechecks replay authority',async()=>{
 const s=await setup();s.db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='dave'").run(s.groupB);expect((await s.preview(s.input(),'dave')).statusCode).toBe(403);
 expect((await s.preview(s.input({people:[{id:'aaaaaaaaaaaaaaaa'}]}))).statusCode).toBe(400);
 const people=s.input().people;expect((await s.preview(s.input({people:people.map(p=>({...p,payments:[{payer_id:accountKey('listen','alice'),share:'1'}],reason:'核對'}))}))).statusCode).toBe(400);
 const foreign=s.writeHeaders('alice',groupA,'listen');const request=await s.prepared();expect((await s.app.inject({...request,headers:{...request.headers,'x-group-scope':foreign['x-group-scope']}})).statusCode).toBe(409);expect((await s.app.inject(request)).statusCode).toBe(200);
 s.db.prepare("UPDATE events SET owner_id='bob' WHERE group_id=? AND id=?").run(s.groupB,s.id);expect((await s.app.inject(request)).statusCode).toBe(200);
 s.db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);
 expect((await s.app.inject(request)).statusCode).toBe(409);
 expect((await s.app.inject({...request,headers:{...request.headers,...s.writeHeaders()}})).statusCode).toBe(403);
 const r=await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/activities/settlement-results/'+request.headers['idempotency-key'],headers:s.headers()});expect(r.statusCode).toBe(403);
 expect((await s.app.inject({url:s.base()+'/settlement/context',headers:s.headers('bob')})).statusCode).toBe(200);expect(s.db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(s.groupB,'bob')).toBeUndefined();
});
it('authorizes frozen images by group/activity/version before reading shared bytes and preserves historical assets',async()=>{
 const s=await setup(),png=testPNG([10,20,30]),before=capture(s.db,groupA),saved=await s.save(s.input({payment_codes:[{kind:'wechat',image:png.toString('base64'),name:'本版'}],items:[{id:item,name:'消費',amount:'10',receipt:png.toString('base64')}]}));expect(saved.json().version).toBe(1);
 const assetURL=s.base()+'/settlement/history/1/assets',assets=await s.app.inject({url:assetURL,headers:s.headers()});expect(assets.statusCode,assets.body).toBe(200);expect(assets.json().can_save).toBe(true);for(const descriptor of [...assets.json().codes,...assets.json().receipts]){const r=await s.app.inject({url:descriptor.url,headers:s.headers('bob')});expect(r.statusCode,r.body).toBe(200);expect(r.rawPayload).toEqual(png);expect(r.headers['cache-control']).toBe('private, no-store');}
 for(const url of [s.base(groupA,'listen')+'/settlement/history/1/payment-codes/wechat',s.base(s.groupB,'listen')+'/settlement/history/1/receipts/'+item])expect((await s.app.inject({url,headers:s.headers()})).statusCode).toBe(404);
 expect((await s.app.inject({url:assets.json().codes[0].url,headers:s.headers('dave')})).statusCode).toBe(200);
 const historical=s.input({reason:'第二版',payment_codes:[{kind:'wechat',version:1}],items:[{id:item,name:'消費',amount:'10',receipt:{version:1,item_id:item}}]});expect((await s.preview(historical,'bob')).statusCode).toBe(403);expect((await s.save(historical)).json().version).toBe(1);
 expect(()=>resolveGroupSettlementReceipt(s.db,s.context(),s.id,1,{version:1,item_id:'2222222222222222'})).toThrow();expect(capture(s.db,groupA)).toEqual(before);
});
it('permits only actor-owned private payment library codes and rolls back required publication writes',async()=>{
 const s=await setup(),png=testPNG(),code=s.db.transaction(()=>createPaymentCode(s.db,{id:'bob'},preparePaymentCode(s.db,'bob',{kind:'wechat',name:'私人',image:png.toString('base64')}),()=>moment)).immediate();
 expect(()=>resolveGroupPaymentCodes(s.db,s.context(),s.id,0,[{kind:'wechat',code_id:code.id}])).toThrow();expect(resolveGroupPaymentCodes(s.db,s.context('bob'),s.id,0,[{kind:'wechat',code_id:code.id}])[0]?.raw).toEqual(png);
 for(const table of ['settlement_details','event_audit','notifications','group_request_results','group_settlement_operations']){s.db.exec('CREATE TRIGGER synthetic_fail BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'synthetic'); END");const request=await s.prepared(),r=await s.app.inject(request);expect(r.statusCode,table+': '+r.body).toBe(500);expect(s.db.prepare('SELECT 1 FROM settlements WHERE group_id=?').get(s.groupB)).toBeUndefined();s.db.exec('DROP TRIGGER synthetic_fail');}
 s.db.exec("CREATE TRIGGER synthetic_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'synthetic'); END");expect((await s.save()).statusCode).toBe(200);
});
it('keeps per-room merchant payments and exact large journal checkpoints',async()=>{
 const s=await setup(),people=s.input().people,a=accountKey(s.id,'alice'),rooms=[{id:item,name:'一房',payer_id:a,person_ids:people.slice(0,2).map(p=>p.id),amount:'6',merchant_mode:'paid'},{id:'2222222222222222',name:'二房',payer_id:a,person_ids:people.slice(2).map(p=>p.id),amount:'4',merchant_mode:'paid'}];
 s.db.prepare("INSERT INTO finance_entries(group_id,seq,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES(?,9007199254740993,'ffffffffffffffff',?,'expense',?,'before','alice','小青','before')").run(s.groupB,s.id,JSON.stringify({kind:'expense',amount_cents:0,payer_id:a,funding:'payer',room_id:item}));
 // Existing merchant evidence must be acknowledged for the first room.
 rooms[0]!.merchant_mode='recorded';const data=s.input({rooms});const saved=await s.save(data);expect(saved.json().version).toBe(1);const detail=groupSettlementDetail(s.db,s.context(),s.id)!;expect(detail.journal_seq).toBe('9007199254740993');const row=s.db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=?').get(s.groupB) as {snapshot_json:string};expect(row.snapshot_json).toContain('"journal_seq":9007199254740993');expect(detail.rooms).toHaveLength(2);expect(detail.merchant_payments).toHaveLength(1);
});
it('recovers proven original settlement receipts without rewriting their bytes',async()=>{
 const db=openDatabase(':memory:');seed(db);cleanup.push(async()=>{db.close();});const user={id:'alice',nickname:'小青'},data=SettlementInput.parse({revision:eventRow(db,'listen')!.revision,base_version:0,reviewed_roster:true,people:[{id:'aaaaaaaaaaaaaaaa'},{id:'bbbbbbbbbbbbbbbb'},{id:'cccccccccccccccc'}],items:[{id:item,name:'消費',amount:'10'}]}),prepared=calculateSettlement(db,eventRow(db,'listen')!,user,data,moment),result=db.transaction(()=>publishSettlement(db,eventRow(db,'listen')!,user,0,prepared,()=>moment,createActivityBot(db,()=>moment,{enabled:false}),()=>{})).immediate(),key=randomUUID(),raw=JSON.stringify(result);
 db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,'settlement:listen:'+hash(JSON.stringify(data)),raw,200,moment.toISOString());migrateGroupIsolation(db,{sourceId:'receipt',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);expect(readGroupSettlementResult(db,requireGroupMember(db,groupA,'alice'),key)).toEqual(result);expect((db.prepare('SELECT response_json FROM group_request_results WHERE request_key=?').get(key) as {response_json:string}).response_json).toBe(raw);
});

it('retains original inline QR and receipt blobs through migration without a fallback to another group',async()=>{
 const db=openDatabase(':memory:');seed(db);cleanup.push(async()=>{db.close();});const png=testPNG([30,20,10]);
 const snapshot=calculateSettlement(db,eventRow(db,'listen')!,{id:'alice',nickname:'小青'},SettlementInput.parse({revision:eventRow(db,'listen')!.revision,base_version:0,reviewed_roster:true,people:[{id:'aaaaaaaaaaaaaaaa'},{id:'bbbbbbbbbbbbbbbb'},{id:'cccccccccccccccc'}],items:[{id:item,name:'消費',amount:'10',receipt:png.toString('base64')}],payment_codes:[{kind:'other',name:'',image:png.toString('base64')}]}),moment).snapshot;
 db.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES('listen',1,1000,3,'原帳單',?,'before','alice','小青','published','[]')").run(png);
 db.prepare("INSERT INTO settlement_details(event_id,version,snapshot_json) VALUES('listen',1,?)").run(storedSettlement(snapshot));
 db.prepare("INSERT INTO settlement_receipts(event_id,version,item_id,image) VALUES('listen',1,?,?)").run(item,png);
 migrateGroupIsolation(db,{sourceId:'legacy-assets',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);const context=requireGroupMember(db,groupA,'alice');
 expect(groupExistingPaymentCodes(db,context,'listen',1)[0]?.raw).toEqual(png);expect(groupSettlementReceipt(db,context,'listen',1,item)).toEqual(png);expect(groupPaymentCodeDescriptors(db,context,'listen',1)).toEqual([{kind:'other',name:'',url:'/api/v2/groups/'+groupA+'/activities/listen/settlement/history/1/payment-code'}]);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment);expect(()=>groupExistingPaymentCodes(db,requireGroupMember(db,b.id,'alice'),'listen',1)).toThrow();
});
