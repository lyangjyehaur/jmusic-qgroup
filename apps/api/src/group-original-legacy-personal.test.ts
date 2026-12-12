import crypto,{createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {cpSync,existsSync,mkdtempSync,mkdirSync,rmSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import type {InjectOptions} from 'fastify';
import SQLite from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {LegacyPersonalInspection} from '@qgroup/contracts';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {nicknameFixture} from '../testsupport/nickname-fixture';
import {testPNG} from '../testsupport/payment-fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {originalRequestSignature} from './legacy-local';
import {putPaymentImage} from './payment-media';

const origin='https://original-personal.invalid',stamp='2026-11-17T08:00:00.000Z',groupId='g_'+'a'.repeat(32),sourceId='a'.repeat(16);
type DB=ReturnType<typeof openDatabase>;
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const input=(path='/api/profile',data:Record<string,unknown>={nickname:'原新稱呼'},method:'POST'|'DELETE'='POST',suffix='')=>({path,data,method,requestKey:hash(method+path+JSON.stringify(data)+suffix).slice(0,32)});
const upload={kind:'wechat',name:'\u0085\ufeff原碼\u001c',image:testPNG().toString('base64')};
let clockTime=Date.parse(stamp);
async function entropy<T>(label:string,work:()=>Promise<T>){
 const bytes=crypto.randomBytes,uuid=crypto.randomUUID,dateNow=Date.now;let n=0;
 Date.now=()=>clockTime;
 crypto.randomBytes=((size:number)=>{const result:Buffer[]=[];for(let left=size;left>0;){const block=createHash('sha256').update(label+':'+n++).digest();result.push(block.subarray(0,left));left-=Math.min(left,block.length);}return Buffer.concat(result);}) as typeof crypto.randomBytes;
 crypto.randomUUID=()=>{const h=hash(label+':'+n++);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=bytes;crypto.randomUUID=uuid;Date.now=dateNow;syncBuiltinESMExports();}
}
async function setup(before?:(db:DB)=>void){
 const root=mkdtempSync(join(tmpdir(),'qgroup-original-personal-'));mkdirSync(join(root,'reference'),{mode:0o700});mkdirSync(join(root,'candidate'),{mode:0o700});
 const old=openDatabase(join(root,'reference','state.sqlite'));closes.push(async()=>{old.close();rmSync(root,{recursive:true,force:true});});fixture(old);nicknameFixture(old);
 for(const user of ['alice','bob'])old.prepare("INSERT INTO notifications(user_id,event_id,kind,message,created_at) VALUES(?,'listen','claim_requested','原消息',?)").run(user,stamp);
 const event={...old.prepare("SELECT * FROM events WHERE id='past'").get() as object,id:sourceId};
 old.prepare('INSERT INTO events('+Object.keys(event).join(',')+') VALUES('+Object.keys(event).map(()=>'?').join(',')+')').run(...Object.values(event) as (string|number|null)[]);
 old.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,1,100,1,'',?,?,'alice','小青','detailed_published','[]')").run(sourceId,testPNG(),stamp);
 before?.(old);writeFileSync(join(root,'candidate','state.sqlite'),old.serialize(),{mode:0o600});if(existsSync(join(root,'reference','images')))cpSync(join(root,'reference','images'),join(root,'candidate','images'),{recursive:true});
 const db=new SQLite(join(root,'candidate','state.sqlite'));db.pragma('foreign_keys=ON');closes.push(async()=>{db.close();});
 migrateGroupIsolation(db,{sourceId:'original-personal-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 let time=stamp;
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(time),csrfSecret:'original-personal-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:true});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;
 const httpClock=()=>{for(const instance of [reference,app])instance.addHook('onRequest',async(_request,reply)=>{reply.raw.setHeader('Date',new Date(time).toUTCString());});};
 httpClock();await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();});
 const browser=(actor='alice')=>{const credential='fixture-'+actor,tokenHash=hash(credential),scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(time),'original-personal-unit');return {cookie:'kanban_session='+credential,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:'',tokenHash,scope})};};
 const request=(body:unknown,mode='inspect',headers:Record<string,string>=browser())=>app.inject({method:'POST',url:'/api/v2/me/legacy-requests/personal/'+mode,headers,payload:body as Record<string,unknown>});
 const compare=async(body:unknown=input(),mode='inspect',headers:Record<string,string>=browser())=>{
  const opts:InjectOptions={method:'POST',url:'/api/v2/me/legacy-requests/personal/'+mode,headers,payload:body as Record<string,unknown>};clockTime=Date.parse(time);
  const label=JSON.stringify(body),a=await entropy(label,()=>reference.inject(opts)),b=await entropy(label,()=>app.inject(opts));
  expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers,JSON.stringify({reference:a.headers,candidate:b.headers})).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const native=async(url:string,payload:Record<string,unknown>,headers:Record<string,string>={...browser(),'idempotency-key':'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'})=>{
  clockTime=Date.parse(time);const opts:InjectOptions={method:'POST',url,headers,payload},label=JSON.stringify(payload);
  const a=await entropy(label,()=>reference.inject(opts)),b=await entropy(label,()=>app.inject(opts));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.headers).toEqual(a.headers);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const tables=()=>{const names=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[];
  for(const {name} of names){const cols=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(','),sql='SELECT rowid AS __original_rowid,'+cols+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as never);
   expect(db.prepare(sql+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(sql+' ORDER BY rowid').safeIntegers(true).all());}
 };
 const prepared=async(value:ReturnType<typeof input>,actor='alice')=>{const oldBefore=old.serialize(),before=db.serialize(),r=await compare(value,'inspect',browser(actor));expect(r.statusCode,r.body).toBe(200);
  const result=LegacyPersonalInspection.parse(r.json());expect(result.state).toBe('retryable');expect(old.serialize()).toEqual(oldBefore);expect(db.serialize()).toEqual(before);if(result.state!=='retryable')throw Error('Expected retryable');return {...value,confirm:true,recovery_token:result.recovery_token};};
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;httpClock();await reference.ready();await app.ready();};
 const both=(oldSQL:string,newSQL:string,...args:(string|number)[])=>{old.prepare(oldSQL).run(...args);db.prepare(newSQL).run(groupId,...args);};
 return {root,old,db,browser,compare,native,request,prepared,tables,restart,both,clock:(value:string)=>{time=value;}};
}
type Setup=Awaited<ReturnType<typeof setup>>;
async function complete(s:Setup,v:ReturnType<typeof input>,actor='alice'){
 const b=await s.prepared(v,actor),r=await s.compare(b,'retry',s.browser(actor));expect(r.statusCode,r.body).toBe(200);s.tables();
 const old=s.old.prepare('SELECT signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(actor,v.requestKey);
 const group=v.path==='/api/profile'||v.path==='/api/notifications/read';
 expect(s.db.prepare('SELECT signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,actor,v.requestKey)).toEqual(group?old:undefined);
 expect(s.db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(actor,v.requestKey)).toEqual({scope_kind:group?'group':'account',group_id:group?groupId:null});
 const before=s.db.serialize();for(const mode of ['inspect','retry'])await s.compare(mode==='retry'?b:v,mode,s.browser(actor));expect(s.db.serialize()).toEqual(before);
 await s.restart();s.clock('2026-12-20T00:00:00Z');await s.compare(b,'retry',s.browser(actor));expect(s.db.serialize()).toEqual(before);s.tables();return r;
}
const profileKinds=['none','same','different','legacy','erased'] as const;
// Golden tokens extracted from the fixed production 4563395 registrar with
// this fixture. The current schema19 handler is not the expected-value oracle.
it.each([
 {kind:'profile',expected:'d52230a6959ae16ae4533bb4ef298fa9e389b7f320c11a196ab89540ad8061ce'},
 {kind:'notifications',expected:'797d27e9d66a29ceec90f948a5ef81625f07fea53bb80c9d00c4e6b1717b43e7'},
 {kind:'upload',expected:'d4a59c0f5b742e480b9678a48bae78a1733cf17575cd82eec242081ef0b5ae73'},
 {kind:'source',expected:'94fc0c46c743538c7cf6bfcf52479f6cd86d04f06ba3678c17ffb465fb4a69f6'},
])('retains fixed-production $kind recovery token bytes',async({kind,expected})=>{
 const s=await setup(),v=kind==='profile'?input('/api/profile',{nickname:'原新稱呼'},'POST','golden'):kind==='notifications'?input('/api/notifications/read',{ids:[1,2,999,-1,1]},'POST','golden'):input('/api/payment-codes',kind==='upload'?upload:{kind:'alipay',name:'原版',source:{event_id:sourceId,version:1,kind:'other'}},'POST','golden');
 const body=await s.prepared(v);expect(body.recovery_token).toBe(expected);expect((await s.compare(body,'retry')).statusCode).toBe(200);s.tables();
});
function music(db:DB,kind:typeof profileKinds[number]){
 if(kind==='none')return;
 db.prepare("INSERT INTO music_profiles(id,user_id,revision,updated_at,erased_at) VALUES('profile',?,3,'before',?)").run(kind==='erased'?null:'alice',kind==='erased'?'before':null);
 if(kind==='legacy')db.prepare("INSERT INTO music_legacy_profiles VALUES('profile','legacy-profile','成分原名稱',1,'','','{\"note\":\"保留留言\"}','[]','legacy')").run();
 else db.prepare('INSERT INTO music_profile_fields VALUES(?,?,?,?,?,?,?,?)').run('profile',kind==='same'?'小青':'成分原名稱','保留留言',123,'female',1,7,'before');
}
it.each(profileKinds.flatMap(profile=>['active','suspended','left'].flatMap(status=>[false,true].map(gate=>({profile,status,gate})))))('preserves profile $profile / $status / music gate $gate and original receipt',async({profile,status,gate})=>{
 const s=await setup(db=>{music(db,profile);if(gate)db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before')").run();});
 s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 s.db.prepare("UPDATE group_member_profiles SET nickname='群內另一稱呼',revision=revision+1 WHERE group_id=?").run(groupId);
 await complete(s,input('/api/profile',{nickname:profile==='none'?'\u001c\ufeff原稱呼\u0085':'新   稱呼'}));
});
it.each(['active','suspended','left'].flatMap(status=>['notifications','empty','create','archive'].map(kind=>({status,kind}))))('keeps $kind for $status membership',async({status,kind})=>{
 const id='b'.repeat(16),s=await setup(db=>{db.prepare("UPDATE notifications SET read_at='before' WHERE id=1").run();if(kind==='archive'){const digest=putPaymentImage(db,testPNG(),new Date(stamp));db.prepare('INSERT INTO user_payment_codes VALUES(?,?,?,?,?,?,NULL)').run(id,'alice','wechat','\ufeff原碼',digest,stamp);}});
 s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const v=kind==='notifications'?input('/api/notifications/read',{ids:[1,2,999,-1,1]}):kind==='empty'?input('/api/notifications/read',{ids:[]}):kind==='create'?input('/api/payment-codes',upload):input('/api/payment-codes/'+id,{},'DELETE');await complete(s,v);
});
it.each(['source','uploaded','duplicate','empty','same-name'])('preserves original %s business and account-global receipts',async kind=>{
 const s=await setup();
 if(kind==='empty')await complete(s,input('/api/notifications/read',{ids:[]}));
 else if(kind==='same-name')await complete(s,input('/api/profile',{nickname:' 小青 '}));
 else{const v=input('/api/payment-codes',kind==='source'?{kind:'alipay',name:' 原版 ',source:{event_id:sourceId,version:1,kind:'other'}}:upload);await complete(s,v);if(kind==='duplicate')await complete(s,{...v,requestKey:hash('another').slice(0,32)});}
});
it.each(['nickname','event','attendee','bot','notification','source-publisher','source-image','code-archive','library','music-name'])('fences changed original $0 review without partial writes',async change=>{
 const s=await setup(db=>{if(change==='music-name')music(db,'same');if(change==='source-image'){const digest=putPaymentImage(db,testPNG(),new Date(stamp));db.prepare('INSERT INTO settlement_code_images VALUES(?,1,?,?,?)').run(sourceId,'other','原版',digest);}});
 if(change==='code-archive')await complete(s,input('/api/payment-codes',upload));
 const id=(s.old.prepare('SELECT id FROM user_payment_codes').get() as {id:string}|undefined)?.id;
 const v=change==='notification'?input('/api/notifications/read',{ids:[1]}):change.startsWith('source')?input('/api/payment-codes',{kind:'other',name:'原版',source:{event_id:sourceId,version:1,kind:'other'}}):change==='code-archive'?input('/api/payment-codes/'+id,{},'DELETE'):change==='library'?input('/api/payment-codes',upload):input();
 const b=await s.prepared(v);
 if(change==='nickname')for(const db of [s.old,s.db])db.prepare("UPDATE users SET nickname='新稱呼' WHERE id='alice'").run();
 if(change==='event')s.both("UPDATE events SET revision=revision+1 WHERE id='listen'","UPDATE events SET revision=revision+1 WHERE group_id=? AND id='listen'");
 if(change==='attendee')s.both("UPDATE attendees SET note='變更' WHERE event_id='listen'","UPDATE attendees SET note='變更' WHERE group_id=? AND event_id='listen'");
 if(change==='bot')s.both("UPDATE bot_settings SET config_json='{\"enabled\":false}'","UPDATE bot_settings SET config_json='{\"enabled\":false}' WHERE group_id=?");
 if(change==='notification')s.both("UPDATE notifications SET read_at='changed' WHERE id=1","UPDATE notifications SET read_at='changed' WHERE group_id=? AND id=1");
 if(change==='source-publisher')s.both('UPDATE events SET status=\'deleted\' WHERE id=?','UPDATE events SET status=\'deleted\' WHERE group_id=? AND id=?',sourceId);
 if(change==='source-image')for(const folder of ['reference','candidate']){const digest=createHash('sha256').update(testPNG()).digest('hex');unlinkSync(join(s.root,folder,'images',digest.slice(0,2),digest+'.png'));}
 if(change==='code-archive')for(const db of [s.old,s.db])db.prepare("UPDATE user_payment_codes SET archived_at='changed'").run();
 if(change==='library')for(const db of [s.old,s.db]){const digest=putPaymentImage(db,testPNG(),new Date(stamp));db.prepare("INSERT INTO user_payment_codes VALUES('b', 'alice','other','other',?,'before',NULL)").run(digest);}
 if(change==='music-name')s.both("UPDATE music_profile_fields SET name='Changed'","UPDATE music_profile_fields SET name='Changed' WHERE group_id=?");
 const before=s.db.serialize(),old=s.old.serialize(),r=await s.compare(b,'retry');if(change==='music-name')expect(r.statusCode,r.body).toBe(200);else{expect(r.statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);expect(s.old.serialize()).toEqual(old);}s.tables();
});
it.each(['event_audit','account_audit','music_profile_fields','music_field_history','request_results','group_request_results','group_request_result_scopes','group_member_profile_history'].flatMap(table=>['ABORT',...(['request_results','group_request_results','group_request_result_scopes','group_member_profile_history'].includes(table)?['IGNORE']:[])].map(failure=>({table,failure}))))('rolls back profile for $failure in required $table',async({table,failure})=>{
 const s=await setup(db=>music(db,'same')),v=input(),b=await s.prepared(v);
 s.db.exec('CREATE TRIGGER failed_write BEFORE INSERT ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled required failure'":'')+'); END');
 const before=s.db.serialize(),r=await s.request(b,'retry');expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);
});
it.each(['code-create','code-archive'].flatMap(kind=>['request_results','group_request_result_scopes'].flatMap(table=>['ABORT','IGNORE'].map(failure=>({kind,table,failure})))))('rolls back $kind for $failure in $table',async({kind,table,failure})=>{
 const s=await setup();if(kind==='code-archive')await complete(s,input('/api/payment-codes',upload));
 const id=(s.old.prepare('SELECT id FROM user_payment_codes').get() as {id:string}|undefined)?.id,v=kind==='code-create'?input('/api/payment-codes',upload):input('/api/payment-codes/'+id,{},'DELETE'),b=await s.prepared(v);
 s.db.exec('CREATE TRIGGER failed_write BEFORE INSERT ON '+table+" BEGIN SELECT RAISE("+failure+(failure==='ABORT'?",'controlled required failure'":'')+'); END');const before=s.db.serialize(),r=await s.request(b,'retry');expect(r.statusCode).toBe(failure==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);
});
it.each(['malformed-policy','failed-update'])('preserves required nickname business after optional bot %s failure',async kind=>{
 const s=await setup();for(const db of [s.old,s.db])if(kind==='malformed-policy')db.prepare("UPDATE bot_settings SET config_json='invalid'").run();else db.exec("CREATE TRIGGER failed_bot BEFORE UPDATE ON bot_outbox BEGIN SELECT RAISE(ABORT,'controlled optional failure'); END");
 await complete(s,input());
});
it.each(['profile','notifications','code-create','code-archive'])('keeps frozen original %s receipt read-only, including legal paired recovery',async kind=>{
 const v=kind==='profile'?input():kind==='notifications'?input('/api/notifications/read',{ids:[1]}):kind==='code-create'?input('/api/payment-codes',upload):input('/api/payment-codes/'+'b'.repeat(16),{},'DELETE');
 const s=await setup(db=>{let result:unknown={ok:true},status=200;
  if(kind==='profile')result={nickname:'原新稱呼',draft_scope:accountScope('alice')};
  if(kind.startsWith('code')){const id='b'.repeat(16),digest=putPaymentImage(db,testPNG(),new Date(stamp));db.prepare('INSERT INTO user_payment_codes VALUES(?,?,?,?,?,?,?)').run(id,'alice','wechat','\ufeff原碼',digest,stamp,kind==='code-archive'?'before':null);if(kind==='code-create'){result={id,kind:'wechat',name:'\ufeff原碼',created_at:stamp,url:'/api/payment-codes/'+id+'/image'};status=201;}}
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',v.requestKey,originalRequestSignature(v.method,v.path,v.data),JSON.stringify(result),status,stamp);
 });
 for(const paired of [false,true]){if(paired){s.db.prepare('INSERT INTO group_request_results SELECT ?,user_id,request_key,signature,response_json,response_status,created_at FROM request_results').run(groupId);s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=?").run(groupId);}
  const before=s.db.serialize();for(const mode of ['inspect','retry'])expect((await s.compare(mode==='retry'?{...v,confirm:true,recovery_token:'0'.repeat(64)}:v,mode)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);s.tables();}
});
it.each(['bytes','scope','pair','nonfrozen','foreign-scope','wrong-user'])('rejects corrupted %s receipt without adoption',async kind=>{
 const v=input(),make=(db:DB)=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice',v.requestKey,originalRequestSignature(v.method,v.path,v.data),JSON.stringify({nickname:'原新稱呼',draft_scope:accountScope('alice')}),stamp),s=await setup(kind==='nonfrozen'?undefined:make);
 if(kind==='nonfrozen'){make(s.old);make(s.db);s.db.prepare("INSERT INTO group_request_result_scopes VALUES('alice',?,'unresolved',NULL)").run(v.requestKey);}
 if(kind==='bytes')s.db.prepare("UPDATE request_results SET created_at='changed'").run();
 if(kind==='scope')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='account'").run();
 if(kind==='pair')s.db.prepare("INSERT INTO group_request_results SELECT ?,user_id,request_key,signature,'{}',response_status,created_at FROM request_results").run(groupId);
 if(kind==='foreign-scope'){const other=provisionGroup(s.db,{name:'他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=?").run(other);}
 if(kind==='wrong-user')s.db.prepare("UPDATE request_results SET response_json=?").run(JSON.stringify({nickname:'原新稱呼',draft_scope:accountScope('bob')}));
 const before=s.db.serialize(),r=await s.request(v);expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
it('retains original account authorization, decoding order, body limit and 30-per-minute rate limit',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before')").run());
 expect((await s.compare({bad:true},'inspect',{})).statusCode).toBe(400);expect((await s.compare({bad:true})).statusCode).toBe(400);
 const v=input(),b=await s.prepared(v);for(let n=0;n<31;n++)expect((await s.compare(b,'retry')).statusCode).toBe(n<30?200:429);s.tables();
 const huge={...v,data:{nickname:'a'.repeat(3*1024*1024)}};expect((await s.compare(huge)).statusCode).toBe(413);
});
it.each(['profile','notifications','source'])('does not require new-account membership or profile for original %s recovery',async kind=>{
 const s=await setup();for(const db of [s.old,s.db]){db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('charlie',hash('fixture-charlie'),'小新',stamp);db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-charlie'),'charlie',stamp);}
 if(kind==='notifications')s.both("INSERT INTO notifications(user_id,event_id,kind,message,created_at) VALUES('charlie','listen','claim_requested','原消息',?)","INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,'charlie','listen','claim_requested','原消息',?)",stamp);
 if(kind==='source'){s.old.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,2,100,1,'',?,?,'charlie','小新','detailed_published','[]')").run(sourceId,testPNG(),stamp);s.db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,2,100,1,'',?,?,'charlie','小新','detailed_published','[]')").run(groupId,sourceId,testPNG(),stamp);}
 const v=kind==='profile'?input():kind==='notifications'?input('/api/notifications/read',{ids:[3]}):input('/api/payment-codes',{kind:'alipay',name:'原版',source:{event_id:sourceId,version:2,kind:'other'}});await complete(s,v,'charlie');
 expect(s.db.prepare("SELECT 1 FROM group_memberships WHERE group_id=? AND user_id='charlie'").get(groupId)).toBeUndefined();expect(s.db.prepare("SELECT 1 FROM group_member_profiles WHERE group_id=? AND user_id='charlie'").get(groupId)).toBeUndefined();
});
it.each(['active','suspended','left'])('retains legacy and native private source publisher authority for %s membership',async status=>{
 const s=await setup(db=>{db.prepare("UPDATE events SET visibility='invitation',owner_id='bob' WHERE id=?").run(sourceId);db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before')").run();});
 s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId);
 const data={kind:'alipay',name:'原版',source:{event_id:sourceId,version:1,kind:'other'}};
 expect((await s.native('/api/v2/me/payment-codes',{...data,confirm:true})).statusCode).toBe(200);s.tables();await complete(s,input('/api/payment-codes',data));
});
it.each(['deleted-event','missing-kind'])('retains original frozen source receipt validation after $0',async change=>{
 const s=await setup(),v=input('/api/payment-codes',{kind:'alipay',name:'原版',source:{event_id:sourceId,version:1,kind:'other'}});
 const body=await s.prepared(v);expect((await s.compare(body,'retry')).statusCode).toBe(200);
 if(change==='deleted-event')s.both("UPDATE events SET status='deleted' WHERE id=?","UPDATE events SET status='deleted' WHERE group_id=? AND id=?",sourceId);
 const check=change==='missing-kind'?{...v,data:{...v.data,source:{event_id:sourceId,version:1,kind:'wechat'}}}:v;
 if(change==='missing-kind')for(const db of [s.old,s.db])db.prepare('UPDATE request_results SET signature=?').run(originalRequestSignature(check.method,check.path,check.data));
 const before=s.db.serialize(),r=await s.compare(check);expect(r.statusCode,r.body).toBe(change==='deleted-event'?200:409);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['selected','unselected'])('preserves original %s frozen image failure for both account endpoints',async kind=>{
 const s=await setup(db=>{for(const [k,png] of [['wechat',testPNG()],['other',testPNG([30,20,10])]] as const){const digest=putPaymentImage(db,png,new Date(stamp));db.prepare('INSERT INTO settlement_code_images VALUES(?,1,?,?,?)').run(sourceId,k,'原版',digest);}});
 const digest=createHash('sha256').update(kind==='selected'?testPNG():testPNG([30,20,10])).digest('hex');for(const folder of ['reference','candidate'])unlinkSync(join(s.root,folder,'images',digest.slice(0,2),digest+'.png'));
 const data={kind:'alipay',name:'原版',source:{event_id:sourceId,version:1,kind:'wechat'}},before=s.db.serialize();expect((await s.compare(input('/api/payment-codes',data))).statusCode).toBe(503);expect((await s.native('/api/v2/me/payment-codes',{...data,confirm:true})).statusCode).toBe(503);expect(s.db.serialize()).toEqual(before);s.tables();
});
it('keeps missing original source errors identical on the native account endpoint',async()=>{
 const s=await setup();expect((await s.native('/api/v2/me/payment-codes',{kind:'alipay',name:'原版',source:{event_id:'c'.repeat(16),version:1,kind:'other'},confirm:true})).statusCode).toBe(403);s.tables();
});
it('isolates foreign source, notifications, music, profiles and pending work while ignoring group selector headers',async()=>{
 const s=await setup(db=>music(db,'same')),other=provisionGroup(s.db,{name:'他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id,id='c'.repeat(16);
 const row=s.old.prepare('SELECT * FROM events WHERE id=?').get(sourceId) as Record<string,string|number|null>,cols=Object.keys(row);
 s.db.prepare('INSERT INTO events(rowid,group_id,'+cols.join(',')+') VALUES(-1,?,'+cols.map(()=>'?').join(',')+')').run(other,...cols.map(k=>k==='id'?id:k==='owner_id'?'bob':row[k]));
 s.db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,1,100,1,'',?,?,'alice','他群發布者','detailed_published','[]')").run(other,id,testPNG(),stamp);
 s.db.prepare("INSERT INTO notifications(group_id,id,user_id,event_id,kind,message,created_at) VALUES(?,-1,'alice',?,'claim_requested','他群消息',?)").run(other,id,stamp);
 s.db.prepare("INSERT INTO group_memberships VALUES(?,'alice','member','active',1,'offline:unit',?,?)").run(other,stamp,stamp);
 s.db.prepare("INSERT INTO group_member_profiles VALUES(?,'alice','他群稱呼',1,?)").run(other,stamp);
 const snapshot=()=>Object.fromEntries([...groupOwnedTables,'group_member_profiles','group_memberships','group_request_results'].map(table=>[table,s.db.prepare('SELECT * FROM "'+table+'" WHERE group_id=? ORDER BY rowid').safeIntegers(true).all(other)])),before=snapshot();
 const foreign=input('/api/payment-codes',{kind:'other',name:'他群',source:{event_id:id,version:1,kind:'other'}});expect((await s.compare(foreign,'inspect',{...s.browser(),'x-group-id':other,'x-group-scope':other,'x-original-group':other})).statusCode).toBe(403);expect(snapshot()).toEqual(before);
 await complete(s,input('/api/notifications/read',{ids:[1,-1]}));expect(snapshot()).toEqual(before);
 const v=input(),b=await s.prepared(v);expect((await s.compare(b,'retry',{...s.browser(),'x-group-id':other,'x-group-scope':other,'x-original-group':other})).statusCode).toBe(200);s.tables();expect(snapshot()).toEqual(before);
});
it.each(['new','duplicate'])('preserves the 30-code library limit and %s behavior',async kind=>{
 const s=await setup(db=>{const digest=putPaymentImage(db,testPNG(),new Date(stamp));for(let n=0;n<30;n++)db.prepare('INSERT INTO user_payment_codes VALUES(?,?,?,?,?,?,NULL)').run(hash('code-'+n).slice(0,16),'alice','other','原碼-'+n,digest,stamp);});
 const v=input('/api/payment-codes',{kind:'other',name:kind==='duplicate'?'原碼-0':'新碼',image:testPNG().toString('base64')});
 if(kind==='duplicate')await complete(s,v);else{const b=await s.prepared(v),before=s.db.serialize();expect((await s.compare(b,'retry')).statusCode).toBe(400);expect(s.db.serialize()).toEqual(before);s.tables();}
});
it.each(['ABORT','IGNORE'])('preserves notification UPDATE %s behavior and original receipt semantics',async failure=>{
 const s=await setup(),v=input('/api/notifications/read',{ids:[1]}),b=await s.prepared(v);for(const db of [s.old,s.db])db.exec('CREATE TRIGGER failed_notification BEFORE UPDATE ON notifications BEGIN SELECT RAISE('+failure+(failure==='ABORT'?",'controlled required failure'":'')+'); END');
 const before=s.db.serialize(),r=await s.compare(b,'retry');expect(r.statusCode).toBe(failure==='ABORT'?500:200);if(failure==='ABORT')expect(s.db.serialize()).toEqual(before);s.tables();
});
