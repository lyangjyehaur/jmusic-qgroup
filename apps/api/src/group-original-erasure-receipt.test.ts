import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {afterEach,expect,it} from 'vitest';
import type {FastifyRequest} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createApp} from './app';
import {hash,accountScope,createSecurity} from './security';
import {createOriginalAdministrationBinding,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalErasureReceipt} from './group-original-erasure-receipt';
import {retainMigratedOriginalErasureReceipts} from '../../../packages/database/src/group-original-erasure-receipt-source';
import {readVerifiedGroupErasureJournal,type GroupStoredIntent} from './group-erasure-journal';
import type {ErasureIntent} from './erasure-journal';

const groupId='g_'+'a'.repeat(32),origin='https://receipt.original.invalid',time=new Date('2026-12-11T00:00:00Z'),csrf='offline-receipt-csrf',rescue='offline-receipt-rescue',secret='ab'.repeat(32);
const proofBody=(proof:{requestId:string;secret:string})=>({requestId:proof.requestId,secret:proof.secret});
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const old=openDatabase(':memory:');fixture(old);
 old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'offline:unit')").run();
 old.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run('charlie',hash('fixture-charlie'),'第三位',time.toISOString());
 old.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-charlie'),'charlie',time.toISOString());
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('receipt-visitor'),new Date(time.getTime()+86400000).toISOString(),time.toISOString());
 old.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash('receipt-rescue'),hash(rescue),new Date(time.getTime()+3600000).toISOString(),time.toISOString());
 for(const [id,user] of [['m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','alice'],['m_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','bob'],['m_cccccccccccccccccccccccccccccccc','charlie'],['m_dddddddddddddddddddddddddddddddd',null]])old.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,3,?)').run(id,user,time.toISOString());
 old.prepare("INSERT INTO music_selections VALUES('m_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','main-0',3,0)").run();
 const entries:ErasureIntent[]=[],options={origin,now:()=>time,csrfSecret:csrf,adminCredentialHash:()=>hash(rescue),pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const reference=createApp({...options,db:old,erasureJournal:{read:()=>structuredClone(entries),append(entry){entries.push(structuredClone(entry));}}});await reference.ready();
 const browser=(id:string|null='alice',credential=false)=>{const token=id?'fixture-'+id:'receipt-visitor',tokenHash=hash(token),scope=id?accountScope(id):hash('kanban-visitor-v1:'+tokenHash),device=id?{kind:'member' as const,id,nickname:'',tokenHash,scope}:{kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session='+token+(credential?'; kanban_admin=receipt-rescue':''),'x-account-scope':scope,origin,'x-csrf-token':createSecurity(old,origin,()=>time,csrf).csrf(device)};};
 const proofs:{requestId:string;secret:string;target:string}[]=[];
 for(const [user,target] of [['alice','music'],['bob','account'],['charlie','both']] as const){
  const h=browser(user),summary=(await reference.inject({url:'/api/v2/me/privacy',headers:h})).json(),requestId=randomUUID();
  const r=await reference.inject({method:'POST',url:'/api/v2/me/privacy/erase',headers:h,payload:{target,profileId:summary.profile.id,profileRevision:summary.profile.revision,requestId,secret,confirm:true}});expect(r.statusCode,r.body).toBe(200);proofs.push({requestId,secret,target});
 }
 const base=browser(),access=(await reference.inject({url:'/api/v2/admin/session',headers:base})).json(),headers={...base,'x-admin-csrf':access.adminCsrf};
 for(const path of ['/api/v2/admin/music/m_dddddddddddddddddddddddddddddddd/erase','/api/v2/admin/music-reset']){
  const preview=(await reference.inject({url:path,headers})).json(),requestId=randomUUID(),r=await reference.inject({method:'POST',url:path,headers,payload:{revision:preview.revision,requestId,secret,confirm:path.endsWith('reset')?'RESET':'DELETE'}});expect(r.statusCode,r.body).toBe(200);proofs.push({requestId,secret,target:'admin_music'});
 }
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'offline-original-receipts',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const current:GroupStoredIntent[]=structuredClone(entries),journal={read:()=>structuredClone(current),append:(entry:any)=>current.push(structuredClone(entry))};
 const app=createGroupRehearsalApp({...options,db,erasureJournal:journal}).app;await app.ready();cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const tables=(old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='rebuild_schema' ORDER BY name").all() as {name:string}[]).map(r=>r.name),columns=new Map(tables.map(t=>[t,(old.pragma('table_info('+t+')') as {name:string}[]).map(r=>'"'+r.name+'"').join(',')]));
 const project=(database:DB)=>tables.map(table=>{const scoped=(database.pragma('table_info('+table+')') as {name:string}[]).some(r=>r.name==='group_id');return database.prepare('SELECT '+columns.get(table)+' FROM '+table+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(scoped?[groupId]:[]));});
 async function pair(url:string,payload:object,h:Record<string,string>={},address='127.0.0.25'){
  const input={url,method:'POST' as const,headers:h,payload,remoteAddress:address},a=await reference.inject(input),b=await app.inject(input);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);for(const field of ['content-type','content-length','cache-control','x-ratelimit-limit','x-ratelimit-remaining'])expect(b.headers[field],field).toEqual(a.headers[field]);expect(project(db)).toEqual(project(old));return b;
 }
 return {db,old,app,reference,proofs,browser,headers,pair,project,journal};
}
it('preserves every V1 target receipt after login revocation and both V2 administration commands',async()=>{
 const s=await setup();expect(s.db.prepare('SELECT count(*) n FROM group_original_erasure_receipt_sources').get()).toEqual({n:5});
 for(const proof of s.proofs){
  const path=proof.target==='admin_music'?'/api/v2/admin/music-erasure/receipt':'/api/v2/privacy/receipt';
  expect((await s.pair(path,proofBody(proof),proof.target==='admin_music'?s.headers:{})).statusCode).toBe(200);
  expect((await s.pair(path,proofBody(proof),proof.target==='admin_music'?s.headers:{})).statusCode).toBe(200);
 }
 readVerifiedGroupErasureJournal(s.db,s.journal);
});
it('requires only the original receipt secret for member results, including missing or stale browser credentials',async()=>{
 const s=await setup(),proof=s.proofs[1]!;
 const cases:Record<string,string>[]=[{},s.browser(null),s.browser('bob'),{...s.browser(),'x-account-scope':'wrong','x-csrf-token':'wrong',origin:'https://other.invalid'},{cookie:'invalid','x-group-id':'foreign','x-group-scope':'foreign'}];for(const h of cases)expect((await s.pair('/api/v2/privacy/receipt',proofBody(proof),h)).statusCode).toBe(200);
});
it.each(['scope','csrf','admin-csrf','origin','closed','visitor','cookie'] as const)('preserves administration authority before proof parsing: %s',async kind=>{
 const s=await setup(),h=kind==='closed'?s.browser('bob'):kind==='visitor'?s.browser(null):kind==='cookie'?{...s.headers,cookie:''}:kind==='scope'?{...s.headers,'x-account-scope':'wrong'}:kind==='csrf'?{...s.headers,'x-csrf-token':'wrong'}:kind==='admin-csrf'?{...s.headers,'x-admin-csrf':'wrong'}:{...s.headers,origin:'https://other.invalid'};
 const r=await s.pair('/api/v2/admin/music-erasure/receipt',{},h);expect(r.statusCode).toBeGreaterThanOrEqual(400);
});
it('preserves rescue authority without acquiring group membership',async()=>{
 const s=await setup(),h=s.browser(null,true),access=(await s.reference.inject({url:'/api/v2/admin/session',headers:h})).json();
 for(const proof of s.proofs.slice(3))expect((await s.pair('/api/v2/admin/music-erasure/receipt',proofBody(proof),{...h,'x-admin-csrf':access.adminCsrf})).statusCode).toBe(200);
});
it.each(['/api/v2/privacy/receipt','/api/v2/admin/music-erasure/receipt'])('retains malformed proof, unknown result and wrong-secret errors: %s',async path=>{
 const s=await setup(),h=path.includes('/admin/')?s.headers:{},proof=s.proofs[path.includes('/admin/')?3:0]!;
 for(const payload of [{},{requestId:'invalid',secret},{requestId:proof.requestId,secret:'invalid'},{requestId:randomUUID(),secret},{requestId:proof.requestId,secret:'cd'.repeat(32)}])expect((await s.pair(path,payload,h)).statusCode).toBeGreaterThanOrEqual(400);
 expect((await s.pair(path,{...proofBody(proof),ignored:true},h)).statusCode).toBe(400);
});
it('retains target separation and exact not-found messages',async()=>{
 const s=await setup();expect((await s.pair('/api/v2/privacy/receipt',proofBody(s.proofs[3]!))).statusCode).toBe(404);expect((await s.pair('/api/v2/admin/music-erasure/receipt',proofBody(s.proofs[0]!),s.headers)).statusCode).toBe(404);
});
it('retains the member receipt limit of 20 and the administrator global limit of 180',async()=>{
 const s=await setup();for(const [path,proof,h,limit,address] of [['/api/v2/privacy/receipt',s.proofs[0],{},20,'127.0.0.26'],['/api/v2/admin/music-erasure/receipt',s.proofs[3],s.headers,180,'127.0.0.27']] as const){
  for(let i=0;i<=limit;i++){const r=await s.pair(path,proofBody(proof!),h,address);expect(r.statusCode).toBe(i===limit?429:200);}
 }
});
it('never exposes new-group receipts through an original endpoint or adopts them after migration',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'另一群',adminUserIds:['alice']},'offline:unit',time).id;
 const proof=s.proofs[0]!;expect((await s.app.inject({method:'POST',url:'/api/v2/privacy/receipt?groupId='+other,headers:{'x-group-id':other,'x-group-scope':'foreign'},payload:proofBody(proof)})).rawPayload).toEqual((await s.reference.inject({method:'POST',url:'/api/v2/privacy/receipt?groupId='+other,payload:proofBody(proof)})).rawPayload);
 const requestId=randomUUID();s.db.prepare('INSERT INTO privacy_receipts VALUES(?,?,?,?)').run(requestId,hash(secret),'a'.repeat(64),JSON.stringify({requestId,target:'music',status:'completed'}));
 const r=await s.app.inject({method:'POST',url:'/api/v2/privacy/receipt',payload:{requestId,secret}});expect(r.statusCode,r.body).toBe(404);
 expect(()=>retainMigratedOriginalErasureReceipts(s.db,{sourceId:'offline-original-receipts',groupId,sourceDigest:'a'.repeat(64)})).toThrow('offline source migration');
});
it.each(['identity_digest','result_json','signature','secret_hash','marker','receipt'] as const)('fails closed on damaged original receipt evidence: %s',async field=>{
 const s=await setup(),proof=s.proofs[0]!;
 if(field==='identity_digest'){s.db.exec('DROP TRIGGER group_original_erasure_receipt_sources_no_update');s.db.prepare('UPDATE group_original_erasure_receipt_sources SET identity_digest=? WHERE request_id=?').run('f'.repeat(64),proof.requestId);}
 else if(field==='marker')s.db.prepare('DELETE FROM erasure_applied WHERE request_id=?').run(proof.requestId);
 else if(field==='receipt')s.db.prepare('DELETE FROM privacy_receipts WHERE request_id=?').run(proof.requestId);
 else s.db.prepare('UPDATE privacy_receipts SET '+field+'=? WHERE request_id=?').run(field==='result_json'?JSON.stringify({requestId:proof.requestId,target:'music',status:'shared_review'}):'f'.repeat(64),proof.requestId);
 const before=s.db.serialize(),r=await s.app.inject({method:'POST',url:'/api/v2/privacy/receipt',payload:proofBody(proof)});expect(r.statusCode,r.body).toBe(503);expect(r.body).not.toContain(proof.requestId);expect(s.db.serialize()).toEqual(before);
});
it('requires an authentic private binding and preserves receipt provenance as append-only',async()=>{
 const s=await setup(),proof=s.proofs[0]!,request={} as FastifyRequest,binding=createOriginalAdministrationBinding(s.db,()=>{});await binding.onRequest(request);
 for(const sql of ['DELETE FROM group_original_erasure_receipt_sources','UPDATE group_original_erasure_receipt_sources SET identity_digest=identity_digest'])expect(()=>s.db.exec(sql)).toThrow('append-only');
 expect(()=>s.db.prepare('INSERT OR REPLACE INTO group_original_erasure_receipt_sources SELECT request_id,source_id,group_id,identity_digest FROM group_original_erasure_receipt_sources WHERE request_id=?').run(proof.requestId)).toThrow('replacement');
 expect(()=>originalErasureReceipt(s.db,{} as OriginalAdministrationBinding,request,proof.requestId,secret)).toThrow('binding');
 expect(()=>originalErasureReceipt(s.db,binding,{} as FastifyRequest,proof.requestId,secret)).toThrow('bound request');
 expect(()=>originalErasureReceipt(s.old,binding,request,proof.requestId,secret)).toThrow('binding');
});
it('refuses orphan source receipts and rolls the migration back',async()=>{
 const s=await setup(),copy=new Database(s.old.serialize());copy.pragma('foreign_keys=ON');const requestId=randomUUID();copy.prepare('INSERT INTO privacy_receipts VALUES(?,?,?,?)').run(requestId,hash(secret),'a'.repeat(64),JSON.stringify({requestId,target:'music',status:'completed'}));
 const before=copy.serialize();expect(()=>migrateGroupIsolation(copy,{sourceId:'offline-orphan',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time)).toThrow('no applied marker');expect(copy.serialize()).toEqual(before);copy.close();
});
