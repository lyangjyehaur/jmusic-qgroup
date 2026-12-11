import {afterEach,expect,it} from 'vitest';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember} from '@qgroup/database';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,accountScope,hash} from './security';
import {originalRequestSignature} from './legacy-local';
import {readGroupPollResult} from './group-time-poll-results';
import {groupPollBallotToken} from './group-time-poll-context';
import {pollBallotToken} from './time-poll-context';
import {groupAuthorityScope} from './group-security';

const groupId='g_'+'b'.repeat(32),origin='https://original-time-poll.invalid',stamp='2026-12-11T10:28:54.644Z',id='original-poll',key='b'.repeat(32);
type DB=ReturnType<typeof openDatabase>;
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function entropy<T>(label:string,work:()=>Promise<T>){
 const bytes=crypto.randomBytes,uuid=crypto.randomUUID;let n=0;
 crypto.randomBytes=((size:number)=>crypto.createHash('sha256').update(label+':'+n++).digest().subarray(0,size)) as typeof bytes;
 crypto.randomUUID=(()=>{const h=crypto.createHash('sha256').update(label+':'+n++).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);}) as typeof uuid;syncBuiltinESMExports();
 try{return await work();}finally{crypto.randomBytes=bytes;crypto.randomUUID=uuid;syncBuiltinESMExports();}
}
async function setup(before?:(db:DB)=>void,after?:(db:DB)=>void,mode:'exact'|'date'='exact'){
 const old=openDatabase(':memory:');fixture(old);
 old.prepare('INSERT INTO time_polls(id,owner_id,title,category,location,description,timezone,time_mode,duration_hours,capacity,minimum_participants,fee_policy,deadline,created_at,bot_enabled) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run(id,'alice','原時間投票','约K','原場地','原安排','Asia/Taipei',mode,mode==='date'?0:3,8,1,'原費用','2099-12-10T00:00:00+00:00',stamp,1);
 for(const [option,position,start] of [['option-a',0,'2099-12-12T10:00:00+00:00'],['option-b',1,'2099-12-13T10:00:00+00:00']])old.prepare('INSERT INTO time_poll_options VALUES(?,?,?,?)').run(option,id,position,start);
 old.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'offline-destination',name:'',broadcast:true,replies:true}]}));before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-time-poll-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 db.prepare("UPDATE group_member_profiles SET nickname='不同群內稱呼',revision=revision+1 WHERE group_id=?").run(groupId);after?.(db);
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'original-time-poll-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,activityBot:{enabled:true,baseURL:origin,keyboard:true,personalQueue:true}});
 let reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(actor='alice')=>{const token='fixture-'+actor,tokenHash=hash(token),scope=accountScope(actor),security=createSecurity(db,origin,()=>new Date(stamp),'original-time-poll-unit');return {cookie:'kanban_session='+token,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id:actor,nickname:actor,tokenHash,scope})};};
 const pair=async(body:Record<string,unknown>,mode='inspect',h:Record<string,string>=headers())=>{
  const req:InjectOptions={method:'POST',url:'/api/v2/me/legacy-requests/time-poll/'+mode,headers:h,payload:body},label=JSON.stringify(req);
  const a=await entropy(label,()=>reference.inject(req)),b=await entropy(label,()=>app.inject(req));expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return b;
 };
 const tables=()=>{for(const {name} of old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]){
  const columns=(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(','),query='SELECT '+columns+' FROM "'+name+'"',scoped=groupOwnedTables.includes(name as any);
  expect(db.prepare(query+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true).all(...(scoped?[groupId]:[])),name).toEqual(old.prepare(query+' ORDER BY rowid').safeIntegers(true).all());
 }};
 const input=(action='vote',patch:Record<string,unknown>={})=>({requestKey:key,method:action==='vote'?'PUT':'PATCH',path:'/api/time-polls/'+id+(action==='vote'?'/votes':''),data:action==='vote'?{base_revision:1,choices:[{option_id:'option-a',choice:'yes'},{option_id:'option-b',choice:'maybe'}],...patch}:{base_revision:1,action,...patch}});
 const finalize=(patch:Record<string,unknown>={})=>input('finalize',{base_vote_revision:0,option_id:'option-a',registration_deadline:'2099-12-10T00:00:00Z',accept_terms:true,reason:'核對安排',...(mode==='date'?{starts_at:'2099-12-12T18:00:00+08:00',duration_hours:3}:{}),...patch});
 const complete=async(body:ReturnType<typeof input>,h:Record<string,string>=headers())=>{
  const before=db.serialize(),p=await pair(body,'inspect',h);expect(p.statusCode,p.body).toBe(200);expect(p.json().state).toBe('retryable');expect(db.serialize()).toEqual(before);tables();
  const retry={...body,confirm:true,recovery_token:p.json().recovery_token},r=await pair(retry,'retry',h);expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({committed:true,target:{kind:'poll',id}});tables();
  const saved=db.serialize();await pair(retry,'retry',h);expect(db.serialize()).toEqual(saved);return retry;
 };
 const restart=async()=>{await app.close();await reference.close();reference=createApp(options(old));app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();};
 const nativeVote=async(payload:Record<string,unknown>,actor='bob')=>{
  const h={...headers(actor),'x-group-scope':groupAuthorityScope(accountScope(actor),requireGroupMember(db,groupId,actor)),'idempotency-key':'11111111-2222-4333-8444-555555555555'};
  const a=await reference.inject({method:'POST',url:'/api/v2/time-polls/'+id+'/votes',headers:h,payload});
  const b=await app.inject({method:'POST',url:'/api/v2/groups/'+groupId+'/time-polls/'+id+'/votes',headers:h,payload});
  expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);expect(b.statusCode,b.body).toBe(200);return b;
 };
 return {old,db,pair,tables,input,finalize,complete,headers,restart,nativeVote,request:(body:Record<string,unknown>,mode='retry')=>app.inject({method:'POST',url:'/api/v2/me/legacy-requests/time-poll/'+mode,headers:headers(),payload:body})};
}

it('preserves original ballot token, receipt, account names and retry across restart',async()=>{
 const s=await setup(),body=s.input(),retry=await s.complete(body,s.headers('bob'));
 expect(s.db.prepare('SELECT signature FROM request_results WHERE request_key=?').get(key)).toEqual({signature:originalRequestSignature(body.method,body.path,body.data)});
 await s.restart();await s.pair(retry,'retry',s.headers('bob'));s.tables();
});
it('keeps a legacy UUID receipt opaque to native result recovery while preserving the native ballot token',async()=>{
 const s=await setup(),body={...s.input(),requestKey:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'};await s.complete(body,s.headers('bob'));
 const context=requireGroupMember(s.db,groupId,'bob');
 expect(groupPollBallotToken(s.db,context,id)).toBe(pollBallotToken(s.old,id,'bob'));
 const before=s.db.serialize();expect(readGroupPollResult(s.db,context,body.requestKey)).toBeUndefined();expect(s.db.serialize()).toEqual(before);
});
it('preserves the original recovery review after a canonical group ballot without requiring a duplicate global receipt',async()=>{
 const s=await setup(),body=s.input();await s.complete(body,s.headers('bob'));
 const native=await s.nativeVote({revision:1,ballot_token:pollBallotToken(s.old,id,'bob'),choices:[{option_id:'option-a',choice:'no'},{option_id:'option-b',choice:'yes'}]});
 expect(readGroupPollResult(s.db,requireGroupMember(s.db,groupId,'bob'),'11111111-2222-4333-8444-555555555555')).toEqual(native.json());
 const next={...s.input(),requestKey:'new-original-request-key'},before=s.db.serialize(),review=await s.pair(next,'inspect',s.headers('bob'));
 expect(review.statusCode,review.body).toBe(200);expect(review.json().state).toBe('retryable');expect(s.db.serialize()).toEqual(before);
});
it.each(['close','extend','cancel','remove','bot_sync','bot_retry'])('preserves original %s and queue transitions',async action=>{
 const s=await setup(db=>{
  db.prepare("INSERT INTO bot_outbox(event_id,poll_id,kind,dedupe_key,channel,target,payload_json,status,created_at,last_error) VALUES(NULL,?,'time_poll_published','old-job','group','offline-destination','{}',?,?,'known rejection')").run(id,action==='bot_retry'?'failed':'sending',stamp);
 });
 const body=s.input(action,action==='extend'?{deadline:'2099-12-11T00:00:00Z'}:action==='cancel'?{reason:'取消原因'}:action==='bot_sync'?{bot_enabled:false}:action==='bot_retry'?{outbox_id:1}:{});await s.complete(body);
});
it.each(['exact','date'] as const)('preserves %s finalization, owner consent, audits, reminders and every original voter notification',async mode=>{
 const s=await setup(db=>{db.prepare('INSERT INTO time_poll_ballots VALUES(?,?,?)').run(id,'bob',stamp);db.prepare('INSERT INTO time_poll_votes VALUES(?,?,?,?)').run(id,'bob','option-a','yes');},db=>db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=?").run(groupId),mode);
 const membership=s.db.prepare('SELECT * FROM group_memberships').all();await s.complete(s.finalize());expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(membership);
 expect(s.db.prepare("SELECT count(*) n FROM notifications WHERE kind='time_poll_finalized' AND user_id='bob'").get()).toEqual({n:1});
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox WHERE event_id IS NOT NULL').get()).not.toEqual({n:0});
});
it.each(['suspended','left'])('does not require %s original membership to vote or manage',async status=>{
 for(const action of ['vote','close']){const s=await setup(undefined,db=>db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=?').run(status,groupId)),membership=s.db.prepare('SELECT * FROM group_memberships').all();await s.complete(s.input(action));expect(s.db.prepare('SELECT * FROM group_memberships').all()).toEqual(membership);}
});
it('keeps an omitted bot bit and ignores inactive original fields without changing their signature',async()=>{
 const s=await setup();await s.complete(s.input('bot_sync',{starts_at:'inactive invalid',duration_hours:'inactive invalid'}));
});
it('acknowledges frozen deleted owner receipts without writes or exposing private raw results',async()=>{
 const body={requestKey:key,method:'PATCH',path:'/api/time-polls/'+id,data:{action:'remove',base_revision:1}},s=await setup(db=>{
  db.exec("UPDATE time_polls SET status='deleted',revision=9");db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,originalRequestSignature(body.method,body.path,body.data),JSON.stringify({id,status:'deleted',private:['private-original-detail']}),200,'before');
 },db=>db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=?").run(groupId)),before=s.db.serialize();
 for(const mode of ['inspect','retry']){const r=await s.pair(mode==='inspect'?body:{...body,confirm:true,recovery_token:'0'.repeat(64)},mode);expect(r.statusCode).toBe(200);expect(r.body).not.toContain('private-original-detail');}
 expect(s.db.serialize()).toEqual(before);s.tables();
});
it('checks current owner before matching receipts, including removed votes',async()=>{
 const body={requestKey:key,method:'PUT',path:'/api/time-polls/'+id+'/votes',data:{base_revision:1,choices:[]}},s=await setup(db=>{
  db.exec("UPDATE time_polls SET status='deleted'");db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('bob',key,originalRequestSignature(body.method,body.path,body.data),JSON.stringify({id,status:'deleted'}),200,'before');
 });const before=s.db.serialize();const r=await s.pair(body,'inspect',s.headers('bob'));expect(r.statusCode).toBe(403);expect(s.db.serialize()).toEqual(before);s.tables();
});
it.each(['inspect','retry'])('keeps the music gate before malformed %s inputs',async mode=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp)),before=s.db.serialize();
 const r=await s.pair({},mode);expect(r.statusCode).toBe(403);expect(r.json().code).toBe('MUSIC_ACCESS_REQUIRED');expect(s.db.serialize()).toEqual(before);s.tables();
});
it('keeps receipt validation and decoding order for malformed original states',async()=>{
 for(const raw of ['{','null','[]','{"id":"foreign","time_poll":true}','{"id":"original-poll"}']){
  const body={requestKey:key,method:'PATCH',path:'/api/time-polls/'+id,data:{action:'unsupported',base_revision:1}},s=await setup(db=>db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',key,originalRequestSignature(body.method,body.path,body.data),raw,200,'before')),before=s.db.serialize();
  const r=await s.pair(body);expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
 }
});
it('keeps original login, scope, origin, CSRF and unsupported path failures',async()=>{
 const s=await setup();for(const h of [{},{...s.headers(),origin:'https://foreign.invalid'},{...s.headers(),'x-csrf-token':'invalid'},{...s.headers(),'x-account-scope':s.headers('bob')['x-account-scope']},s.headers('bob')])await s.pair(s.input('close'),'inspect',h);
 const r=await s.pair({...s.input(),path:'/api/time-polls/foreign/votes'});expect(r.statusCode).toBe(404);s.tables();
});
it('fences updated current counts, account names and policies',async()=>{
 for(const sql of ["UPDATE users SET nickname='新稱呼' WHERE id='alice'","UPDATE time_polls SET vote_revision=vote_revision+1","UPDATE bot_settings SET config_json='{\"enabled\":false}'"]){
  const s=await setup(),body=s.finalize(),p=await s.pair(body);expect(p.statusCode,p.body).toBe(200);s.old.exec(sql);s.db.exec(sql);const before=s.db.serialize();const r=await s.pair({...body,confirm:true,recovery_token:p.json().recovery_token},'retry');expect(r.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);s.tables();
 }
});
it.each(['group_request_results','group_request_result_scopes','group_poll_operations'])('rolls back all business work when required %s insertion is ignored',async table=>{
 const s=await setup(),body=s.finalize(),p=await s.pair(body);expect(p.statusCode,p.body).toBe(200);s.db.exec('CREATE TRIGGER ignore_required BEFORE INSERT ON '+table+' BEGIN SELECT RAISE(IGNORE); END');const before=s.db.serialize();const r=await s.request({...body,confirm:true,recovery_token:p.json().recovery_token});expect(r.statusCode).toBeGreaterThanOrEqual(400);expect(s.db.serialize()).toEqual(before);
});
it('preserves optional bot failures while requiring business, notifications and receipts',async()=>{
 const s=await setup();for(const db of [s.old,s.db])db.exec("CREATE TRIGGER reject_jobs BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'unit failure'); END");await s.complete(s.finalize());
});
it('cannot redirect original recovery through a header, foreign poll or foreign policy',async()=>{
 let foreign='';const s=await setup(undefined,db=>{
  foreign=provisionGroup(db,{name:'隔離群',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;
  db.prepare("INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,'music_access_required',0,1,?)").run(foreign,stamp);
  const row={...(db.prepare('SELECT * FROM time_polls WHERE group_id=? AND id=?').get(groupId,id) as Record<string,unknown>),group_id:foreign,id:'foreign-poll'};
  db.prepare('INSERT INTO time_polls('+Object.keys(row).map(k=>'"'+k+'"').join(',')+') VALUES('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));
 });const before=s.db.serialize(),r=await s.pair({...s.input(),path:'/api/time-polls/foreign-poll/votes'},'inspect',{...s.headers(),'x-group-id':foreign});expect(r.statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
 const foreignBefore=s.db.prepare('SELECT * FROM time_polls WHERE group_id=?').all(foreign);await s.complete(s.input('close'),{...s.headers(),'x-group-id':foreign});expect(s.db.prepare('SELECT * FROM time_polls WHERE group_id=?').all(foreign)).toEqual(foreignBefore);
});
