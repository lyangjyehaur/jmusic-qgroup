import {afterEach,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {musicClaimFixture} from '../testsupport/music-claim-fixture';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships,readGroupPolicy,updateGroupPolicy} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,hash,accountScope} from './security';
import {fixture} from '../testsupport/fixture';
import {createOriginalGroupAdministration} from './group-original-administration';
import {bindOriginalGroupRequest} from './group-original-request';
import {createOriginalAdministrationBinding,originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import type {GroupPairedBackups} from './paired-backups';
import type {FastifyRequest} from 'fastify';

const origin='https://original-admin.invalid',groupId='g_'+'a'.repeat(32),stamp='2026-12-10T03:37:10.000Z',key='local-rescue-only-'+'x'.repeat(40);
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
async function setup(before?: (db:ReturnType<typeof openDatabase>)=>void){
 const old=openDatabase(':memory:');fixture(old);old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,7,?)").run(stamp);
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('local-admin-visitor'),new Date(Date.parse(stamp)+86400000).toISOString(),stamp);
 before?.(old);
 const {default:Database}=await import('better-sqlite3');const db=new Database(old.serialize());db.pragma('foreign_keys=ON');
 let clock=new Date(stamp),credential=hash(key);
 migrateGroupIsolation(db,{sourceId:'original-admin-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},clock);
 const other=provisionGroup(db,{name:'其他群',adminUserIds:['bob']},'offline:unit',clock).id;
 const options=(database:typeof old)=>({db:database,origin,now:()=>clock,csrfSecret:'original-admin-unit',adminCredentialHash:()=>credential,activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const browser=(user:string|null='alice',adminCookie='')=>{
  const token=user?'fixture-'+user:'local-admin-visitor',scope=user?accountScope(user):hash('kanban-visitor-v1:'+hash(token));
  const security=createSecurity(db,origin,()=>clock,'original-admin-unit'),device=user?{kind:'member' as const,id:user,nickname:user,tokenHash:hash(token),scope}:{kind:'visitor' as const,tokenHash:hash(token),scope};
  return {cookie:'kanban_session='+token+(adminCookie?'; kanban_admin='+adminCookie:''),'x-account-scope':scope,origin,'x-csrf-token':security.csrf(device)};
 };
 const get=(path:string,headers:Record<string,string>=browser(),target=app)=>target.inject({url:'/api/v2'+path,headers});
 const post=(path:string,payload:object,headers:Record<string,string>=browser(),target=app,remoteAddress='127.0.0.1')=>target.inject({method:'POST',url:'/api/v2'+path,payload,headers,remoteAddress});
 const admin=async(headers=browser())=>(await get('/admin/session',headers)).json();
 return {db,old,app,reference,other,browser,get,post,admin,tick:(value:string)=>{clock=new Date(value);},rotate:(value:string)=>{credential=value;}};
}

it('retains account scope/CSRF and settings versions, including denial order and ignored query',async()=>{
 const s=await setup();
 for(const actor of ['alice','bob',null])for(const path of ['/admin/session','/admin/registration','/admin/music-access']){
  const expected=await s.get(path+'?ignored=1',s.browser(actor),s.reference),actual=await s.get(path+'?ignored=1',s.browser(actor));
  expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
 }
 const access=await s.admin();expect(access.adminCsrf).toBe((await s.get('/admin/session',s.browser(),s.reference)).json().adminCsrf);
 const headers={...s.browser(),'x-admin-csrf':access.adminCsrf};
 for(const path of ['/admin/registration','/admin/music-access']){
  const before=(await s.get(path)).json();
  const response=await s.post(path,{enabled:true,revision:before.revision,confirm:true},headers),expected=await s.post(path,{enabled:true,revision:before.revision,confirm:true},headers,s.reference);
  expect(response.rawPayload).toEqual(expected.rawPayload);expect(response.statusCode).toBe(200);
  expect((await s.post(path,{enabled:true,revision:before.revision,confirm:true},headers)).rawPayload).toEqual((await s.post(path,{enabled:true,revision:before.revision,confirm:true},headers,s.reference)).rawPayload);
 }
 expect(readGroupPolicy(s.db,requireGroupMember(s.db,groupId,'alice')).policy).toMatchObject({nameRegistrationAllowed:true,musicAccessRequired:true});
 expect((await s.get('/session')).json()).toEqual((await s.get('/session',s.browser(),s.reference)).json());
 const row=s.db.prepare('SELECT revision FROM group_settings WHERE group_id=?').get(groupId);
 const latest=(await s.get('/admin/registration')).json();expect((await s.post('/admin/registration',{enabled:true,revision:latest.revision,confirm:true},headers)).statusCode).toBe(200);
 expect(s.db.prepare('SELECT revision FROM group_settings WHERE group_id=?').get(groupId)).toEqual(row);
 expect(readGroupPolicy(s.db,requireGroupMember(s.db,s.other,'bob')).policy).toMatchObject({nameRegistrationAllowed:false,musicAccessRequired:false});
});

it('adopts valid original rescue cookies without login again, preserves account priority and revokes on rotation/expiry',async()=>{
 const token='pre-cutover-rescue';const s=await setup(db=>db.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash(token),hash(key),new Date(Date.parse(stamp)+3600000).toISOString(),stamp));
 const visitor=s.browser(null,token),account=s.browser('alice',token),access=await s.admin(visitor);
 expect(access).toEqual((await s.get('/admin/session',visitor,s.reference)).json());expect(access.authMethod).toBe('credential');expect((await s.admin(account)).authMethod).toBe('account');
 const before=(await s.get('/admin/registration',visitor)).json(),headers={...visitor,'x-admin-csrf':access.adminCsrf};
 expect((await s.post('/admin/registration',{enabled:true,revision:before.revision,confirm:true},headers)).statusCode).toBe(200);
 expect((await s.app.inject({url:'/api/v2/groups/'+s.other+'/admin/policy',headers:visitor})).statusCode).toBe(401);
 expect((await s.app.inject({method:'POST',url:'/api/v2/platform/groups',headers:visitor,payload:{name:'unauthorized'}})).statusCode).toBe(401);
 s.rotate(hash(key+'changed'));expect((await s.get('/admin/session',visitor)).statusCode).toBe(401);
 s.rotate(hash(key));s.tick('2026-12-10T04:37:10.000Z');expect((await s.get('/admin/session',visitor)).statusCode).toBe(401);
});

it('keeps secure one-hour rescue login, guess limits and account/credential logout behavior',async()=>{
 const s=await setup(),visitor=s.browser(null);
 const login=await s.post('/admin/login',{key,confirm:true},visitor);expect(login.statusCode).toBe(200);
 const cookie=String(login.headers['set-cookie']);expect(cookie).toMatch(/HttpOnly/);expect(cookie).toMatch(/Secure/);expect(cookie).toMatch(/Max-Age=3600/);
 const token=cookie.split(';')[0]!.split('=')[1]!,headers=s.browser(null,token),access=await s.admin(headers);
 expect((await s.post('/admin/logout',{confirm:true},{...headers,'x-admin-csrf':access.adminCsrf})).json()).toEqual({logoutAccount:false});
 expect((await s.get('/session',visitor)).json().authenticated).toBe(false);expect((await s.get('/admin/session',headers)).statusCode).toBe(401);
 for(let index=0;index<6;index++)expect((await s.post('/admin/login',{key:key+'wrong',confirm:true},visitor,s.app,'127.0.0.2')).statusCode).toBe(401);
 expect((await s.post('/admin/login',{key,confirm:true},visitor,s.app,'127.0.0.2')).statusCode).toBe(429);
 const account=await s.admin(),logout=await s.post('/admin/logout',{confirm:true},{...s.browser(),'x-admin-csrf':account.adminCsrf});expect(logout.json()).toEqual({logoutAccount:true});
 expect(s.db.prepare('SELECT 1 FROM browser_sessions WHERE token_hash=?').get(hash('fixture-alice'))).toBeUndefined();
 expect(String(logout.headers['set-cookie'])).toMatch(/kanban_session=/);
});

it('requires current original role and exact private binding; other group admin and public hints confer no authority',async()=>{
 const s=await setup(),before=s.db.serialize();
 expect((await s.get('/admin/session',{...s.browser('bob'),'x-group-id':s.other,'x-original-group':groupId})).statusCode).toBe(403);
 const security=createSecurity(s.db,origin,()=>new Date(stamp),'original-admin-unit'),admin=createOriginalGroupAdministration(s.db,security,origin,()=>new Date(stamp),()=>hash(key))!;
 const request={cookies:{kanban_session:'fixture-alice'},headers:s.browser()} as unknown as FastifyRequest;
 expect(()=>admin.admin.authority(request)).toThrow('bound request');bindOriginalGroupRequest(request,s.db,s.other);expect(()=>admin.admin.authority(request)).toThrow('target changed');
 expect(s.db.serialize()).toEqual(before);
 changeGroupMemberships(s.db,requireGroupMember(s.db,groupId,'alice'),{members:[{userId:'alice',role:'member',status:'active',revision:1}]},new Date(stamp));
 expect((await s.get('/admin/session')).statusCode).toBe(403);
});

it.each(['site_settings','admin_audit','group_settings','group_settings_history'])('rolls back the original setting and both projections if %s fails',async table=>{
 const s=await setup(),access=await s.admin(),headers={...s.browser(),'x-admin-csrf':access.adminCsrf};
 s.db.exec('CREATE TRIGGER reject_admin_change BEFORE '+(['site_settings','group_settings'].includes(table)?'UPDATE':'INSERT')+' ON '+table+" BEGIN SELECT RAISE(ABORT,'unit'); END");
 const before=s.db.serialize(),result=await s.post('/admin/registration',{enabled:true,revision:0,confirm:true},headers);
 expect(result.statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);
});

it('does not use unrelated group policy revisions as original setting versions or administrator CSRF',async()=>{
 const s=await setup(),access=await s.admin(),settings=(await s.get('/admin/registration')).json(),c=requireGroupMember(s.db,groupId,'alice'),policy=readGroupPolicy(s.db,c);
 updateGroupPolicy(s.db,c,{revision:policy.revision,policy:{...policy.policy,publicAppearance:false}},new Date(stamp));
 expect((await s.admin()).adminCsrf).toBe(access.adminCsrf);expect((await s.get('/admin/registration')).json()).toEqual(settings);
 expect((await s.post('/admin/registration',{enabled:true,revision:settings.revision,confirm:true},{...s.browser(),'x-admin-csrf':access.adminCsrf})).statusCode).toBe(200);
});

it('rejects forged bindings, another database and unbound requests; provenance remains append-only',async()=>{
 const s=await setup(),binding=createOriginalAdministrationBinding(s.db,()=>{});
 expect(Object.isFrozen(binding)).toBe(true);
 expect(()=>originalAdministrationGroup(s.db,{...binding} as OriginalAdministrationBinding)).toThrow('Invalid original administration binding');
 expect(()=>originalAdministrationGroup(s.old,binding)).toThrow('Invalid original administration binding');
 const request={cookies:{kanban_session:'fixture-alice'},headers:s.browser()} as unknown as FastifyRequest;
 expect(()=>originalAdministrationGroup(s.db,binding,request)).toThrow('bound request');
 await binding.onRequest(request);expect(originalAdministrationGroup(s.db,binding,request)).toBe(groupId);
 await expect(binding.onRequest(request)).rejects.toThrow('already bound');
 expect(()=>s.db.prepare('UPDATE group_migration_sources SET source_digest=?').run('b'.repeat(64))).toThrow('append-only');
 expect(originalAdministrationGroup(s.db,binding,request)).toBe(groupId);
});

it('shares only exact original request bindings between composition and route authorization',async()=>{
 const s=await setup(),other=await setup();
 const security=createSecurity(s.db,origin,()=>new Date(stamp),'original-admin-unit');
 const first=createOriginalGroupAdministration(s.db,security,origin,()=>new Date(stamp))!;
 const second=createOriginalGroupAdministration(s.db,security,origin,()=>new Date(stamp))!;
 const request={cookies:{kanban_session:'fixture-alice'},headers:s.browser()} as unknown as FastifyRequest;
 await first.binding.onRequest(request);await second.binding.onRequest(request);
 expect(originalAdministrationGroup(s.db,second.binding,request)).toBe(groupId);
 const foreign=createOriginalGroupAdministration(other.db,createSecurity(other.db,origin,()=>new Date(stamp),'original-admin-unit'),origin,()=>new Date(stamp))!;
 await expect(foreign.binding.onRequest(request)).rejects.toThrow('target changed');
 expect(originalAdministrationGroup(s.db,first.binding,request)).toBe(groupId);
});

it('rechecks original group activity and fails before preservation when authority is revoked',async()=>{
 const s=await setup();s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(groupId);
 for(const path of ['/admin/session','/admin/registration','/admin/music-access'])expect((await s.get(path)).statusCode).toBe(404);
 expect((await s.post('/admin/login',{key,confirm:true},s.browser(null))).statusCode).toBe(404);
});

it('preserves one backup per authorized request and reports original backup failure without business writes',async()=>{
 const s=await setup(),access=await s.admin(),security=createSecurity(s.db,origin,()=>new Date(stamp),'original-admin-unit');
 let captures=0,prunes=0,fail=false;
 const storage={capture(){captures++;if(fail)throw Error('isolated storage failure');},prune(){prunes++;}} as unknown as GroupPairedBackups;
 const original=createOriginalGroupAdministration(s.db,security,origin,()=>new Date(stamp),()=>hash(key),()=>storage)!;
 const request=()=>({cookies:{kanban_session:'fixture-alice'},headers:{...s.browser(),'x-admin-csrf':access.adminCsrf}} as unknown as FastifyRequest);
 const first=request();await original.binding.onRequest(first);
 original.admin.preserve(first);original.admin.preserve(first);expect({captures,prunes}).toEqual({captures:1,prunes:1});
 fail=true;const next=request();await original.binding.onRequest(next);const before=s.db.serialize();
 expect(()=>original.admin.preserve(next)).toThrow('操作尚未執行：無法完成配對備份');expect(s.db.serialize()).toEqual(before);
 expect({captures,prunes}).toEqual({captures:2,prunes:1});
});


it.each(['alice',null])('retains original PIN and ownership receipts, history and proof invalidation for %s without touching a second group',async actor=>{
 const token='retained-music-rescue';
 const s=await setup(db=>{
  musicClaimFixture(db);
  db.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash(token),hash(key),'2026-12-10T04:37:10.000Z',stamp);
  for(const [n,table] of ['links','sessions','entry_intents'].entries()){
   db.prepare('INSERT INTO music_legacy_identity VALUES(?,?,?)').run(table,n,JSON.stringify({qq:'10001',user_id:'bob',token_hash:'local-private-proof'}));
   db.prepare('INSERT INTO migration_map VALUES(?,?,?,?,?,?,?)').run('music-identity',table,String(n),table+':'+n,'','source-'+n,'preserved');
  }
 });
 const profileId=(s.old.prepare("SELECT profile_id FROM music_legacy_profiles WHERE legacy_key='10001'").get() as {profile_id:string}).profile_id,path='/admin/music/'+profileId;
 // Resource IDs remain globally owned; legacy numeric keys can coincide between groups.
 const sentinelTables=['music_entries','music_profiles','music_legacy_profiles','music_profile_contacts','music_selections','music_legacy_identity'];
 for(const table of sentinelTables){const columns=(s.db.prepare('PRAGMA table_info("'+table+'")').all() as {name:string}[]).map(row=>row.name).filter(name=>name!=='group_id').map(name=>'"'+name+'"').join(',');
  const source=columns.split(',').map(column=>column==='\"id\"'&&['music_profiles','music_entries'].includes(table)||column==='\"profile_id\"'||column==='\"entry_id\"'?"'other-'||"+column:column).join(',');
  s.db.prepare('INSERT INTO \"'+table+'\"(group_id,'+columns+') SELECT ?,'+source+' FROM \"'+table+'\" WHERE group_id=?').run(s.other,groupId);
 }
 const otherBefore=sentinelTables.map(table=>s.db.prepare('SELECT * FROM "'+table+'" WHERE group_id=? ORDER BY rowid').all(s.other));
 const browser=s.browser(actor,token),expectedAccess=(await s.get('/admin/session',browser,s.reference)).json(),actualAccess=(await s.get('/admin/session',browser)).json();expect(actualAccess).toEqual(expectedAccess);
 const headers={...browser,'x-admin-csrf':expectedAccess.adminCsrf,'x-admin-scope':expectedAccess.scope};
 const compare=async(suffix:string,payload?:object,key=randomUUID())=>{
  const h={...headers,'idempotency-key':key},a=payload===undefined?await s.get(suffix,h,s.reference):await s.post(suffix,payload,h,s.reference),b=payload===undefined?await s.get(suffix,h):await s.post(suffix,payload,h);
  expect(b.statusCode,a.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);return a;
 };
 for(const suffix of [path,path+'/history',path+'/pin-history'])expect((await compare(suffix)).statusCode).toBe(200);
 expect((await compare('/admin/music/search',{search:'10001'})).json().total).toBe(1);
 const before=(await compare(path)).json(),pin={revision:before.revision,pin:'654321',reason:'核對原成分',confirm:true},pinKey=randomUUID();
 expect((await compare(path+'/pin',pin,pinKey)).statusCode).toBe(200);
 const afterPin=[s.old.serialize(),s.db.serialize()];expect((await compare(path+'/pin',pin,pinKey)).statusCode).toBe(200);expect([s.old.serialize(),s.db.serialize()]).toEqual(afterPin);
 expect((await compare(path+'/pin-result',{requestId:pinKey})).json()).toEqual({status:'completed'});
 expect((await compare(path+'/pin',{...pin,reason:'其他內容'},pinKey)).statusCode).toBe(409);
 expect((await compare(path+'/pin',pin)).json().code).toBe('MUSIC_PIN_CHANGED');
 expect((await compare(path+'/pin-history')).json().history).toHaveLength(1);
 for(const targetUserId of ['bob',null,'alice']){
  const preview=(await compare(path+'/link-preview',{targetUserId})).json(),input={targetUserId,revision:preview.revision,reason:'核對移交',confirm:true},requestKey=randomUUID();
  expect((await compare(path+'/link',input,requestKey)).statusCode).toBe(200);
  const after=[s.old.serialize(),s.db.serialize()];expect((await compare(path+'/link',input,requestKey)).statusCode).toBe(200);expect([s.old.serialize(),s.db.serialize()]).toEqual(after);
  expect((await compare('/admin/operations/'+requestKey)).json()).toEqual({committed:true});
 }
 expect((await compare(path+'/history')).json().history).toHaveLength(3);
 for(const table of ['music_profiles','music_legacy_profiles','music_account_epochs','music_legacy_identity','music_ownership_history','music_pin_history','music_claim_intents','auth_requests','migration_map']){
  const columns=(s.old.prepare('PRAGMA table_info("'+table+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(','),scoped=groupOwnedTables.includes(table as typeof groupOwnedTables[number]);
  expect(s.db.prepare('SELECT '+columns+' FROM "'+table+'"'+(scoped?' WHERE group_id=?':'')+' ORDER BY rowid').all(...(scoped?[groupId]:[]))).toEqual(s.old.prepare('SELECT '+columns+' FROM "'+table+'" ORDER BY rowid').all());
 }
 expect(sentinelTables.map(table=>s.db.prepare('SELECT * FROM "'+table+'" WHERE group_id=? ORDER BY rowid').all(s.other))).toEqual(otherBefore);
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('denies original music administration to other-group admins and rejects targets outside the original membership',async()=>{
 const s=await setup(musicClaimFixture),profileId=(s.old.prepare("SELECT profile_id FROM music_legacy_profiles WHERE legacy_key='10001'").get() as {profile_id:string}).profile_id,path='/admin/music/'+profileId;
 for(const suffix of [path,path+'/history',path+'/pin-history'])expect((await s.get(suffix,s.browser('bob'))).statusCode).toBe(403);
 const access=await s.admin(),headers={...s.browser(),'x-admin-csrf':access.adminCsrf};
 changeGroupMemberships(s.db,requireGroupMember(s.db,groupId,'alice'),{members:[{userId:'bob',role:'member',status:'suspended',revision:1}]},new Date(stamp));
 const before=s.db.serialize();expect((await s.post(path+'/link-preview',{targetUserId:'bob'},headers)).json().code).toBe('USER_NOT_FOUND');expect(s.db.serialize()).toEqual(before);
});

it.each(['music_pin_history','music_ownership_history','auth_requests'])('rolls back original music writes and proofs when %s fails',async table=>{
 const s=await setup(musicClaimFixture),profileId=(s.old.prepare("SELECT profile_id FROM music_legacy_profiles WHERE legacy_key='10001'").get() as {profile_id:string}).profile_id,path='/admin/music/'+profileId,access=await s.admin(),headers={...s.browser(),'x-admin-csrf':access.adminCsrf,'idempotency-key':randomUUID()};
 const payload=table==='music_ownership_history'?{targetUserId:'bob',revision:(await s.post(path+'/link-preview',{targetUserId:'bob'},headers)).json().revision,reason:'交易回復',confirm:true}:{revision:7,pin:'654321',reason:'交易回復',confirm:true};
 s.db.exec('CREATE TRIGGER reject_music_write BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'unit'); END");const before=s.db.serialize();
 expect((await s.post(path+(table==='music_ownership_history'?'/link':'/pin'),payload,headers)).statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);
});
