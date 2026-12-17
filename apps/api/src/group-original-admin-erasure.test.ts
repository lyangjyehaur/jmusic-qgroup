import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createApp} from './app';
import {hash,accountScope,createSecurity} from './security';
import {createGroupMusicPrivacy} from './group-music-erasure';
import {readVerifiedGroupErasureJournal,decodeGroupErasureJournal,type GroupStoredIntent,type GroupCurrentIntent} from './group-erasure-journal';
import {OriginalAdminMusicErasureIntent} from './group-original-admin-erasure-intent';
import type {ErasureIntent} from './erasure-journal';

const groupId='g_'+'a'.repeat(32),origin='https://admin-erasure.original.invalid',time=new Date('2026-12-11T00:00:00Z'),csrf='offline-admin-erasure-csrf',rescue='offline-admin-erasure-rescue',secret='ab'.repeat(32);
const profile='m_'+'a'.repeat(32),otherProfile='m_'+'b'.repeat(32),unlinked='m_'+'c'.repeat(32),path='/api/v2/admin/music/'+profile+'/erase';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const old=openDatabase(':memory:');fixture(old);old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'offline:unit')").run();
 for(const [id,user] of [[profile,'alice'],[otherProfile,'bob'],[unlinked,null]])old.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,3,?)').run(id,user,time.toISOString());
 old.prepare("INSERT INTO music_selections VALUES(?,'main-0',3,0)").run(profile);
 old.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash('admin-erasure-rescue'),hash(rescue),new Date(time.getTime()+3600000).toISOString(),time.toISOString());
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('admin-erasure-visitor'),new Date(time.getTime()+86400000).toISOString(),time.toISOString());
 const entries:ErasureIntent[]=[],options={origin,now:()=>time,csrfSecret:csrf,adminCredentialHash:()=>hash(rescue),pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const originalJournal={read:()=>structuredClone(entries),append:(entry:ErasureIntent)=>entries.push(structuredClone(entry))};
 const reference=createApp({...options,db:old,erasureJournal:originalJournal});await reference.ready();
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'offline-admin-erasure',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const current:GroupStoredIntent[]=[],journal={read:()=>structuredClone(current),append:(entry:GroupCurrentIntent)=>{current.push(structuredClone(entry));}},rehearsal=createGroupRehearsalApp({...options,db,erasureJournal:journal}),app=rehearsal.app;await app.ready();
 cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(id:string|null='alice',credential=false)=>{const token=id?'fixture-'+id:'admin-erasure-visitor',tokenHash=hash(token),scope=id?accountScope(id):hash('kanban-visitor-v1:'+tokenHash),device=id?{kind:'member' as const,id,nickname:'',tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+token+(credential?'; kanban_admin=admin-erasure-rescue':''),'x-account-scope':scope,origin,'x-csrf-token':createSecurity(old,origin,()=>time,csrf).csrf(device)};};
 const headers=async(id:string|null='alice',credential=false)=>{const h=browser(id,credential),access=(await reference.inject({url:'/api/v2/admin/session',headers:h})).json();return {...h,...(access.adminCsrf?{'x-admin-csrf':access.adminCsrf}:{})};};
 const tables=(old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]).map(r=>r.name),columns=new Map(tables.map(t=>[t,(old.pragma('table_info('+t+')') as {name:string}[]).map(r=>'"'+r.name+'"').join(',')]));
 const project=(database:DB)=>tables.map(table=>{const scoped=(database.pragma('table_info('+table+')') as {name:string}[]).some(r=>r.name==='group_id');return {table,rows:database.prepare('SELECT '+columns.get(table)+' FROM '+table+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(scoped?[groupId]:[]))};});
 async function pair(url:string,payload:object,h:Record<string,string>,address='127.0.0.45'){
  const input={url,method:'POST' as const,headers:h,payload,remoteAddress:address},a=await reference.inject(input),b=await app.inject(input);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);for(const field of ['content-type','content-length','cache-control','x-ratelimit-limit','x-ratelimit-remaining'])expect(b.headers[field],field).toEqual(a.headers[field]);expect(project(db)).toEqual(project(old));return b;
 }
 const input=async(url=path)=>{const h=await headers(),preview=(await reference.inject({url,headers:h})).json();return {revision:preview.revision,requestId:randomUUID(),secret,confirm:url.endsWith('reset')?'RESET':'DELETE'};};
 return {db,old,app,reference,headers,input,pair,project,journal,current,entries,privacy:rehearsal.services.privacy};
}
it.each([path,'/api/v2/admin/music-reset'])('preserves V2 success, all original table effects, receipt and replay: %s',async url=>{
 const s=await setup(),h=await s.headers(),input=await s.input(url);expect((await s.pair(url,input,h)).statusCode).toBe(200);
 const before=s.project(s.db);expect(s.current).toHaveLength(1);expect(s.current[0]).toMatchObject({version:6,groupId,requestId:input.requestId});
 expect((await s.pair(url,input,h)).statusCode).toBe(200);expect(s.project(s.db)).toEqual(before);expect(s.current).toHaveLength(1);
 expect((await s.pair('/api/v2/admin/music-erasure/receipt',{requestId:input.requestId,secret},h)).statusCode).toBe(200);
 expect((await s.pair('/api/v2/privacy/receipt',{requestId:input.requestId,secret},{})).statusCode).toBe(404);
 readVerifiedGroupErasureJournal(s.db,s.journal);createGroupMusicPrivacy(s.db,s.journal);expect(s.project(s.db)).toEqual(before);
});
it('keeps rescue credential authority without group membership',async()=>{
 const s=await setup(),input=await s.input();expect((await s.pair(path,input,await s.headers(null,true))).statusCode).toBe(200);readVerifiedGroupErasureJournal(s.db,s.journal);
});
it.each(['body','confirm','revision','missing','scope','csrf','admin-csrf','origin','member','visitor'] as const)('keeps original validation and refusal order: %s',async kind=>{
 const s=await setup(),h=await s.headers(kind==='member'?'bob':kind==='visitor'?null:'alice'),input=await s.input();
 const payload=kind==='body'?{...input,extra:true}:kind==='confirm'?{...input,confirm:'RESET'}:kind==='revision'?{...input,revision:'a'.repeat(64)}:input;
 const headers=kind==='scope'?{...h,'x-account-scope':'wrong'}:kind==='csrf'?{...h,'x-csrf-token':'wrong'}:kind==='admin-csrf'?{...h,'x-admin-csrf':'wrong'}:kind==='origin'?{...h,origin:'https://other.invalid'}:h;
 expect((await s.pair(kind==='missing'?'/api/v2/admin/music/m_'+'f'.repeat(32)+'/erase':path,payload,headers)).statusCode).toBeGreaterThanOrEqual(400);expect(s.current).toHaveLength(0);
});
it('retains conflict-before-stale and per-route six-per-minute limits',async()=>{
 const s=await setup(),h=await s.headers(),input=await s.input();expect((await s.pair(path,input,h)).statusCode).toBe(200);
 expect((await s.pair(path,{...input,secret:'cd'.repeat(32)},h)).statusCode).toBe(409);
 for(let i=2;i<7;i++)expect((await s.pair(path,input,h)).statusCode).toBe(i===6?429:200);expect(s.current).toHaveLength(1);
});
it('revokes the original global save receipt and preserves its identity',async()=>{
 const s=await setup();
 for(const db of [s.old,s.db]){
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice','original-save','a'.repeat(64),'{}',200,time.toISOString());
  if(db===s.db)db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,'alice','original-save','a'.repeat(64),'{}',200,time.toISOString());
  db.prepare('INSERT INTO music_profile_receipts '+(db===s.db?'(group_id,profile_id,user_id,request_key)':'(profile_id,user_id,request_key)')+' VALUES('+ (db===s.db?'?,?,?,?':'?,?,?')+')').run(...(db===s.db?[groupId]:[]),profile,'alice','original-save');
 }
 s.db.prepare("INSERT INTO group_request_result_scopes VALUES('alice','original-save','group',?)").run(groupId);
 expect((await s.pair(path,await s.input(),await s.headers())).statusCode).toBe(200);
 expect(s.db.prepare("SELECT response_status,response_json FROM request_results WHERE request_key='original-save'").get()).toEqual({response_status:410,response_json:JSON.stringify({code:'PROFILE_ERASED',message:'這份成分已刪除，原保存操作不會重建資料'})});
});
it('isolates same-account music, drafts, identity and reset history in another group',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id;
 s.db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,0,?)').run(other,'m_'+'d'.repeat(32),'alice',time.toISOString());
 s.db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(other,'foreign-entry','外群詞條','main');
 s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'trend',0,'[]')").run(other);
 s.db.prepare("INSERT INTO music_legacy_identity(group_id,table_name,row_number,payload_json) VALUES(?,'sessions',100,?)").run(other,JSON.stringify({qq:'foreign-key'}));
 const tables=['music_profiles','music_entries','music_documents','music_legacy_identity','group_memberships'],snapshot=()=>tables.map(t=>s.db.prepare('SELECT * FROM '+t+' WHERE group_id=? ORDER BY rowid').all(other)),before=snapshot();
 expect((await s.pair('/api/v2/admin/music-reset',await s.input('/api/v2/admin/music-reset'),{...await s.headers(),'x-group-id':other,'x-group-scope':'foreign'})).statusCode).toBe(200);expect(snapshot()).toEqual(before);readVerifiedGroupErasureJournal(s.db,s.journal);
});
it('rolls database effects back after durable append and replays once at restart',async()=>{
 const s=await setup(),input=await s.input(),h=await s.headers(),before=s.project(s.db);
 s.db.exec("CREATE TRIGGER offline_erasure_failure BEFORE INSERT ON privacy_receipts BEGIN SELECT RAISE(ABORT,'offline erasure failure'); END");
 const r=await s.app.inject({method:'POST',url:path,headers:h,payload:input});expect(r.statusCode).toBe(500);expect(s.project(s.db)).toEqual(before);expect(s.current).toHaveLength(1);
 s.db.exec('DROP TRIGGER offline_erasure_failure');const p=createGroupMusicPrivacy(s.db,s.journal);p.guard();readVerifiedGroupErasureJournal(s.db,s.journal);
 const expected=await s.reference.inject({method:'POST',url:path,headers:h,payload:input});expect(expected.statusCode,expected.body).toBe(200);expect(s.project(s.db)).toEqual(s.project(s.old));
 const after=s.project(s.db);createGroupMusicPrivacy(s.db,s.journal);expect(s.project(s.db)).toEqual(after);expect(s.db.prepare('SELECT count(*) n FROM music_catalog_actions').get()).toEqual({n:1});
});
it('fails closed after append failure and never authorizes unscoped source replay',async()=>{
 const s=await setup(),input=await s.input();s.journal.append=()=>{throw Error('offline append failed');};
 expect((await s.app.inject({method:'POST',url:path,headers:await s.headers(),payload:input})).statusCode).toBe(500);expect(s.current).toHaveLength(0);expect(()=>s.privacy.guard()).toThrow('資料刪除仍待恢復');
 const raw:ErasureIntent={version:2,kind:'admin_music',command:'delete_profile',actorRef:'account:alice',profiles:[{id:profile,userId:'alice'}],entries:[],requestId:input.requestId,secretHash:hash(secret),signature:'a'.repeat(64),createdAt:time.toISOString()};
 expect(()=>createGroupMusicPrivacy(s.db,{read:()=>[raw],append(){}})).toThrow('offline source reconciliation');
});
it.each(['signature','source','resource','receipt','proof'] as const)('rejects signed-intent, namespace or receipt damage: %s',async kind=>{
 const s=await setup(),input=await s.input();expect((await s.pair(path,input,await s.headers())).statusCode).toBe(200);
 const entry=OriginalAdminMusicErasureIntent.parse(s.current[0]);
 if(kind==='signature')s.current[0]={...entry,journalSignature:'f'.repeat(64)};
 else if(kind==='source')s.current[0]={...entry,sourceId:'other-source'};
 else if(kind==='resource')s.current[0]={...entry,profiles:[{id:otherProfile,userId:'bob'}]};
 else if(kind==='receipt')s.db.prepare('UPDATE privacy_receipts SET result_json=? WHERE request_id=?').run('{}',input.requestId);
 else{s.db.exec('DROP TRIGGER group_original_erasure_receipt_sources_no_update');s.db.prepare('UPDATE group_original_erasure_receipt_sources SET identity_digest=?').run('f'.repeat(64));}
 expect(()=>readVerifiedGroupErasureJournal(s.db,s.journal)).toThrow();
 if(['signature','source','resource'].includes(kind))expect(()=>createGroupMusicPrivacy(s.db,s.journal)).toThrow();
 expect(()=>decodeGroupErasureJournal(JSON.stringify({...entry,journalSignature:undefined})+'\n')).toThrow('Unsigned');
});
