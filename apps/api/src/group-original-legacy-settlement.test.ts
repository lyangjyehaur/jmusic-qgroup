import crypto,{createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import SQLite from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {decodeLegacyDetailedSettlement,SettlementInput} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {testPNG} from '../testsupport/payment-fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {accountKey} from './finance-context';
import {eventRow,arrangementSnapshot} from './activity-arrangements';
import {calculateSettlement} from './settlement-calculation';
import {originalSettlementToken} from './legacy-settlement-token';
import {existingPaymentCodes,settlementPublishedBy} from './payment-codes';
import {originalRequestSignature} from './legacy-local';

const origin='https://original-settlement.invalid',stamp='2026-11-17T08:00:00.000Z',groupId='g_'+'a'.repeat(32);
const p1='a'.repeat(16),p2='b'.repeat(16),p3='c'.repeat(16),item='1'.repeat(16),payer=accountKey('listen','alice');
type DB=ReturnType<typeof openDatabase>;
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
let clock=Date.parse(stamp);
async function entropy<T>(label:string,work:()=>Promise<T>){
 const bytes=crypto.randomBytes,uuid=crypto.randomUUID,dateNow=Date.now;let n=0;Date.now=()=>clock;
 crypto.randomBytes=((size:number)=>{const chunks:Buffer[]=[];for(let left=size;left>0;){const block=createHash('sha256').update(label+':'+n++).digest();chunks.push(block.subarray(0,left));left-=Math.min(left,block.length);}return Buffer.concat(chunks);}) as typeof crypto.randomBytes;
 crypto.randomUUID=()=>{const h=hash(label+':'+n++);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=bytes;crypto.randomUUID=uuid;Date.now=dateNow;syncBuiltinESMExports();}
}
async function setup(before?:(db:DB)=>void){
 const root=mkdtempSync(join(tmpdir(),'qgroup-original-settlement-'));mkdirSync(join(root,'old'));mkdirSync(join(root,'new'));
 const old=openDatabase(join(root,'old','state.sqlite'));fixture(old);
 old.exec(`UPDATE events SET lifecycle='ended',bot_enabled=1 WHERE id='listen'; INSERT INTO event_roles VALUES('settlement-unit-bob','listen','bob','["settlement"]','before');
  INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,confirmation_state,accepted_conditions_version,created_at,updated_at)
  VALUES('${p1}','listen','alice','alice','','self','confirmed','accepted',1,'before','before'),('${p2}','listen','bob','bob','','self','confirmed','accepted',1,'before','before'),('${p3}','listen','alice',NULL,'同行','self','confirmed','accepted',1,'before','before');`);
 old.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'unit-original',name:'測試',replies:true,broadcast:true}]}));
 before?.(old);closes.push(async()=>{old.close();rmSync(root,{recursive:true,force:true});});
 writeFileSync(join(root,'new','state.sqlite'),old.serialize(),{mode:0o600});const db=new SQLite(join(root,'new','state.sqlite'));db.pragma('foreign_keys=ON');closes.push(async()=>{db.close();});
 migrateGroupIsolation(db,{sourceId:'original-settlement-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 let time=Date.parse(stamp),n=0;
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(time),csrfSecret:'original-settlement-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:true,activityBot:{baseURL:origin,keyboard:true,personalQueue:true}});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;
 const httpClock=()=>{for(const a of [reference,app])a.addHook('onRequest',async(_request,reply)=>{reply.raw.setHeader('Date',new Date(time).toUTCString());});};
 httpClock();await reference.ready();await app.ready();closes.push(async()=>{await app.close();await reference.close();});
 const browser=(actor='alice')=>{const credential='fixture-'+actor,tokenHash=hash(credential),scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(time),'original-settlement-unit');return {cookie:'kanban_session='+credential,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:'',tokenHash,scope})};};
 const compare=async(body:unknown,mode='inspect',actor='alice',headers:Record<string,string>={})=>{time+=61000;clock=time;const opts={method:'POST' as const,url:'/api/v2/me/legacy-requests/settlement/'+mode,headers:{...browser(actor),...headers},payload:body as Record<string,unknown>},label=JSON.stringify(body);
  const a=await entropy(label,()=>reference.inject(opts)),b=await entropy(label,()=>app.inject(opts));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 const request=(body:unknown,mode='inspect',actor='alice')=>{time+=61000;clock=time;return app.inject({method:'POST',url:'/api/v2/me/legacy-requests/settlement/'+mode,headers:browser(actor),payload:body as Record<string,unknown>});};
 const input=(patch:Record<string,unknown>={},actor='alice')=>{
  const event=eventRow(old,'listen')!,base_version=(old.prepare("SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE event_id='listen'").get() as {version:number}).version;
  const data={base_revision:event.revision,base_version,reviewed_roster:true,people:[{id:p1},{id:p2},{id:p3}],items:[{id:item,name:'原費用',amount:'10.00'}],preview_token:'0'.repeat(64),...patch};
  const value={requestKey:hash('settlement-unit:'+n++).slice(0,32),method:'PUT' as const,path:'/api/events/listen/settlement/detailed',data},decoded=decodeLegacyDetailedSettlement(value);
  let calculation=decoded.input;
  if(decoded.paymentChoice==='inherit')calculation={...calculation,payment_codes:settlementPublishedBy(old,event.id,base_version,actor)?existingPaymentCodes(old,event.id,base_version).map(c=>({kind:c.meta.kind,version:base_version})):[]};
  if(decoded.paymentChoice==='qr')calculation={...calculation,payment_codes:decoded.qrImage===null?[]:[{kind:'other',name:'',image:decoded.qrImage!}]};
  if(decoded.paymentChoice==='rooms')calculation={...calculation,payment_codes:[]};
  const user=old.prepare('SELECT id,nickname FROM users WHERE id=?').get(actor) as {id:string;nickname:string},calculated=calculateSettlement(old,event,user,SettlementInput.parse(calculation),new Date(time));
  return {...value,data:{...data,preview_token:originalSettlementToken(old,event,calculated.snapshot,base_version)}};
 };
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT rowid AS __original_rowid,'+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as never);
  expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;httpClock();await reference.ready();await app.ready();};
 return {old,db,input,browser,compare,request,tables,restart};
}
type Setup=Awaited<ReturnType<typeof setup>>;
async function prepare(s:Setup,value:ReturnType<Setup['input']>,actor='alice'){
 const before=s.db.serialize(),old=s.old.serialize(),inspection=await s.compare(value,'inspect',actor);expect(inspection.statusCode,inspection.body).toBe(200);expect(inspection.json().state).toBe('retryable');expect(s.db.serialize()).toEqual(before);expect(s.old.serialize()).toEqual(old);
 return {...value,confirm:true,recovery_token:inspection.json().recovery_token as string};
}
async function complete(s:Setup,patch:Record<string,unknown>={},actor='alice'){
 const value=s.input(patch,actor),retry=await prepare(s,value,actor);expect((await s.compare(retry,'retry',actor)).statusCode).toBe(200);s.tables();
 const before=s.db.serialize();for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?retry:value,mode,actor)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);
 const original=s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(actor,value.requestKey);
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,actor,value.requestKey)).toEqual(original);
 expect(s.db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(actor,value.requestKey)).toEqual({scope_kind:'group',group_id:groupId});
 return {value,retry};
}
it('preserves full invoice, receipts, group notice and payment image jobs through restart',async()=>{
 const s=await setup(),png=testPNG().toString('base64'),saved=await complete(s,{group_notice:true,items:[{id:item,name:'原憑證',amount:'10',receipt:png}],payment_codes:[{kind:'other',name:'原收款',image:png}]});
 const jobs=s.db.prepare('SELECT payload_json FROM bot_outbox WHERE group_id=? ORDER BY id').all(groupId) as {payload_json:string}[];expect(jobs).toHaveLength(2);expect(jobs.map(j=>JSON.parse(j.payload_json)._settlement_version)).toEqual([1,1]);expect(JSON.parse(jobs[1]!.payload_json)._settlement_image.kind).toBe('other');
 await s.restart();const before=s.db.serialize();expect((await s.compare(saved.retry,'retry')).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['suspended','left'] as const)('retains original settlement authority and account names for %s memberships',async status=>{
 const s=await setup();s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);s.db.prepare("UPDATE group_member_profiles SET nickname='不同群稱呼',revision=revision+1 WHERE group_id=?").run(groupId);await complete(s,{},'bob');
 expect(s.db.prepare('SELECT actor_name FROM settlement_history WHERE group_id=?').get(groupId)).toEqual({actor_name:'小白'});
});
it.each(['merchant','rooms'] as const)('preserves original deterministic %s finance IDs and audit rowids',async kind=>{
 const s=await setup();await complete(s,kind==='merchant'?{merchant_payment:{mode:'paid',amount:'8',payer_id:payer,occurred_at:'2026-11-17T00:00:00Z',method:'cash',merchant:'原店家'}}:{rooms:[{id:item,name:'原包間',payer_id:payer,person_ids:[p1,p2,p3],amount:'10',merchant_mode:'paid',paid_amount:'8'}],room_payment_details:{occurred_at:'2026-11-17T00:00:00Z',method:'cash'}});
 expect(s.db.prepare('SELECT id FROM finance_entries WHERE group_id=?').all(groupId)).toHaveLength(1);
});
it('retains omitted-code inheritance, another publisher clearing codes, and explicit QR choice',async()=>{
 const s=await setup(),png=testPNG().toString('base64');await complete(s,{payment_codes:[{kind:'other',name:'原碼',image:png}]});await complete(s,{reason:'原修改'});await complete(s,{reason:'原交接'},'bob');await complete(s,{reason:'原重新選碼',qr_image:png});
},20_000);
it('preserves unchanged publication version and fresh command receipts without repeated notifications',async()=>{
 const s=await setup();await complete(s);const before=s.db.prepare('SELECT * FROM notifications ORDER BY id').all();await complete(s,{reason:'原核對'});expect(s.db.prepare('SELECT version FROM settlement_history WHERE group_id=?').all(groupId)).toEqual([{version:1}]);expect(s.db.prepare('SELECT * FROM notifications ORDER BY id').all()).toEqual(before);
});
it.each(['group_request_results','group_request_result_scopes','group_settlement_operations'])('rolls back publication and money when %s insertion is ignored',async table=>{
 const s=await setup(),value=s.input({merchant_payment:{mode:'paid',amount:'8',payer_id:payer,occurred_at:'2026-11-17T00:00:00Z',method:'cash',merchant:'原店家'}}),retry=await prepare(s,value);
 s.db.exec(`CREATE TRIGGER unit_settlement_receipt BEFORE INSERT ON ${table} BEGIN SELECT RAISE(IGNORE); END`);const before=s.db.serialize();const r=await s.request(retry,'retry');expect(r.statusCode,r.body).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('retains optional bot failure savepoint while committing the original invoice and receipt',async()=>{
 const s=await setup();for(const db of [s.old,s.db])db.exec("CREATE TRIGGER unit_optional_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'unit optional bot'); END");await complete(s,{group_notice:true});expect(s.db.prepare('SELECT 1 FROM settlement_history WHERE group_id=?').get(groupId)).toBeTruthy();
});
it.each(['scope','operation','version'] as const)('blocks %s corruption without any new publication',async kind=>{
 const s=await setup(),saved=await complete(s);
 if(kind==='scope')s.db.prepare('DELETE FROM group_request_result_scopes WHERE request_key=?').run(saved.value.requestKey);
 else if(kind==='operation')s.db.prepare('DELETE FROM group_settlement_operations WHERE request_key=?').run(saved.value.requestKey);
 else {
  expect(()=>s.db.prepare('UPDATE group_settlement_operations SET version=999 WHERE request_key=?').run(saved.value.requestKey)).toThrow('immutable');
  s.db.exec('DROP TRIGGER group_settlement_operation_no_update');
  s.db.prepare('INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) SELECT group_id,event_id,3,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields FROM settlement_history WHERE group_id=? AND event_id=? AND version=1').run(groupId,'listen');
  s.db.prepare('UPDATE group_settlement_operations SET version=3 WHERE request_key=?').run(saved.value.requestKey);
 }
 const before=s.db.serialize();expect((await s.request(saved.retry,'retry')).statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
it('acknowledges frozen original receipts read-only even after leaving, without replaying publication',async()=>{
 const value={requestKey:hash('frozen-settlement').slice(0,32),method:'PUT' as const,path:'/api/events/listen/settlement/detailed',data:{base_revision:0,base_version:0,preview_token:'0'.repeat(64),reviewed_roster:true,people:[{id:p1},{id:p2},{id:p3}],items:[{id:item,name:'原費用',amount:'10'}]}};
 const s=await setup(old=>old.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',value.requestKey,originalRequestSignature(value.method,value.path,value.data),JSON.stringify({id:'listen',starts_at:'before'}),200,stamp));s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=?").run(groupId);
 const before=s.db.serialize();for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?{...value,confirm:true,recovery_token:'0'.repeat(64)}:value,mode)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('preserves Python integer/float source proofs and unsafe journal sequence bytes',async()=>{
 const s=await setup(old=>{const snapshot=JSON.stringify({...arrangementSnapshot(eventRow(old,'listen')!),duration_hours:2}).replace('"duration_hours":2','"duration_hours":2.0');old.prepare('INSERT INTO event_conditions(event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,1,?,?,?,?)').run('listen',snapshot,'原約定','小青','before');old.prepare("INSERT INTO finance_entries(seq,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES(9007199254740993,'ffffffffffffffff','listen','reopen','{}','before','alice','小青','before')").run();});await complete(s);
 expect(s.db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=?').get(groupId)).toEqual(s.old.prepare('SELECT snapshot_json FROM settlement_details').get());
});
it('rejects foreign-only activity despite supplied group selectors and keeps all business unchanged',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'別群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id,row={...s.db.prepare("SELECT * FROM events WHERE group_id=? AND id='listen'").get(groupId) as Record<string,unknown>,group_id:other,id:'foreign-only'};
 s.db.prepare('INSERT INTO events('+Object.keys(row).join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row) as (string|number|null)[]);const value={...s.input(),path:'/api/events/foreign-only/settlement/detailed'},before=s.db.serialize();expect((await s.compare(value,'inspect','alice',{'x-group-id':other})).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
});
