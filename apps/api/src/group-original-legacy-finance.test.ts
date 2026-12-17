import crypto,{createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import SQLite from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {decodeLegacyFinance} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {accountKey} from './finance-context';
import {eventRow} from './activity-arrangements';
import {previewFinance} from './finance';
import {originalRequestSignature} from './legacy-local';

const origin='https://original-finance.invalid',stamp='2026-11-17T08:00:00.000Z',groupId='g_'+'a'.repeat(32);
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
 const root=mkdtempSync(join(tmpdir(),'qgroup-original-finance-'));mkdirSync(join(root,'old'));mkdirSync(join(root,'new'));
 const old=openDatabase(join(root,'old','state.sqlite'));fixture(old);
 old.prepare("UPDATE events SET bot_enabled=1 WHERE id='listen'").run();
 old.prepare("INSERT INTO event_roles VALUES('finance-unit-bob','listen','bob','[]',?)").run(stamp);before?.(old);
 closes.push(async()=>{old.close();rmSync(root,{recursive:true,force:true});});
 writeFileSync(join(root,'new','state.sqlite'),old.serialize(),{mode:0o600});const db=new SQLite(join(root,'new','state.sqlite'));db.pragma('foreign_keys=ON');
 closes.push(async()=>{db.close();});migrateGroupIsolation(db,{sourceId:'original-finance-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 let time=Date.parse(stamp),n=0;
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(time),csrfSecret:'original-finance-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:true,activityBot:{baseURL:origin,keyboard:true,personalQueue:true}});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;
 const httpClock=()=>{for(const a of [reference,app])a.addHook('onRequest',async(_request,reply)=>{reply.raw.setHeader('Date',new Date(time).toUTCString());});};
 httpClock();await reference.ready();await app.ready();closes.push(async()=>{await app.close();await reference.close();});
 const browser=(actor='alice')=>{const credential='fixture-'+actor,tokenHash=hash(credential),scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(time),'original-finance-unit');return {cookie:'kanban_session='+credential,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:'',tokenHash,scope})};};
 const compare=async(body:unknown,mode='inspect',actor='alice')=>{time+=61000;clock=time;const opts={method:'POST' as const,url:'/api/v2/me/legacy-requests/finance/'+mode,headers:browser(actor),payload:body as Record<string,unknown>},label=JSON.stringify(body);
  const a=await entropy(label,()=>reference.inject(opts)),b=await entropy(label,()=>app.inject(opts));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;};
 const request=(body:unknown,mode='inspect',actor='alice')=>{time+=61000;clock=time;return app.inject({method:'POST',url:'/api/v2/me/legacy-requests/finance/'+mode,headers:browser(actor),payload:body as Record<string,unknown>});};
 const input=(operation:Record<string,unknown>,actor='alice')=>{const event=eventRow(old,'listen')!,data={...operation,base_revision:event.revision,preview_token:'0'.repeat(64)},value={requestKey:hash('finance-unit:'+n++).slice(0,32),method:'POST' as const,path:'/api/events/listen/finance',data};
  const decoded=decodeLegacyFinance(value),user=old.prepare('SELECT id,nickname FROM users WHERE id=?').get(actor) as {id:string;nickname:string};return {...value,data:{...data,preview_token:previewFinance(old,event,user,decoded.operation,new Date(time)).preview_token}};};
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT rowid AS __original_rowid,'+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as never);
  expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}};
 const both=(sql:string,scoped:string,...args:(string|number)[])=>{old.prepare(sql).run(...args);db.prepare(scoped).run(groupId,...args);};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;httpClock();await reference.ready();await app.ready();};
 return {old,db,input,browser,compare,request,tables,both,restart};
}
type Setup=Awaited<ReturnType<typeof setup>>;
const a=accountKey('listen','alice'),b=accountKey('listen','bob');
const uid=(label:string)=>hash('financial-identity:'+label).slice(0,16);
const tx=(kind='expense',patch:Record<string,unknown>={})=>({kind,amount:'10.00',occurred_at:'2026-11-16T23:00:00Z',payer_id:a,custodian_id:a,funder_id:b,from_id:a,to_id:b,funding:'payer',merchant:'原店家',reason:'原依據',note:'原備註',...patch});
async function complete(s:Setup,operation:Record<string,unknown>,actor='alice'){
 const value=s.input(operation,actor),before=s.db.serialize(),oldBefore=s.old.serialize(),inspection=await s.compare(value,'inspect',actor);expect(inspection.statusCode,inspection.body).toBe(200);expect(inspection.json().state).toBe('retryable');expect(s.db.serialize()).toEqual(before);expect(s.old.serialize()).toEqual(oldBefore);
 const retry={...value,confirm:true};expect((await s.compare(retry,'retry',actor)).statusCode).toBe(200);s.tables();
 const saved=s.db.serialize();for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?retry:value,mode,actor)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(saved);
 const original=s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(actor,value.requestKey);
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,actor,value.requestKey)).toEqual(original);
 expect(s.db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(actor,value.requestKey)).toEqual({scope_kind:'group',group_id:groupId});
 return value;
}
it('preserves every transaction kind, original previews, rowids, audit, receipts and replay',async()=>{
 const s=await setup(),expense=uid('expense'),deposit=uid('deposit'),apply=uid('apply');
 const operations=[['collection',{amount:'50',payer_id:b,funding:'ignored',merchant:{dormant:true},actual_party_id:null}],['expense',{id:expense,amount:'20',funding:'pool'}],['deposit',{id:deposit}],['deposit_return',{amount:'2',reference_id:deposit}],['deposit_apply',{id:apply,amount:'8',reference_id:deposit}],['merchant_refund',{amount:'1',reference_id:apply}],['merchant_refund',{amount:'1',reference_id:expense,funding:'pool'}],['refund',{amount:'5',payer_id:b,funding:'pool'}],['reimbursement',{amount:'2',funding:'pool'}],['credit_transfer',{amount:'1',from_id:b,to_id:a}],['cash_transfer',{amount:'1'}],['refund',{amount:'1',payer_id:b,funder_id:a,funding:'payer'}]] as [string,Record<string,unknown>][];
 for(const [kind,{id,...patch}] of operations)await complete(s,{command:'record',id:id??uid(kind+JSON.stringify(patch)),transaction:tx(kind,patch)});
},20_000);
it.each(['accept','reject','withdraw'] as const)('retains report and %s authority with account names after membership suspension',async action=>{
 const s=await setup();s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId);s.db.prepare("UPDATE group_member_profiles SET nickname='不同群稱呼',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId);
 const id=uid(action);await complete(s,{command:'report',id,transaction:tx('expense',{payer_id:b,amount:'1'})},'bob');await complete(s,{command:action,report_id:id,reason:action==='reject'?'原退回依據':''},action==='withdraw'?'bob':'alice');
});
it('preserves close/reopen deterministic IDs and exactly the original group/private bot jobs',async()=>{
 const s=await setup(old=>{old.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'unit-original',name:'測試',replies:true,broadcast:true}]}));old.exec("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES('listen',1,0,1,'','before','alice','小青','published','[]')");old.prepare("INSERT INTO settlement_details VALUES('listen',1,?)").run(JSON.stringify({input:{custom_payers:[]},collector:{id:a,name:'小青'},total_cents:0,payers:[{id:a,name:'小青',label:'小青',amount_cents:0}],people:[],items:[]}));});
 await complete(s,{command:'close'});const value=await complete(s,{command:'reopen',reason:'原重新核對'});const before=s.db.serialize();await s.restart();expect((await s.compare({...value,confirm:true},'retry')).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);s.tables();
 expect(s.db.prepare("SELECT kind FROM bot_outbox WHERE group_id=? AND channel='group' ORDER BY id").all(groupId)).toEqual([{kind:'finance_closed'},{kind:'finance_reopened'}]);
});
it.each(['group_request_results','group_request_result_scopes','group_finance_operations'])('rolls back every business row when required %s insertion fails',async table=>{
 const s=await setup(),value=s.input({command:'record',id:uid(table),transaction:tx()}),before=s.db.serialize();s.db.exec(`CREATE TRIGGER unit_financial_receipt_fault BEFORE INSERT ON ${table} BEGIN SELECT RAISE(IGNORE); END`);const checkpoint=s.db.serialize();
 const r=await s.request({...value,confirm:true},'retry');expect(r.statusCode,r.body).toBe(409);expect(s.db.serialize()).toEqual(checkpoint);s.db.exec('DROP TRIGGER unit_financial_receipt_fault');expect(s.db.serialize()).not.toEqual(before);s.tables();
});
it('keeps optional bot failure inside its savepoint and preserves committed business',async()=>{
 const s=await setup(old=>old.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'unit-original',name:'測試',replies:true,broadcast:true}]})));
 s.old.exec("CREATE TRIGGER unit_optional_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'unit optional bot'); END");s.db.exec("CREATE TRIGGER unit_optional_bot BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'unit optional bot'); END");
 await complete(s,{command:'report',id:uid('optional'),transaction:tx('expense',{payer_id:b,amount:'1'})},'bob');
});
it.each(['signature','result','scope','operation'])('rejects %s corruption without financial replay',async corrupt=>{
 const s=await setup(),value=await complete(s,{command:'record',id:uid(corrupt),transaction:tx()});
 if(corrupt==='signature')s.both('UPDATE request_results SET signature=\'bad\' WHERE request_key=?',"UPDATE request_results SET signature='bad' WHERE EXISTS(SELECT 1 FROM groups WHERE id=?) AND request_key=?",value.requestKey);
 else if(corrupt==='result'){s.old.prepare('UPDATE request_results SET response_json=? WHERE request_key=?').run('{',value.requestKey);s.db.prepare('UPDATE request_results SET response_json=? WHERE request_key=?').run('{',value.requestKey);}
 else if(corrupt==='scope')s.db.prepare('DELETE FROM group_request_result_scopes WHERE user_id=? AND request_key=?').run('alice',value.requestKey);
 else s.db.prepare('DELETE FROM group_finance_operations WHERE group_id=? AND user_id=? AND request_key=?').run(groupId,'alice',value.requestKey);
 const before=s.db.serialize();const r=corrupt==='scope'||corrupt==='operation'?await s.request({...value,confirm:true},'retry'):await s.compare({...value,confirm:true},'retry');expect(r.statusCode,r.body).toBe(409);expect(s.db.serialize()).toEqual(before);
});
it('rejects a foreign activity while leaving the original and foreign business unchanged',async()=>{
 const s=await setup(),foreign=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;const row={...s.db.prepare("SELECT * FROM events WHERE group_id=? AND id='listen'").get(groupId) as Record<string,unknown>,group_id:foreign,id:'foreign-only'};
 s.db.prepare('INSERT INTO events('+Object.keys(row).join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row) as (string|number|null)[]);
 const value={...s.input({command:'record',id:uid('foreign'),transaction:tx()}),path:'/api/events/foreign-only/finance'},before=s.db.serialize();expect((await s.compare(value)).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
});
it('acknowledges frozen original receipts without adopting, changing membership, or replaying money',async()=>{
 const value={requestKey:hash('original-frozen-finance').slice(0,32),method:'POST' as const,path:'/api/events/listen/finance',data:{base_revision:0,preview_token:'0'.repeat(64),command:'record',id:uid('frozen'),transaction:tx()}};
 const s=await setup(old=>old.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',value.requestKey,originalRequestSignature(value.method,value.path,value.data),JSON.stringify({id:'listen',starts_at:'before'}),200,stamp));
 s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupId);const before=s.db.serialize();for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?{...value,confirm:true}:value,mode)).statusCode).toBe(200);
 expect(s.db.serialize()).toEqual(before);expect(s.db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND request_key=?').get(groupId,value.requestKey)).toBeUndefined();s.tables();
});
