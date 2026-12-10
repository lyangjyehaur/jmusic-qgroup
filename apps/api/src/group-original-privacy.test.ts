import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,musicRetirementDigest,type DB} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {fixture} from '../testsupport/fixture';
import {hash,accountScope,createSecurity} from './security';
import {originalPrivacyRequests} from './group-original-privacy';
import {accountPrivacyScope} from './group-account-erasure';
import {readVerifiedGroupErasureJournal} from './group-erasure-journal';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import type {FastifyRequest} from 'fastify';
import {retainOriginalPrivacyRequest} from '../../../packages/database/src/group-original-privacy-source';
const groupId='g_'+'a'.repeat(32),origin='https://privacy.original.invalid',time=new Date('2026-12-11T00:00:00Z'),secret='offline-original-privacy',rescueKey='offline-original-privacy-rescue';
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(before?:(old:DB,app:ReturnType<typeof createApp>,headers:Record<string,string>,ids:string[])=>Promise<void>){
 const old=openDatabase(':memory:');fixture(old);old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'offline:unit')").run();
 old.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run('charlie',hash('fixture-charlie'),'第三位',time.toISOString());old.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-charlie'),'charlie',time.toISOString());
 old.prepare("UPDATE events SET owner_id='bob' WHERE id='past'").run();
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('privacy-visitor'),new Date(time.getTime()+86400000).toISOString(),time.toISOString());old.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash('privacy-retained-rescue'),hash(rescueKey),new Date(time.getTime()+3600000).toISOString(),time.toISOString());
 for(const [id,user] of [['m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','alice'],['m_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','bob'],['m_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',null],['m_ffffffffffffffffffffffffffffffff',null]])old.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,3,?)').run(id,user,time.toISOString());
 old.prepare("INSERT INTO music_selections VALUES('m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','main-0',3,0)").run();
 const retiredAt=time.toISOString(),item={version:1 as const,kind:'legacy_reset_removed' as const,profileId:'m_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',legacyKey:'10009',retiredAt,originalProfileSha256:'a'.repeat(64),occurrences:[{sequence:1,memberSha256:'b'.repeat(64),authorityRecordSha256:'c'.repeat(64),completionSha256:'d'.repeat(64)}]},manifest={version:1 as const,kind:'forward_reset_member_retirement' as const,sourcePins:{fixture:'e'.repeat(64)},retiredAt,profiles:[item]},runSha256=musicRetirementDigest(manifest);
 old.prepare("INSERT INTO music_documents VALUES('profile_retirement',0,?)").run(JSON.stringify({...item,runSha256}));
 old.prepare('INSERT INTO migration_runs VALUES(?,?,?,?)').run(runSha256,JSON.stringify(manifest),'{}',retiredAt);
 old.prepare("INSERT INTO migration_map VALUES('music','shouts','old-deleted','gone',?,?,'deleted')").run('a'.repeat(64),'b'.repeat(64));
 const oldEntries:any[]=[],newEntries:any[]=[],baseOptions={origin,now:()=>time,csrfSecret:secret,adminCredentialHash:()=>hash(rescueKey),pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const reference=createApp({...baseOptions,db:old,erasureJournal:{read:()=>structuredClone(oldEntries),append(entry){oldEntries.push(structuredClone(entry));}}});await reference.ready();
 const browser=(id:string|null='alice',rescue=false)=>{const token=id?'fixture-'+id:'privacy-visitor',tokenHash=hash(token),scope=id?accountScope(id):hash('kanban-visitor-v1:'+tokenHash),device=id?{kind:'member' as const,id,nickname:'',tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+token+(rescue?'; kanban_admin=privacy-retained-rescue':''),'x-account-scope':scope,origin,'x-csrf-token':createSecurity(old,origin,()=>time,secret).csrf(device)};};
 const ids:string[]=[];
 for(const id of ['bob','charlie']){const h=browser(id),p=(await reference.inject({url:'/api/v2/me/privacy',headers:h})).json(),requestId=randomUUID(),response=await reference.inject({method:'POST',url:'/api/v2/me/privacy/erase',headers:h,payload:{target:'account',profileId:p.profile?.id??null,profileRevision:p.profile?.revision??0,requestId,secret:'ab'.repeat(32),confirm:true}});expect(response.statusCode,response.body).toBe(200);ids.push(requestId);}
 const h=browser(),admin=(await reference.inject({url:'/api/v2/admin/session',headers:h})).json(),headers={...h,'x-admin-csrf':admin.adminCsrf};await before?.(old,reference,headers,ids);
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'offline-original-privacy',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);newEntries.push(...structuredClone(oldEntries));
 const app=createGroupRehearsalApp({...baseOptions,db,erasureJournal:{read:()=>structuredClone(newEntries),append(entry){newEntries.push(structuredClone(entry));}}}).app;await app.ready();cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const tables=(old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]).map(r=>r.name),columns=new Map(tables.map(t=>[t,(old.pragma('table_info('+t+')') as {name:string}[]).map(r=>'"'+r.name+'"').join(',')]));
 const project=(database:DB)=>tables.map(table=>{const scoped=(database.pragma('table_info('+table+')') as {name:string}[]).some(r=>r.name==='group_id');return database.prepare('SELECT '+columns.get(table)+' FROM '+table+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(scoped?[groupId]:[]));});
 async function pair(url:string,h:Record<string,string>=browser(),input?:object,key:string=randomUUID(),method:'GET'|'HEAD'|'POST'='GET'){
  const options={url,headers:{...h,...(input?{'idempotency-key':key}:{})},method,remoteAddress:'127.0.0.22',...(input?{payload:input}:{})},a=await reference.inject(options),b=await app.inject(options);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);for(const field of ['content-type','content-length','cache-control','x-ratelimit-limit','x-ratelimit-remaining'])expect(b.headers[field],field).toEqual(a.headers[field]);expect(project(db)).toEqual(project(old));return b;
 }
 return {db,old,app,reference,browser,headers,ids,pair,project,journal:{read:()=>structuredClone(newEntries),append:(entry:any)=>newEntries.push(structuredClone(entry))}};
}
it('retains original member summary, ignored selectors, HEAD and member refusal order',async()=>{
 const s=await setup();expect((await s.pair('/api/v2/me/privacy')).json()).toMatchObject({profile:{id:'m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'},activeEvents:4,activePolls:0});
 for(const path of ['/api/v2/me/privacy?ignored=1','/api/v2/me/privacy?groupId=foreign'])expect((await s.pair(path)).statusCode).toBe(200);
 await s.pair('/api/v2/me/privacy',s.browser(),undefined,randomUUID(),'HEAD');
 for(const h of [s.browser(null),s.browser('bob'),{...s.browser(),'x-account-scope':'wrong'},{...s.browser(),cookie:''}])expect((await s.pair('/api/v2/me/privacy',h)).statusCode).toBeGreaterThanOrEqual(400);
});
it('retains closed source accounts, exact shared-record revision, ordering, pagination and HEAD',async()=>{
 const s=await setup(),list=(await s.pair('/api/v2/admin/privacy')).json();expect(list.total).toBe(2);expect(list.requests.map((r:any)=>r.userId).sort()).toEqual(['bob','charlie']);
 expect(s.db.prepare('SELECT COUNT(*) n FROM group_memberships WHERE user_id IN (?,?)').get('bob','charlie')).toEqual({n:0});expect(s.db.prepare('SELECT COUNT(*) n FROM group_original_privacy_sources').get()).toEqual({n:2});
 for(const id of s.ids)expect((await s.pair('/api/v2/admin/privacy/'+id+'?ignored=1')).statusCode).toBe(200);
 await s.pair('/api/v2/admin/privacy',s.browser(),undefined,randomUUID(),'HEAD');await s.pair('/api/v2/admin/privacy?offset=1');expect((await s.pair('/api/v2/admin/privacy?unknown=1')).statusCode).toBe(400);
});
it('preserves original review mutation, required receipt, changed live-count revision and replay before stale checks',async()=>{
 const s=await setup(),id=s.ids[0]!,entry=(await s.pair('/api/v2/admin/privacy/'+id)).json(),input={note:'  原審核  ',revision:entry.revision,confirm:true},key=randomUUID();expect((await s.pair('/api/v2/admin/privacy/'+id+'/review',s.headers,input,key,'POST')).statusCode).toBe(200);
 expect((await s.pair('/api/v2/admin/privacy/'+id+'/review',s.headers,input,key,'POST')).statusCode).toBe(200);expect((await s.pair('/api/v2/admin/privacy/'+id+'/review',s.headers,{...input,note:'另一份'},key,'POST')).statusCode).toBe(409);
 expect((await s.pair('/api/v2/admin/privacy/'+id+'/review',s.headers,input,randomUUID(),'POST')).statusCode).toBe(409);
 const fresh=(await s.pair('/api/v2/admin/privacy/'+id)).json();for(const db of [s.old,s.db])db.prepare("UPDATE events SET owner_id='bob' WHERE id='deleted'").run();expect((await s.pair('/api/v2/admin/privacy/'+id+'/review',s.headers,{...input,revision:fresh.revision},randomUUID(),'POST')).statusCode).toBe(409);
});
it('adopts exact pre-cutover administrator and rescue review receipts without repeating changes',async()=>{
 const key=randomUUID();let input:object,id:string;
 const s=await setup(async(_old,app,headers,ids)=>{id=ids[0]!;const row=(await app.inject({url:'/api/v2/admin/privacy/'+id,headers})).json();input={note:'切換前審核',revision:row.revision,confirm:true};expect((await app.inject({method:'POST',url:'/api/v2/admin/privacy/'+id+'/review',headers:{...headers,'idempotency-key':key},payload:input})).statusCode).toBe(200);});
 expect((await s.pair('/api/v2/admin/privacy/'+id!+'/review',s.headers,input!,key,'POST')).statusCode).toBe(200);
 const h=s.browser(null,true),a=(await s.pair('/api/v2/admin/session',h)).json(),row=(await s.pair('/api/v2/admin/privacy/'+s.ids[1],h)).json();expect((await s.pair('/api/v2/admin/privacy/'+s.ids[1]+'/review',{...h,'x-admin-csrf':a.adminCsrf},{note:'救援審核',revision:row.revision,confirm:true},randomUUID(),'POST')).statusCode).toBe(200);
});
it.each(['scope','csrf','admin-csrf','origin','body','key'] as const)('retains original privacy review refusal ordering: %s',async kind=>{
 const s=await setup(),id=s.ids[0]!,row=(await s.pair('/api/v2/admin/privacy/'+id)).json(),patch=kind==='scope'?{'x-account-scope':'wrong'}:kind==='csrf'?{'x-csrf-token':'wrong'}:kind==='admin-csrf'?{'x-admin-csrf':'wrong'}:kind==='origin'?{origin:'https://other.invalid'}:{};
 expect((await s.pair('/api/v2/admin/privacy/'+id+'/review',{...s.headers,...patch},kind==='body'?{note:'錯誤'}:{note:'拒絕',revision:row.revision,confirm:true},kind==='key'?'invalid':randomUUID(),'POST')).statusCode).toBeGreaterThanOrEqual(400);
});
it('rolls original review and receipt back together on required insert failure',async()=>{
 const s=await setup(),id=s.ids[1]!,row=(await s.pair('/api/v2/admin/privacy/'+id)).json(),before=s.project(s.db);for(const db of [s.old,s.db])db.exec("CREATE TRIGGER reject_privacy_receipt BEFORE INSERT ON auth_requests BEGIN SELECT RAISE(ABORT,'offline required failure'); END");
 expect((await s.pair('/api/v2/admin/privacy/'+id+'/review',s.headers,{note:'失敗',revision:row.revision,confirm:true},randomUUID(),'POST')).statusCode).toBe(500);expect(s.project(s.db)).toEqual(before);
});
it('preserves exact administrative profiles, retired previews, whole-source revision and deleted map history',async()=>{
 const s=await setup();for(const id of ['m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','m_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','m_ffffffffffffffffffffffffffffffff'])expect((await s.pair('/api/v2/admin/music/'+id+'?ignored=1')).statusCode).toBe(200);
 expect((await s.pair('/api/v2/admin/music/m_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')).statusCode).toBe(404);
 for(const id of ['m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','m_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','m_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee','m_ffffffffffffffffffffffffffffffff'])expect((await s.pair('/api/v2/admin/music/'+id+'/erase')).statusCode).toBe(200);
 expect((await s.pair('/api/v2/admin/music-reset')).statusCode).toBe(200);expect((await s.pair('/api/v2/admin/music-reset?ignored=1')).statusCode).toBe(400);expect(s.app.hasRoute({method:'HEAD',url:'/api/v2/admin/music-reset'})).toBe(false);
 expect(s.db.prepare('SELECT COUNT(*) n FROM group_original_music_map_sources').get()).toEqual({n:1});
});
it('allows rescue reads while another group cannot change original previews or privacy counts',async()=>{
 const s=await setup(),h=s.browser(null,true);expect((await s.pair('/api/v2/admin/music/m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',h)).statusCode).toBe(200);expect((await s.pair('/api/v2/admin/music-reset',h)).statusCode).toBe(200);
 const before=(await s.app.inject({url:'/api/v2/admin/music-reset',headers:s.browser()})).rawPayload,privacyBefore=(await s.app.inject({url:'/api/v2/admin/privacy',headers:s.browser()})).rawPayload;
 const other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id;s.db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,'m_dddddddddddddddddddddddddddddddd','alice',99,?)").run(other,time.toISOString());s.db.prepare("INSERT INTO music_documents VALUES(?,'site_appearance',0,?)").run(other,JSON.stringify({title:'另一群'}));
 expect((await s.app.inject({url:'/api/v2/admin/music-reset?groupId='+other,headers:{...s.browser(),'x-group-id':other,'x-group-scope':'foreign'}})).statusCode).toBe(400);
 expect((await s.app.inject({url:'/api/v2/admin/music-reset',headers:{...s.browser(),'x-group-id':other,'x-group-scope':'foreign'}})).rawPayload).toEqual(before);expect((await s.app.inject({url:'/api/v2/admin/privacy',headers:s.browser()})).rawPayload).toEqual(privacyBefore);expect((await s.app.inject({url:'/api/v2/admin/music/m_dddddddddddddddddddddddddddddddd',headers:s.browser()})).statusCode).toBe(404);
});
it('never adopts a foreign-only privacy request or lets the original review hide retained foreign records',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id;
 s.db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run('foreign',hash('foreign'),'他群會員',time.toISOString());const foreignId=randomUUID();s.db.prepare('INSERT INTO privacy_requests VALUES(?,?,?,?,?,?)').run(foreignId,'foreign','completed',time.toISOString(),time.toISOString(),'他群私人備註');retainOriginalPrivacyRequest(s.db,foreignId);
 expect((await s.app.inject({url:'/api/v2/admin/privacy/'+foreignId,headers:s.browser()})).statusCode).toBe(404);expect(s.db.prepare('SELECT 1 FROM group_original_privacy_sources WHERE request_id=?').get(foreignId)).toBeUndefined();
 const id=s.ids[1]!;s.db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,status,created_at,lifecycle) VALUES(?,'foreign-event','charlie','他群','其他','私人',?,?,1,'他群活動','closed',?,'ended')").run(other,time.toISOString(),time.toISOString(),time.toISOString());
 const entry=(await s.app.inject({url:'/api/v2/admin/privacy/'+id,headers:s.browser()})).json();expect(entry.sharedRecords).toEqual({});const result=await s.app.inject({method:'POST',url:'/api/v2/admin/privacy/'+id+'/review',headers:{...s.headers,'idempotency-key':randomUUID()},payload:{note:'原群審核',revision:entry.revision,confirm:true}});expect(result.statusCode,result.body).toBe(200);expect(s.db.prepare('SELECT status FROM privacy_requests WHERE id=?').get(id)).toEqual({status:'shared_review'});
});
it('keeps privacy provenance append-only and requires a real private binding',async()=>{
 const s=await setup();for(const table of ['group_original_privacy_sources','group_original_music_map_sources']){expect(()=>s.db.prepare('DELETE FROM '+table).run()).toThrow('append-only');expect(()=>s.db.prepare('UPDATE '+table+' SET source_id=?').run('forged')).toThrow('append-only');}
 expect(()=>originalPrivacyRequests(s.db,{} as OriginalAdministrationBinding,{} as FastifyRequest,0)).toThrow('binding');
});

it('captures a new signed account closure in the original group exactly once after migration',async()=>{
 const s=await setup();s.db.prepare("UPDATE events SET lifecycle='ended' WHERE owner_id='alice'").run();
 const requestId=randomUUID(),response=await s.app.inject({method:'POST',url:'/api/v2/account/privacy/erase',headers:s.browser(),payload:{target:'account',revision:accountPrivacyScope(s.db,'alice').revision,requestId,secret:'cd'.repeat(32),confirm:true}});
 expect(response.statusCode,response.body).toBe(200);
 const id='account:'+requestId,row=s.db.prepare('SELECT * FROM group_original_privacy_sources WHERE request_id=?').get(id);expect(row).toMatchObject({user_id:'alice',group_id:groupId});
 expect(s.db.prepare("SELECT status FROM group_memberships WHERE group_id=? AND user_id='alice'").get(groupId)).toEqual({status:'left'});retainOriginalPrivacyRequest(s.db,id);expect(s.db.prepare('SELECT * FROM group_original_privacy_sources WHERE request_id=?').all(id)).toEqual([row]);
 const read=await s.app.inject({url:'/api/v2/admin/privacy/'+id,headers:s.browser(null,true)});expect(read.statusCode,read.body).toBe(200);expect(read.json().userId).toBe('alice');
});
it('rolls a closure request back when an ignored required provenance insert was not preserved',async()=>{
 const s=await setup(),id=randomUUID(),before=s.db.serialize();
 s.db.exec("CREATE TRIGGER ignore_original_privacy_source BEFORE INSERT ON group_original_privacy_sources BEGIN SELECT RAISE(IGNORE); END");
 const withTrigger=s.db.serialize();expect(()=>s.db.transaction(()=>{s.db.prepare('INSERT INTO privacy_requests VALUES(?,?,?,?,?,?)').run(id,'alice','completed',time.toISOString(),time.toISOString(),'local');retainOriginalPrivacyRequest(s.db,id);}).immediate()).toThrow('not preserved');
 expect(s.db.serialize()).toEqual(withTrigger);expect(s.db.prepare('SELECT 1 FROM privacy_requests WHERE id=?').get(id)).toBeUndefined();expect(before.length).toBeGreaterThan(0);
});
it('rejects corrupt immutable source proof before returning any original privacy records',async()=>{
 const s=await setup();s.db.exec('DROP TRIGGER group_original_privacy_sources_no_update');s.db.prepare('UPDATE group_original_privacy_sources SET identity_digest=? WHERE request_id=?').run('f'.repeat(64),s.ids[0]!);const before=s.db.serialize();
 for(const url of ['/api/v2/admin/privacy','/api/v2/admin/privacy/'+s.ids[1]]){const r=await s.app.inject({url,headers:s.browser()});expect(r.statusCode,r.body).toBe(500);expect(r.body).not.toContain('第三位');}expect(s.db.serialize()).toEqual(before);
});

it('reviews a current signed closure without rewriting its tombstone, receipt or ledger',async()=>{
 const s=await setup();s.db.prepare("UPDATE events SET lifecycle='ended' WHERE owner_id='alice'").run();const requestId=randomUUID(),r=await s.app.inject({method:'POST',url:'/api/v2/account/privacy/erase',headers:s.browser(),payload:{target:'account',revision:accountPrivacyScope(s.db,'alice').revision,requestId,secret:'cd'.repeat(32),confirm:true}});expect(r.statusCode,r.body).toBe(200);
 const id='account:'+requestId,h=s.browser(null,true),access=(await s.app.inject({url:'/api/v2/admin/session',headers:h})).json(),row=(await s.app.inject({url:'/api/v2/admin/privacy/'+id,headers:h})).json(),before=s.db.prepare('SELECT * FROM privacy_requests WHERE id=?').get(id),receipt=s.db.prepare('SELECT * FROM privacy_receipts WHERE request_id=?').get(id),ledger=s.journal.read(),key=randomUUID(),input={note:'  原審核新閉帳  ',revision:row.revision,confirm:true},options={method:'POST' as const,url:'/api/v2/admin/privacy/'+id+'/review',headers:{...h,'x-admin-csrf':access.adminCsrf,'idempotency-key':key},payload:input};
 for(const replay of [false,true]){const result=await s.app.inject(options);expect(result.statusCode,result.body).toBe(200);if(replay)expect(s.db.prepare('SELECT count(*) n FROM group_original_privacy_reviews WHERE request_id=?').get(id)).toEqual({n:1});}
 const after=(await s.app.inject({url:'/api/v2/admin/privacy/'+id,headers:h})).json();expect(after.note).toBe('原審核新閉帳');expect(after.revision).not.toBe(row.revision);expect(s.db.prepare('SELECT * FROM privacy_requests WHERE id=?').get(id)).toEqual(before);expect(s.db.prepare('SELECT * FROM privacy_receipts WHERE request_id=?').get(id)).toEqual(receipt);expect(s.journal.read()).toEqual(ledger);readVerifiedGroupErasureJournal(s.db,s.journal);
 const saved=s.db.prepare('SELECT * FROM group_original_privacy_reviews WHERE request_id=?').all(id);for(const sql of ['DELETE FROM group_original_privacy_reviews','UPDATE group_original_privacy_reviews SET note=note'])expect(()=>s.db.exec(sql)).toThrow('append-only');
 for(const table of ['group_original_privacy_reviews','auth_requests']){s.db.exec('CREATE TRIGGER fail_current_review BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'offline required review failure'); END");const failed=await s.app.inject({...options,headers:{...options.headers,'idempotency-key':randomUUID()},payload:{...input,revision:after.revision,note:'另一份'}});expect(failed.statusCode,failed.body).toBe(500);expect(s.db.prepare('SELECT * FROM group_original_privacy_reviews WHERE request_id=?').all(id)).toEqual(saved);expect(s.db.prepare('SELECT * FROM privacy_requests WHERE id=?').get(id)).toEqual(before);s.db.exec('DROP TRIGGER fail_current_review');readVerifiedGroupErasureJournal(s.db,s.journal);}
 expect(()=>s.db.prepare("UPDATE privacy_requests SET note='forged' WHERE id=?").run(id)).toThrow('immutable');
});
