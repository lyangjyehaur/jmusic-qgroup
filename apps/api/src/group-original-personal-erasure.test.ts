import crypto,{randomUUID} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import Database from 'better-sqlite3';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,installActivityPlans,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createApp} from './app';
import {hash,accountScope,createSecurity} from './security';
import {createGroupMusicPrivacy} from './group-music-erasure';
import {readVerifiedGroupErasureJournal,decodeGroupErasureJournal,type GroupStoredIntent,type GroupCurrentIntent} from './group-erasure-journal';
import {OriginalPersonalErasureIntent} from './group-original-personal-erasure-intent';
import type {ErasureIntent} from './erasure-journal';

const groupId='g_'+'a'.repeat(32),origin='https://personal-erasure.original.invalid',time=new Date('2026-12-11T00:00:00Z'),csrf='offline-personal-erasure-csrf',secret='ab'.repeat(32);
const profile='m_'+'a'.repeat(32),otherProfile='m_'+'b'.repeat(32),path='/api/v2/me/privacy/erase';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(emptyBob=false){
 const old=openDatabase(':memory:');fixture(old);old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'offline:unit')").run();
 old.prepare("UPDATE events SET lifecycle='ended',archived_at=? WHERE owner_id='alice'").run(time.toISOString());
 for(const [id,user] of [[profile,'alice'],[otherProfile,'bob']])if(!emptyBob||user!=='bob')old.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,3,?)').run(id,user,time.toISOString());
 old.prepare("INSERT INTO music_selections VALUES(?,'main-0',3,0)").run(profile);
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('personal-erasure-visitor'),new Date(time.getTime()+86400000).toISOString(),time.toISOString());
 const entries:ErasureIntent[]=[],options={origin,now:()=>time,csrfSecret:csrf,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const originalJournal={read:()=>structuredClone(entries),append:(entry:ErasureIntent)=>entries.push(structuredClone(entry))};
 const reference=createApp({...options,db:old,erasureJournal:originalJournal});await reference.ready();
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'offline-personal-erasure',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const current:GroupStoredIntent[]=[],journal={read:()=>structuredClone(current),append:(entry:GroupCurrentIntent)=>{current.push(structuredClone(entry));}},rehearsal=createGroupRehearsalApp({...options,db,erasureJournal:journal}),app=rehearsal.app;await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(id:string|null='alice')=>{const token=id?'fixture-'+id:'personal-erasure-visitor',tokenHash=hash(token),scope=id?accountScope(id):hash('kanban-visitor-v1:'+tokenHash),device=id?{kind:'member' as const,id,nickname:'',tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+token,'x-account-scope':scope,origin,'x-csrf-token':createSecurity(old,origin,()=>time,csrf).csrf(device)};};
 const tables=(old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]).map(r=>r.name),columns=new Map(tables.map(t=>[t,(old.pragma('table_info('+t+')') as {name:string}[]).map(r=>'"'+r.name+'"').join(',')]));
 const project=(database:DB)=>tables.map(table=>{const scoped=(database.pragma('table_info('+table+')') as {name:string}[]).some(r=>r.name==='group_id');return {table,rows:database.prepare('SELECT '+columns.get(table)+' FROM '+table+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(scoped?[groupId]:[]))};});
 async function pair(url:string,payload:object,h:Record<string,string>,address='127.0.0.55'){
  const originalRandom=crypto.randomBytes;crypto.randomBytes=((size:number)=>Buffer.alloc(size,0xc9)) as typeof crypto.randomBytes;syncBuiltinESMExports();
  try{const input={url,method:'POST' as const,headers:h,payload,remoteAddress:address},a=await reference.inject(input),b=await app.inject(input);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);for(const field of ['content-type','content-length','cache-control','x-ratelimit-limit','x-ratelimit-remaining'])expect(b.headers[field],field).toEqual(a.headers[field]);expect(project(db)).toEqual(project(old));return b;}
  finally{crypto.randomBytes=originalRandom;syncBuiltinESMExports();}
 }
 const input=(target:'music'|'account'|'both'='music',id='alice')=>({target,profileId:id==='alice'?profile:otherProfile,profileRevision:3,requestId:randomUUID(),secret,confirm:true});
 return {db,old,app,reference,headers,input,pair,project,journal,current,entries,privacy:rehearsal.services.privacy};
}
it.each(['music','account','both'] as const)('preserves original V1 %s result, all table effects, receipt and restart',async target=>{
 const s=await setup(),h=s.headers(),input=s.input(target);expect((await s.pair(path,input,h)).statusCode).toBe(200);
 expect(s.current).toHaveLength(1);expect(s.current[0]).toMatchObject({version:7,groupId,requestId:input.requestId,target});
 expect((await s.pair('/api/v2/privacy/receipt',{requestId:input.requestId,secret},{})).statusCode).toBe(200);
 const before=s.project(s.db);expect((await s.pair(path,input,h)).statusCode).toBe(target==='music'?200:401);expect(s.current).toHaveLength(1);expect(s.project(s.db)).toEqual(before);
 readVerifiedGroupErasureJournal(s.db,s.journal);createGroupMusicPrivacy(s.db,s.journal);expect(s.project(s.db)).toEqual(before);
 expect(s.db.prepare('SELECT count(*) n FROM music_catalog_actions').get()).toEqual({n:0});
 if(target!=='music'){
  expect(s.db.prepare('SELECT id FROM privacy_requests WHERE user_id=?').get('alice')).toEqual({id:input.requestId});
  expect(s.db.prepare("SELECT before_value,after_value,revision,actor_ref FROM admin_role_history WHERE user_id='alice'").get()).toEqual({before_value:1,after_value:0,revision:2,actor_ref:'account_closure'});
 }
});
it.each(['body','confirm','revision','scope','csrf','origin','visitor'] as const)('preserves original parsing and authority order: %s',async kind=>{
 const s=await setup(),h=s.headers(kind==='visitor'?null:'alice'),input=s.input();
 const payload=kind==='body'?{...input,extra:true}:kind==='confirm'?{...input,confirm:false}:kind==='revision'?{...input,profileRevision:4}:input;
 const headers=kind==='scope'?{...h,'x-account-scope':'wrong'}:kind==='csrf'?{...h,'x-csrf-token':'wrong'}:kind==='origin'?{...h,origin:'https://other.invalid'}:h;
 expect((await s.pair(path,payload,headers)).statusCode).toBeGreaterThanOrEqual(400);expect(s.current).toHaveLength(0);
});
it.each(['music','account','both'] as const)('keeps original no-profile behavior for %s',async target=>{
 const s=await setup(true),input={...s.input(target,'bob'),profileId:null,profileRevision:0};
 expect((await s.pair(path,input,s.headers('bob'))).statusCode).toBe(target==='account'?200:409);
 if(target==='account')readVerifiedGroupErasureJournal(s.db,s.journal);else expect(s.current).toHaveLength(0);
});
it('keeps receipt-before-stale, conflict-before-profile and six-per-minute limit',async()=>{
 const s=await setup(),h=s.headers(),input=s.input();expect((await s.pair(path,input,h)).statusCode).toBe(200);
 expect((await s.pair(path,{...input,secret:'cd'.repeat(32)},h)).statusCode).toBe(409);
 for(let i=2;i<7;i++)expect((await s.pair(path,input,h)).statusCode).toBe(i===6?429:200);expect(s.current).toHaveLength(1);
});
it('keeps original active-work refusal without accepting a journal intent',async()=>{
 const s=await setup();for(const db of [s.old,s.db])db.prepare("UPDATE events SET lifecycle='scheduled',archived_at=NULL WHERE id='listen'").run();
 expect((await s.pair(path,s.input('account'),s.headers())).statusCode).toBe(409);expect(s.current).toHaveLength(0);
});
it('isolates personal music deletion from the same owner in another group',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id;
 s.db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,0,?)').run(other,'m_'+'c'.repeat(32),'alice',time.toISOString());
 s.db.prepare("INSERT INTO music_legacy_identity(group_id,table_name,row_number,payload_json) VALUES(?,'sessions',100,?)").run(other,JSON.stringify({qq:'foreign-key'}));
 const snapshot=()=>['music_profiles','music_legacy_identity','group_memberships'].map(t=>s.db.prepare('SELECT * FROM '+t+' WHERE group_id=? ORDER BY rowid').all(other)),before=snapshot();
 expect((await s.pair(path,s.input(),{...s.headers(),'x-group-id':other,'x-group-scope':'foreign'})).statusCode).toBe(200);expect(snapshot()).toEqual(before);readVerifiedGroupErasureJournal(s.db,s.journal);
});
it.each(['account','both'] as const)('blocks %s closure for own active work in a disabled foreign group',async target=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id;
 s.db.prepare("INSERT INTO time_polls(group_id,id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,status,created_at) VALUES(?,'foreign-poll','alice','Poll','其他','','','Asia/Taipei',2,0,0,'','2099-01-01','open',?)").run(other,time.toISOString());
 // A revoked membership/disabled group cannot hide owned global work.
 s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(other);
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(other);
 const before=s.db.serialize(),r=await s.app.inject({method:'POST',url:path,headers:s.headers(),payload:s.input(target)});
 expect(r.statusCode,r.body).toBe(409);expect(r.json().code).toBe('ACTIVE_POLLS');expect(s.db.serialize()).toEqual(before);expect(s.current).toHaveLength(0);
});
it.each(['account','both'] as const)('blocks %s closure for a foreign active event',async target=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id;
 const row=s.db.prepare("SELECT * FROM events WHERE id='listen'").get() as Record<string,unknown>;
 const changed={...row,group_id:other,id:'foreign-event',lifecycle:'scheduled',archived_at:null},names=Object.keys(changed);
 s.db.prepare('INSERT INTO events('+names.join(',')+') VALUES('+names.map(()=>'?').join(',')+')').run(...Object.values(changed));
 const before=s.db.serialize(),r=await s.app.inject({method:'POST',url:path,headers:s.headers(),payload:s.input(target)});
 expect(r.statusCode,r.body).toBe(409);expect(r.json().code).toBe('ACTIVE_EVENTS');expect(s.db.serialize()).toEqual(before);expect(s.current).toHaveLength(0);
});
it.each(['profile','link','override','profile-and-link'] as const)('preserves foreign current owner evidence when only a stale prelink belongs to the closing account: %s',async kind=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id,p='m_'+'c'.repeat(32),key='foreign-reassigned';
 const owner=kind==='profile'||kind==='profile-and-link'?'bob':null;
 s.db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,0,?)').run(other,p,owner,time.toISOString());
 s.db.prepare("INSERT INTO music_legacy_profiles VALUES(?,?,?,'Peer profile',1,'peer-pin','peer-contact','{}','[]','oauth')").run(other,p,key);
 const add=(table:string,n:number,payload:object)=>s.db.prepare('INSERT INTO music_legacy_identity VALUES(?,?,?,?)').run(other,table,n,JSON.stringify(payload));
 add('prelinks',101,{qq:key,user_id:'alice',created:1});
 if(kind==='link'||kind==='profile-and-link')add('links',102,{qq:key,user_id:'bob',created:2});
 if(kind==='override')add('link_overrides',103,{qq:key,user_id:'bob',revision:2,updated:2});
 add('sessions',104,{qq:key,token_hash:'peer-session',expires:9999999999});
 add('entry_intents',105,{qq:key,token_hash:'peer-intent',target_user_id:'bob',payload:'peer-draft'});
 add('entry_intents',106,{qq:key,token_hash:'old-intent',target_user_id:'alice',payload:'old-draft'});
 add('native_profiles',107,{qq:key,payload:JSON.stringify({boardUserId:'bob',private:'peer-data'})});
 s.db.prepare("INSERT INTO group_music_profile_sources(group_id,profile_id,legacy_key,map_target_id,map_payload_digest) VALUES(?,?,?,?,?)").run(other,p,key,p,hash('peer-source'));
 s.db.prepare("INSERT INTO migration_map VALUES('music','profile',?,?,'',?,'preserved')").run(key,p,hash('peer-source'));
 const peer=()=>({profile:s.db.prepare('SELECT * FROM music_profiles WHERE group_id=? AND id=?').get(other,p),legacy:s.db.prepare('SELECT * FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(other,p),identity:s.db.prepare("SELECT * FROM music_legacy_identity WHERE group_id=? AND NOT(table_name='prelinks' OR (table_name='entry_intents' AND json_extract(payload_json,'$.target_user_id')='alice')) ORDER BY rowid").all(other),map:s.db.prepare("SELECT * FROM migration_map WHERE source='music' AND entity_type='profile' AND source_id=?").get(key)}),before=peer();
 const r=await s.app.inject({method:'POST',url:path,headers:s.headers(),payload:s.input('account')});
 expect(r.statusCode,r.body).toBe(200);expect(peer()).toEqual(before);
 expect(s.db.prepare("SELECT * FROM music_legacy_identity WHERE group_id=? AND (table_name='prelinks' OR (table_name='entry_intents' AND json_extract(payload_json,'$.target_user_id')='alice'))").all(other)).toEqual([]);
 readVerifiedGroupErasureJournal(s.db,s.journal);createGroupMusicPrivacy(s.db,s.journal);expect(peer()).toEqual(before);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('rolls back after durable append and recovers the original account closure once',async()=>{
 const s=await setup(),input=s.input('both'),h=s.headers(),before=s.project(s.db);
 s.db.exec("CREATE TRIGGER offline_personal_failure BEFORE INSERT ON privacy_receipts BEGIN SELECT RAISE(ABORT,'offline personal failure'); END");
 expect((await s.app.inject({method:'POST',url:path,headers:h,payload:input})).statusCode).toBe(500);expect(s.project(s.db)).toEqual(before);expect(s.current).toHaveLength(1);
 s.db.exec('DROP TRIGGER offline_personal_failure');
 const originalRandom=crypto.randomBytes;crypto.randomBytes=((size:number)=>Buffer.alloc(size,0xc9)) as typeof crypto.randomBytes;syncBuiltinESMExports();
 try{const expected=await s.reference.inject({method:'POST',url:path,headers:h,payload:input});expect(expected.statusCode,expected.body).toBe(200);createGroupMusicPrivacy(s.db,s.journal);expect(s.project(s.db)).toEqual(s.project(s.old));}
 finally{crypto.randomBytes=originalRandom;syncBuiltinESMExports();}
 readVerifiedGroupErasureJournal(s.db,s.journal);const after=s.project(s.db);createGroupMusicPrivacy(s.db,s.journal);expect(s.project(s.db)).toEqual(after);
});
it('fails closed after journal append failure',async()=>{
 const s=await setup(),before=s.project(s.db);s.journal.append=()=>{throw Error('offline personal append failed');};
 expect((await s.app.inject({method:'POST',url:path,headers:s.headers(),payload:s.input()})).statusCode).toBe(500);expect(s.current).toHaveLength(0);expect(s.project(s.db)).toEqual(before);expect(()=>s.privacy.guard()).toThrow('資料刪除仍待恢復');
});
it.each(['signature','source','resource','receipt','proof'] as const)('rejects original personal signed provenance damage: %s',async kind=>{
 const s=await setup(),input=s.input();expect((await s.pair(path,input,s.headers())).statusCode).toBe(200);
 const entry=OriginalPersonalErasureIntent.parse(s.current[0]);
 if(kind==='signature')s.current[0]={...entry,journalSignature:'f'.repeat(64)};
 else if(kind==='source')s.current[0]={...entry,sourceId:'foreign-source'};
 else if(kind==='resource')s.current[0]={...entry,profileId:otherProfile};
 else if(kind==='receipt')s.db.prepare('UPDATE privacy_receipts SET result_json=? WHERE request_id=?').run('{}',input.requestId);
 else{s.db.exec('DROP TRIGGER group_original_erasure_receipt_sources_no_update');s.db.prepare('UPDATE group_original_erasure_receipt_sources SET identity_digest=?').run('f'.repeat(64));}
 expect(()=>readVerifiedGroupErasureJournal(s.db,s.journal)).toThrow();expect(()=>createGroupMusicPrivacy(s.db,s.journal)).toThrow();
 expect(()=>decodeGroupErasureJournal(JSON.stringify({...entry,journalSignature:undefined})+'\n')).toThrow('Unsigned');
});

it('erases survey replies through the original account entry and preserves the closed shared survey',async()=>{
 const s=await setup();installActivityPlans(s.db);
 s.db.prepare("INSERT INTO activity_plans(group_id,id,owner_id,current_json,created_at) VALUES(?,'survey','alice','{}',?)").run(groupId,time.toISOString());
 s.db.prepare("INSERT INTO activity_plan_answers VALUES(?,'survey','interest','alice',1,'[0]',?)").run(groupId,time.toISOString());
 const input=s.input('account');const r=await s.app.inject({method:'POST',url:path,headers:s.headers(),payload:input});
 expect(r.statusCode,r.body).toBe(200);expect(r.json().status).toBe('shared_review');
 expect(s.db.prepare('SELECT * FROM activity_plan_answers').all()).toEqual([]);
 expect(s.db.prepare('SELECT closed_at,revision FROM activity_plans').get()).toEqual({closed_at:time.toISOString(),revision:2});
 s.privacy.guard();readVerifiedGroupErasureJournal(s.db,s.journal);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
