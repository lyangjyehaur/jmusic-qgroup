import crypto,{randomUUID} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import sharp,{type Sharp} from 'sharp';
import Database from 'better-sqlite3';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,wallpaperDigest,provisionGroup,type DB} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {fixture} from '../testsupport/fixture';
import {testPNG} from '../testsupport/payment-fixture';
import {accountScope,hash,createSecurity} from './security';

const groupId='g_'+'a'.repeat(32),wallId='w_'+'b'.repeat(24),origin='https://appearance.original.invalid',time=new Date('2026-12-11T00:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const compared=['users','user_admin_roles','events','bot_outbox','music_documents','wallpaper_items','wallpaper_assets','wallpaper_config','appearance_actions','auth_requests'];
async function setup(before?: (db:DB,reference:ReturnType<typeof createApp>,headers:Record<string,string>)=>Promise<void>){
 const old=openDatabase(':memory:');fixture(old);old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'offline:unit')").run();
 const raw=testPNG(),digest=wallpaperDigest(raw);old.prepare('INSERT INTO wallpaper_assets VALUES(?,?,?,?)').run(digest,'image/png',raw,raw.length);old.prepare('INSERT INTO wallpaper_items VALUES(?,?,?,0,0,?)').run(wallId,'/walls/retained.png','停用但原公開連結',digest);
 let clock=time,credential=hash('offline-original-appearance-rescue');
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('original-appearance-visitor'),new Date(time.getTime()+86400000).toISOString(),time.toISOString());
 old.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash('retained-appearance-rescue'),credential,new Date(time.getTime()+3600000).toISOString(),time.toISOString());
 const options={origin,now:()=>clock,csrfSecret:'offline:original-appearance',adminCredentialHash:()=>credential,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false};
 const reference=createApp({...options,db:old});await reference.ready();
 const base={cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')};
 const viewer=(await reference.inject({url:'/api/v2/session',headers:base})).json();
 const admin=(await reference.inject({url:'/api/v2/admin/session',headers:base})).json();
 const headers={...base,origin,'x-csrf-token':viewer.csrf,'x-admin-csrf':admin.adminCsrf};
 await before?.(old,reference,headers);
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'offline-original-appearance',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const {app}=createGroupRehearsalApp({...options,db});await app.ready();cleanup.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 await app.inject({url:'/api/v2/session',headers:base});await app.inject({url:'/api/v2/admin/session',headers:base});
 const project=(database:DB,table:string)=>{const columns=(old.pragma('table_info('+table+')') as {name:string}[]).map(x=>'"'+x.name+'"').join(','),scoped=(database.pragma('table_info('+table+')') as {name:string}[]).some(x=>x.name==='group_id');return database.prepare('SELECT '+columns+' FROM '+table+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(scoped?[groupId]:[]));};
 const compare=()=>{for(const table of compared)expect(project(db,table),table).toEqual(project(old,table));};
 async function request(app:typeof reference,label:string,url:string,h:Record<string,string>,payload?:object,method:'GET'|'HEAD'|'POST'='GET'){
  const real=crypto.randomBytes;let counter=0;crypto.randomBytes=((size:number)=>{const b=crypto.createHash('sha256').update(label+':'+counter++).digest();return Buffer.concat(Array.from({length:Math.ceil(size/b.length)},()=>b)).subarray(0,size);}) as typeof crypto.randomBytes;syncBuiltinESMExports();
  try{return await app.inject({url,method,headers:h,...(payload===undefined?{}:{payload}),remoteAddress:'127.0.0.12'});}finally{crypto.randomBytes=real;syncBuiltinESMExports();}
 }
 async function pair(label:string,url='/api/v2/admin/appearance',h:Record<string,string>=base,payload?:object,method:'GET'|'HEAD'|'POST'='GET'){
  const expected=await request(reference,label,url,h,payload,method),actual=await request(app,label,url,h,payload,method);
  expect(actual.statusCode,actual.body).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
  for(const name of ['content-type','content-length','cache-control','etag','x-content-type-options','x-ratelimit-limit','x-ratelimit-remaining'])expect(actual.headers[name],name).toEqual(expected.headers[name]);compare();return actual;
 }
 const read=async()=>{const response=await pair('read');expect(response.statusCode).toBe(200);return response.json();};
 const send=async(input:object,key:string=randomUUID(),patch:Record<string,string>={})=>pair('write:'+key,'/api/v2/admin/appearance',{...headers,'idempotency-key':key,...patch},input,'POST');
 const visitor=()=>{const tokenHash=hash('original-appearance-visitor'),scope=hash('kanban-visitor-v1:'+tokenHash),device={kind:'visitor' as const,tokenHash,scope};return {cookie:'kanban_session=original-appearance-visitor; kanban_admin=retained-appearance-rescue','x-account-scope':scope,origin,'x-csrf-token':createSecurity(old,origin,()=>clock,'offline:original-appearance').csrf(device)};};
 return {old,db,app,reference,headers,base,raw,digest,pair,read,send,compare,project,visitor,rotate:()=>{credential=hash('offline-original-appearance-rotated');},expire:()=>{clock=new Date(time.getTime()+3600000);}};
}
it('retains exact original manifest revision, empty-query validation, HEAD, cache and disabled-image reads',async()=>{
 const s=await setup();await s.read();
 expect((await s.pair('public','/api/v2/appearance',{})).json().items).toEqual([]);
 for(const url of ['/api/v2/appearance?extra=1','/api/v2/admin/appearance?extra=1'])expect((await s.pair(url,url)).statusCode).toBe(400);
 const url='/api/v2/appearance/walls/'+wallId+'/image';
 for(const path of [url,url+'/'+s.digest,'/walls/retained.png','/music/walls/retained.png',url+'?groupId=foreign']){
  const image=await s.pair(path,path,{});expect(image.statusCode).toBe(200);expect(image.rawPayload).toEqual(s.raw);
 }
 await s.pair('head',url+'/'+s.digest,{},undefined,'HEAD');
 expect((await s.pair('bad-digest',url+'/'+'0'.repeat(64),{})).statusCode).toBe(404);
});
it('preserves every original command, no-op revision, shared assets, receipt replay and immutable audit IDs',async()=>{
 const s=await setup();let state=await s.read();
 const upload={command:'upload',confirm:true,revision:state.revision,name:'新增圖片',mime:'image/png',data:s.raw.toString('base64')},key=randomUUID();
 const saved=await s.send(upload,key);expect(saved.statusCode).toBe(200);const id=saved.json().id;
 expect((await s.send(upload,key)).json()).toEqual(saved.json());
 expect((await s.send({...upload,name:'不同內容'},key)).statusCode).toBe(409);
 for(const command of [{command:'site',siteTitle:'  原群新名稱  '},{command:'config',rotateSeconds:30},{command:'toggle',id:wallId,enabled:true},{command:'move',id,direction:-1},{command:'move',id,direction:-1},{command:'delete',id}]){
  state=await s.read();const response=await s.send({revision:state.revision,confirm:true,...command});expect(response.statusCode).toBe(200);
 }
 expect((await s.send(upload,key)).json()).toEqual(saved.json());
 const stale=await s.send({...upload,command:'config',rotateSeconds:40,name:undefined,data:undefined,mime:undefined},randomUUID());expect(stale.statusCode).toBe(409);expect(stale.json().code).toBe('APPEARANCE_CHANGED');
 expect(s.db.prepare('SELECT COUNT(*) n FROM wallpaper_assets').get()).toEqual({n:1});
});
it('carries the exact pre-cutover receipt before decoding and preserves migrated rescue actors, rotation and expiry',async()=>{
 const key=randomUUID();let input:object,saved:unknown;
 const s=await setup(async(_db,reference,headers)=>{
  const revision=(await reference.inject({url:'/api/v2/admin/appearance',headers})).json().revision;
  input={command:'upload',confirm:true,revision,name:'切換前保存',mime:'image/png',data:testPNG().toString('base64')};
  const response=await reference.inject({method:'POST',url:'/api/v2/admin/appearance',headers:{...headers,'idempotency-key':key},payload:input});expect(response.statusCode).toBe(200);saved=response.json();
 });
 const descriptor=Object.getOwnPropertyDescriptor(sharp.prototype,'stats')!;
 Object.defineProperty(sharp.prototype,'stats',{...descriptor,value(){throw Error('Receipt replay must precede decoding');}});
 try{expect((await s.send(input!,key)).json()).toEqual(saved);}finally{Object.defineProperty(sharp.prototype,'stats',descriptor);}
 const visitor=s.visitor(),access=(await s.pair('rescue-session','/api/v2/admin/session',visitor)).json();expect(access.authMethod).toBe('credential');
 const revision=(await s.pair('rescue-read','/api/v2/admin/appearance',visitor)).json().revision;
 const response=await s.pair('rescue-write','/api/v2/admin/appearance',{...visitor,'x-admin-csrf':access.adminCsrf,'idempotency-key':randomUUID()},{command:'site',confirm:true,revision,siteTitle:'救援更新'},'POST');expect(response.statusCode).toBe(200);
 expect(s.db.prepare('SELECT actor_id,actor_ref FROM appearance_actions ORDER BY id DESC LIMIT 1').get()).toEqual({actor_id:null,actor_ref:'credential:'+hash('retained-appearance-rescue')});
 s.expire();expect((await s.pair('rescue-expiry','/api/v2/admin/appearance',visitor)).statusCode).toBe(401);
});
it('rejects migrated rescue credentials on rotation without any mutation',async()=>{
 const s=await setup(),visitor=s.visitor();await s.pair('rescue-access','/api/v2/admin/appearance',visitor);s.rotate();expect((await s.pair('rotated','/api/v2/admin/appearance',visitor)).statusCode).toBe(401);
});
it.each(['revoke','revision','appearance'] as const)('fences original uploads after asynchronous decoding: %s',async kind=>{
 const s=await setup(),state=await s.read(),descriptor=Object.getOwnPropertyDescriptor(sharp.prototype,'stats')!;let call=0;
 Object.defineProperty(sharp.prototype,'stats',{...descriptor,value:async function(this:Sharp){
  const db=[s.old,s.db][call++]!;
  if(kind==='appearance')db.prepare('UPDATE wallpaper_config SET revision=revision+1').run();
  else{db.prepare("UPDATE user_admin_roles SET revision=revision+1"+(kind==='revoke'?',is_admin=0':'')+" WHERE user_id='alice'").run();if(kind==='revoke'&&db===s.db)db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupId);}
  return descriptor.value.call(this);
 }});
 try{const response=await s.send({command:'upload',confirm:true,revision:state.revision,name:'解碼期間變更',mime:'image/png',data:s.raw.toString('base64')});expect(response.statusCode).toBe(kind==='appearance'?409:403);expect(call).toBe(2);expect(s.db.prepare('SELECT COUNT(*) n FROM appearance_actions').get()).toEqual({n:0});expect(s.db.prepare('SELECT COUNT(*) n FROM auth_requests').get()).toEqual({n:0});}finally{Object.defineProperty(sharp.prototype,'stats',descriptor);}
});
it('retains original asset corruption errors and rate limits including receipt replays',async()=>{
 const s=await setup(),url='/api/v2/appearance/walls/'+wallId+'/image';
 for(const db of [s.old,s.db])db.prepare('UPDATE wallpaper_assets SET data=?,size=?').run(Buffer.from('corrupt'),7);
 expect((await s.pair('corrupt',url,{})).statusCode).toBe(503);
 const state=await s.read(),key=randomUUID(),input={command:'config',confirm:true,revision:state.revision,rotateSeconds:40};
 for(let i=0;i<20;i++)expect((await s.send(input,key)).statusCode).toBe(200);
 expect((await s.send(input,key)).statusCode).toBe(429);
});
it.each(['scope','csrf','admin-csrf','origin','body','key'] as const)('preserves original write refusal ordering: %s',async kind=>{
 const s=await setup(),state=await s.read(),patch:Record<string,string>=kind==='scope'?{'x-account-scope':'wrong'}:kind==='csrf'?{'x-csrf-token':'wrong'}:kind==='admin-csrf'?{'x-admin-csrf':'wrong'}:kind==='origin'?{origin:'https://other.invalid'}:{};
 const response=await s.send(kind==='body'?{command:'config'}:{command:'config',confirm:true,revision:state.revision,rotateSeconds:30},kind==='key'?'invalid':randomUUID(),patch);expect(response.statusCode).toBeGreaterThanOrEqual(400);
});
it.each(['appearance_actions','auth_requests'] as const)('rolls back every original mutation when %s fails',async table=>{
 const s=await setup(),state=await s.read(),before=compared.map(t=>s.project(s.db,t));
 for(const db of [s.old,s.db])db.exec('CREATE TRIGGER fail_original_appearance BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'offline required failure'); END");
 expect((await s.send({command:'upload',confirm:true,revision:state.revision,name:'失敗圖片',mime:'image/png',data:testPNG([1,2,3]).toString('base64')})).statusCode).toBe(500);
 expect(compared.map(t=>s.project(s.db,t))).toEqual(before);
});
it('never reads or changes another group through original headers, IDs or legacy file paths',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',time).id,foreign='w_'+'e'.repeat(32);
 s.db.prepare('INSERT INTO wallpaper_items(group_id,id,source,name,enabled,position,digest) VALUES(?,?,?,?,1,0,?)').run(other,foreign,'/walls/foreign.png','其他群圖片',s.digest);
 const before=['music_documents','wallpaper_items','wallpaper_config','appearance_actions'].map(t=>s.db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(other));
 const access=(await s.app.inject({url:'/api/v2/admin/appearance',headers:s.base})).json();
 const saved=await s.app.inject({method:'POST',url:'/api/v2/admin/appearance?groupId='+other,headers:{...s.headers,'idempotency-key':randomUUID(),'x-group-id':other,'x-group-scope':'foreign'},payload:{command:'site',confirm:true,revision:access.revision,siteTitle:'只改原群'}});expect(saved.statusCode,saved.body).toBe(200);
 for(const url of ['/api/v2/appearance/walls/'+foreign+'/image','/walls/foreign.png','/music/walls/foreign.png'])expect((await s.app.inject({url})).statusCode).toBe(404);
 expect(['music_documents','wallpaper_items','wallpaper_config','appearance_actions'].map(t=>s.db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(other))).toEqual(before);
});
