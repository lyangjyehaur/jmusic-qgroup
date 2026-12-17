import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,updateGroupNickname} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {fixture} from '../testsupport/fixture';
import {nicknameFixture} from '../testsupport/nickname-fixture';
import {accountScope,hash} from './security';

const cleanup:(()=>Promise<void>)[]=[],origin='https://rebuild.example',groupId='g_'+'a'.repeat(32),time=new Date('2026-12-11T00:00:00.000Z');
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const tables=['users','events','attendees','roster_parties','finance_entries','settlements','bot_settings','bot_outbox','event_audit','account_audit','music_profiles','music_profile_fields','music_field_history','request_results'];
async function setup(profile:'none'|'same'|'different'='none',legacyReceipt=false){
 const old=openDatabase(':memory:');fixture(old);nicknameFixture(old);
 if(profile!=='none'){
  old.prepare("INSERT INTO music_profiles(id,user_id,revision,updated_at,erased_at) VALUES('offline-nickname-profile','alice',3,'before',NULL)").run();
  old.prepare('INSERT INTO music_profile_fields VALUES(?,?,?,?,?,?,?,?)').run('offline-nickname-profile',profile==='same'?'小青':'成分原名稱','保留留言',123,'female',1,7,'before');
 }
 const reference=createApp({db:old,origin,csrfSecret:'offline:nickname',now:()=>time,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false});await reference.ready();
 const viewer=(await reference.inject({url:'/api/v2/session',headers:{cookie:'kanban_session=fixture-alice'}})).json(),key=randomUUID();
 const headers={'cookie':'kanban_session=fixture-alice','x-account-scope':accountScope('alice'),origin,'x-csrf-token':viewer.csrf,'idempotency-key':key};
 if(legacyReceipt)expect((await reference.inject({method:'PUT',url:'/api/v2/me/profile',headers,payload:{nickname:'切換前稱呼',revision:0}})).statusCode).toBe(200);
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'offline-original-nickname',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const {app}=createGroupRehearsalApp({db,origin,csrfSecret:'offline:nickname',now:()=>time,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false});await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 // Match pre-test session reads before comparing headers and rate limits.
 await app.inject({url:'/api/v2/session',headers:{cookie:'kanban_session=fixture-alice'}});
 if(legacyReceipt)await reference.inject({url:'/api/v2/session',headers:{cookie:'kanban_session=fixture-alice'}});
 function projection(database:typeof db,table:string){
  const fields=(old.pragma('table_info('+table+')') as {name:string}[]).map(row=>'"'+row.name+'"').join(',');
  const grouped=(database.pragma('table_info('+table+')') as {name:string}[]).some(row=>row.name==='group_id');
  return database.prepare('SELECT '+fields+' FROM '+table+(grouped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(grouped?[groupId]:[]));
 }
 const compare=()=>{for(const table of tables)expect(projection(db,table),table).toEqual(projection(old,table));};
 const read=async()=>{const expected=await reference.inject({url:'/api/v2/me/profile',headers}),actual=await app.inject({url:'/api/v2/me/profile',headers});expect(actual.rawPayload).toEqual(expected.rawPayload);return actual.json() as {nickname:string;revision:number};};
 async function pair(input={nickname:'更新稱呼',revision:0},extra:Record<string,string>={},url='/api/v2/me/profile'){
  const request={method:'PUT' as const,url,headers:{...headers,...extra},payload:input,remoteAddress:'127.0.0.8'},expected=await reference.inject(request),actual=await app.inject(request);
  expect(actual.statusCode,actual.body).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
  for(const name of ['content-type','content-length','x-ratelimit-limit','x-ratelimit-remaining'])expect(actual.headers[name]).toEqual(expected.headers[name]);compare();return actual;
 }
 return {old,db,app,reference,headers,key,pair,read,compare,projection};
}
it.each(['none','same','different'] as const)('preserves original nickname, exact roster/music history, bot states, no-op and newer-name receipt replay: %s',async profile=>{
 const s=await setup(profile),initial=await s.read(),one=await s.pair(initial);
 expect(one.statusCode).toBe(200);expect(one.json().revision).toBe(profile==='different'?1:0);
 const changed=await s.pair({nickname:'更新稱呼',revision:one.json().revision},{'idempotency-key':randomUUID()});expect(changed.statusCode).toBe(200);
 expect((await s.pair(initial)).json()).toEqual(one.json());expect((await s.read()).nickname).toBe('更新稱呼');
 expect(s.db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupId,'karaoke')).toEqual({revision:0});
 expect((await s.pair({nickname:'衝突內容',revision:0})).statusCode).toBe(409);
 expect((await s.pair(initial,{'idempotency-key':randomUUID()})).json().code).toBe('PROFILE_CHANGED');
});
it('adopts a frozen original receipt without changing its bytes/time or replaying the write over a newer name',async()=>{
 const s=await setup('different',true),before=s.old.prepare('SELECT * FROM request_results WHERE user_id=? AND request_key=?').get('alice',s.key);
 const current=await s.read();expect((await s.pair({nickname:'切換後稱呼',revision:current.revision},{'idempotency-key':randomUUID()})).statusCode).toBe(200);
 // The original receipt predates the candidate's limiter; account for that
 // single real baseline request on a separate comparison address below.
 const opts={method:'PUT' as const,url:'/api/v2/me/profile',headers:s.headers,payload:{nickname:'切換前稱呼',revision:0},remoteAddress:'127.0.0.9'};
 const expected=await s.reference.inject(opts),actual=await s.app.inject(opts);expect(actual.statusCode).toBe(200);expect(actual.rawPayload).toEqual(expected.rawPayload);expect(actual.headers).toMatchObject({'x-ratelimit-remaining':expected.headers['x-ratelimit-remaining']});
 expect(s.db.prepare('SELECT * FROM request_results WHERE user_id=? AND request_key=?').get('alice',s.key)).toEqual(before);s.compare();expect((await s.read()).nickname).toBe('切換後稱呼');
});
it.each(['event_audit','account_audit','music_field_history','group_member_profile_history','group_request_results','group_request_result_scopes'])('rolls back all required nickname/music/roster/bot/receipt changes when %s fails',async table=>{
 const s=await setup('different'),candidateTables=[...tables,'group_member_profiles','group_member_profile_history','group_request_results','group_request_result_scopes'];
 const before=candidateTables.map(name=>s.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all());
 s.db.exec("CREATE TRIGGER reject_original_nickname BEFORE INSERT ON "+table+" BEGIN SELECT RAISE(ABORT,'isolated required write failure'); END");
 const response=await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers:s.headers,payload:{nickname:'更新稱呼',revision:0}});expect(response.statusCode).toBe(500);
 expect(candidateTables.map(name=>s.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all())).toEqual(before);
});
it('retains optional bot hook failures and original skipped pending/sending work without new delivery',async()=>{
 const s=await setup();
 for(const database of [s.old,s.db])database.prepare("UPDATE bot_settings SET config_json='malformed'").run();
 expect((await s.pair()).statusCode).toBe(200);
 for(const database of [s.old,s.db])database.prepare('UPDATE bot_settings SET config_json=?').run('{"enabled":true}');
 const current=await s.read();expect((await s.pair({nickname:'再次更新',revision:current.revision},{'idempotency-key':randomUUID()})).statusCode).toBe(200);
 expect(s.db.prepare("SELECT DISTINCT status FROM bot_outbox WHERE group_id=? AND event_id='draft' AND channel='group' ORDER BY status").all(groupId)).toEqual([{status:'failed'},{status:'sent'},{status:'skipped'}]);
});
it('keeps other group nickname unchanged when original writes carry foreign selectors',async()=>{
 const s=await setup('different'),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',time).id,context=requireGroupMember(s.db,other,'alice');
 updateGroupNickname(s.db,context,{nickname:'其他群稱呼',revision:1},time);
 const before=s.db.prepare('SELECT * FROM group_member_profiles WHERE group_id=?').all(other);
 expect((await s.pair(undefined,{'x-group-id':other,'x-group-scope':'foreign'},'/api/v2/me/profile?groupId='+other)).statusCode).toBe(200);
 expect(s.db.prepare('SELECT * FROM group_member_profiles WHERE group_id=?').all(other)).toEqual(before);
});
it.each(['anonymous','scope','csrf','origin','key'])('retains original write authority/parsing refusal: %s',async kind=>{
 const s=await setup(),extra:Record<string,string>=kind==='anonymous'?{cookie:''}:kind==='scope'?{'x-account-scope':'wrong'}:kind==='csrf'?{'x-csrf-token':'wrong'}:kind==='origin'?{origin:'https://other.example'}:{'idempotency-key':'invalid'};
 expect((await s.pair(undefined,extra)).statusCode).toBeGreaterThanOrEqual(400);
});
it.each(['paired-bytes','paired-time','scope','legacy-time','legacy-scope','legacy-paired-scope'] as const)('rejects corrupted receipt authority without reapplying the nickname: %s',async kind=>{
 const legacy=kind.startsWith('legacy-'),s=await setup('different',legacy),input=legacy?{nickname:'切換前稱呼',revision:0}:{nickname:'更新稱呼',revision:0};
 if(!legacy)expect((await s.pair(input)).statusCode).toBe(200);
 if(kind==='legacy-paired-scope')expect((await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers:s.headers,payload:input})).statusCode).toBe(200);
 if(kind==='paired-bytes')s.db.prepare('UPDATE group_request_results SET response_json=? WHERE group_id=? AND user_id=? AND request_key=?').run('{"nickname":"wrong","revision":1}',groupId,'alice',s.key);
 if(kind==='paired-time')s.db.prepare('UPDATE group_request_results SET created_at=? WHERE group_id=? AND user_id=? AND request_key=?').run('corrupted-time',groupId,'alice',s.key);
 if(kind==='scope'||kind==='legacy-paired-scope')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='unresolved',group_id=NULL WHERE user_id=? AND request_key=?").run('alice',s.key);
 if(kind==='legacy-scope')s.db.prepare("UPDATE group_request_result_scopes SET scope_kind='account',group_id=NULL WHERE user_id=? AND request_key=?").run('alice',s.key);
 if(kind==='legacy-time')s.db.prepare('UPDATE request_results SET created_at=? WHERE user_id=? AND request_key=?').run('corrupted-time','alice',s.key);
 const before=s.db.serialize(),response=await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers:s.headers,payload:input,remoteAddress:'127.0.0.10'});
 expect(response.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
});
it('refuses an accepted receipt after a session switch or original membership revocation without writing',async()=>{
 const s=await setup();expect((await s.pair()).statusCode).toBe(200);
 s.db.prepare("UPDATE browser_sessions SET user_id='bob' WHERE token_hash=?").run(hash('fixture-alice'));
 let before=s.db.serialize();let response=await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers:s.headers,payload:{nickname:'更新稱呼',revision:0}});
 expect(response.statusCode).toBe(409);expect(s.db.serialize()).toEqual(before);
 s.db.prepare("UPDATE browser_sessions SET user_id='alice' WHERE token_hash=?").run(hash('fixture-alice'));
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupId);
 before=s.db.serialize();response=await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers:s.headers,payload:{nickname:'更新稱呼',revision:0}});
 expect(response.statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
});
it.each(['ABORT','IGNORE'] as const)('rolls back legacy pairing when its required scope update is rejected with %s',async rejection=>{
 const s=await setup('different',true),action=rejection==='ABORT'?"RAISE(ABORT,'isolated required scope failure')":'RAISE(IGNORE)';
 s.db.exec('CREATE TRIGGER reject_original_adoption BEFORE UPDATE ON group_request_result_scopes BEGIN SELECT '+action+'; END');
 const before=s.db.serialize(),response=await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers:s.headers,payload:{nickname:'切換前稱呼',revision:0},remoteAddress:'127.0.0.11'});
 expect(response.statusCode).toBe(rejection==='ABORT'?500:409);expect(s.db.serialize()).toEqual(before);
});
