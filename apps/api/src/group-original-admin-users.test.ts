import {afterEach,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createSecurity,hash,accountScope} from './security';
import {fixture} from '../testsupport/fixture';

const origin='https://original-directory.invalid',groupId='g_'+'a'.repeat(32),stamp='2026-12-10T03:37:10.000Z',key='local-directory-rescue-'+'x'.repeat(40);
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
async function setup(before?: (db:ReturnType<typeof openDatabase>)=>void,precutover?:(app:ReturnType<typeof createApp>,headers:Record<string,string>,db:ReturnType<typeof openDatabase>)=>Promise<void>){
 const old=openDatabase(':memory:');fixture(old);old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,7,?)").run(stamp);
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('local-directory-visitor'),new Date(Date.parse(stamp)+86400000).toISOString(),stamp);
 before?.(old);let clock=new Date(stamp),credential=hash(key);
 const options=(db:typeof old)=>({db,origin,now:()=>clock,csrfSecret:'original-directory-unit',adminCredentialHash:()=>credential,activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const browser=(actor:string|null='alice',adminCookie=''):Record<string,string>&{cookie:string}=>{
  const token=actor?'fixture-'+actor:'local-directory-visitor',scope=actor?accountScope(actor):hash('kanban-visitor-v1:'+hash(token));
  const device=actor?{kind:'member' as const,id:actor,nickname:actor,tokenHash:hash(token),scope}:{kind:'visitor' as const,tokenHash:hash(token),scope};
  return {cookie:'kanban_session='+token+(adminCookie?'; kanban_admin='+adminCookie:''),'x-account-scope':scope,origin,'x-csrf-token':createSecurity(old,origin,()=>clock,'original-directory-unit').csrf(device)};
 };
 const reference=createApp(options(old));await reference.ready();await precutover?.(reference,browser(),old);
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');migrateGroupIsolation(db,{sourceId:'original-directory-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},clock);
 const other=provisionGroup(db,{name:'其他群',adminUserIds:['bob']},'offline:unit',clock).id;
 const app=createGroupRehearsalApp(options(db)).app;await app.ready();closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const get=(path:string,headers:Record<string,string>=browser(),target=app)=>target.inject({url:'/api/v2'+path,headers});
 const access=async(headers=browser(),target=app)=>(await get('/admin/session',headers,target)).json();
 const post=async(path:string,payload:object,requestId=randomUUID(),headers=browser(),target=app,patch:Record<string,string>={})=>target.inject({method:'POST',url:'/api/v2'+path,payload,headers:{...headers,'x-admin-csrf':(await access(headers,target)).adminCsrf,'idempotency-key':requestId,...patch}});
 const paired=async(path:string,payload:object,id=randomUUID(),headers=browser())=>{
  const expected=await post(path,payload,id,headers,reference),actual=await post(path,payload,id,headers);expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);return actual;
 };
 const rescue=async()=>{
  const headers=browser(null);const r=await app.inject({method:'POST',url:'/api/v2/admin/login',payload:{key,confirm:true},headers});expect(r.statusCode).toBe(200);
  const token=String(r.headers['set-cookie']).split(';')[0]!.split('=')[1]!;
  // A shared local fixture token is sufficient for the paired schema-19 unit reference.
  const row=db.prepare('SELECT * FROM admin_sessions WHERE token_hash=?').get(hash(token)) as {token_hash:string;credential_hash:string;expires_at:string;created_at:string};
  old.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(row.token_hash,row.credential_hash,row.expires_at,row.created_at);return browser(null,token);
 };
 const lookup=async(id:string,headers=browser(),target=app,scope?:string)=>get('/admin/operations/'+id,{...headers,'x-admin-scope':scope??(await access(headers,target)).scope},target);
 return {db,old,app,reference,other,browser,get,post,access,paired,rescue,lookup,tick:(time:string)=>{clock=new Date(time);},rotate:()=>{credential=hash(key+'rotated');}};
}

it('retains original directory, identity flags, strict search/filter/pagination and history bytes',async()=>{
 const s=await setup(db=>{
  db.prepare("INSERT INTO external_identities VALUES('qq','local-a','subject-a','alice','甲','before')").run();
  db.prepare("INSERT INTO external_identities VALUES('qq','local-b','subject-b','bob','乙','before')").run();
  db.prepare("INSERT INTO external_unionids VALUES('qq','local-a','subject-a','private-union','before')").run();
  db.prepare("INSERT INTO admin_user_metadata VALUES('bob','原備註','123456789',2,'before','account:alice')").run();
 });
 for(const path of ['/admin/users','/admin/users?offset=20','/admin/users?unionid=bound','/admin/users?unionid=missing','/admin/users?unionid=unbound','/admin/users?search='+encodeURIComponent('原備註'),'/admin/users?search=%25','/admin/users?extra=1','/admin/users?offset=-1','/admin/users/bob','/admin/users/bob/role-history','/admin/users/bob/role-history?extra=1','/admin/users/missing']){
  const expected=await s.get(path,s.browser(),s.reference),actual=await s.get(path);expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
 }
 for(const actor of ['bob',null])expect((await s.get('/admin/users',s.browser(actor))).rawPayload).toEqual((await s.get('/admin/users',s.browser(actor),s.reference)).rawPayload);
 expect((await s.get('/admin/users')).body).not.toMatch(/subject-a|private-union|token_hash/);
});

it('limits directory, notes, manual QQ uniqueness and target mutations to original active members',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO users VALUES('new-only','local','其他群會員','before')").run();
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.other,'bob'),{members:[{userId:'new-only',role:'member',status:'active',revision:0}]},new Date(stamp));
 s.db.prepare("INSERT INTO admin_user_metadata VALUES(?,'bob','其他群備註','55555',1,'before','account:bob')").run(s.other);
 expect((await s.get('/admin/users')).json().total).toBe(2);expect((await s.get('/admin/users?search='+encodeURIComponent('其他群備註'))).json().total).toBe(0);
 for(const path of ['/admin/users/new-only','/admin/users/new-only/role-history'])expect((await s.get(path)).statusCode).toBe(404);
 for(const [path,input] of [['/admin/users/new-only/metadata',{note:'x',manualQQ:'',revision:0,confirm:true}],['/admin/users/new-only/role',{isAdmin:true,revision:0,confirm:true}]] as const)expect((await s.post(path,input)).statusCode).toBe(404);
 expect((await s.post('/admin/users/alice/metadata',{note:'原群',manualQQ:'55555',revision:0,confirm:true})).statusCode).toBe(200);
 expect((await s.post('/admin/users/bob/metadata',{note:'原群',manualQQ:'55555',revision:0,confirm:true})).json().code).toBe('MANUAL_QQ_CONFLICT');
 expect(s.db.prepare('SELECT note FROM admin_user_metadata WHERE group_id=?').get(s.other)).toEqual({note:'其他群備註'});
 expect((await s.get('/admin/users',{...s.browser('bob'),'x-group-id':s.other})).statusCode).toBe(403);
});

it('keeps the unadmitted filter scoped to original members and blacklist reasons',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO panel_blacklist VALUES('bob',1,1,'before')").run());
 s.db.prepare("INSERT INTO users VALUES('new-only','local','其他群會員','before')").run();
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.other,'bob'),{members:[{userId:'new-only',role:'member',status:'active',revision:0}]},new Date(stamp));
 s.db.prepare("INSERT INTO panel_blacklist VALUES('new-only',1,1,'before')").run();
 for(const path of ['/admin/users?access=not_allowed','/admin/users?access=not_allowed&search=bob','/admin/users?access=not_allowed&offset=20']){
  const expected=await s.get(path,s.browser(),s.reference),actual=await s.get(path);expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
 }
 expect((await s.get('/admin/users?access=not_allowed')).json().users).toMatchObject([{id:'bob',accessReason:'blacklisted'}]);
 expect((await s.get('/admin/users?access=not_allowed&search=new-only')).json().total).toBe(0);
 expect((await s.get('/admin/users?access=not_allowed',s.browser('bob'))).statusCode).toBe(403);
});

it('preserves role/metadata receipts, original history, no-op versions and ABA authority rejection',async()=>{
 const s=await setup(),id=randomUUID(),oldScope=(await s.access()).scope,oldCsrf=(await s.access()).adminCsrf;
 const input={isAdmin:true,revision:0,confirm:true};expect((await s.paired('/admin/users/bob/role',input,id)).statusCode).toBe(200);
 expect((await s.paired('/admin/users/bob/role',input,id)).statusCode).toBe(200);
 expect((await s.paired('/admin/users/bob/role',{...input,isAdmin:false},id)).statusCode).toBe(409);
 expect((await s.lookup(id)).json()).toEqual({committed:true});expect((await s.lookup(id,s.browser('bob'))).json()).toEqual({committed:false});
 const membership=s.db.prepare('SELECT revision FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId,'bob');
 expect((await s.paired('/admin/users/bob/role',{isAdmin:true,revision:1,confirm:true})).statusCode).toBe(200);expect(s.db.prepare('SELECT revision FROM group_memberships WHERE group_id=? AND user_id=?').get(groupId,'bob')).toEqual(membership);
 expect((await s.paired('/admin/users/bob/metadata',{note:'保留\n原文',manualQQ:'123456789',revision:0,confirm:true})).statusCode).toBe(200);
 const rescue=await s.rescue();expect((await s.paired('/admin/users/alice/role',{isAdmin:false,revision:7,confirm:true},randomUUID(),rescue)).statusCode).toBe(200);
 expect((await s.get('/admin/session')).statusCode).toBe(403);
 expect((await s.paired('/admin/users/alice/role',{isAdmin:true,revision:8,confirm:true},randomUUID(),rescue)).statusCode).toBe(200);
 expect((await s.post('/admin/users/bob/metadata',{note:'stale',manualQQ:'',revision:1,confirm:true},randomUUID(),s.browser(),s.app,{'x-admin-csrf':oldCsrf})).statusCode).toBe(403);
 expect((await s.lookup(id,s.browser(),s.app,oldScope)).statusCode).toBe(409);expect((await s.lookup(id)).json()).toEqual({committed:false});
 for(const table of ['admin_role_history','admin_user_metadata']){
  const cols=(s.old.prepare('PRAGMA table_info('+table+')').all() as {name:string}[]).map(r=>r.name).join(',');expect(s.db.prepare('SELECT '+cols+' FROM '+table+' WHERE group_id=? ORDER BY rowid').all(groupId)).toEqual(s.old.prepare('SELECT * FROM '+table+' ORDER BY rowid').all());
 }
 expect(s.db.prepare('SELECT * FROM user_admin_roles ORDER BY user_id').all()).toEqual(s.old.prepare('SELECT * FROM user_admin_roles ORDER BY user_id').all());
});

it('permits a non-admin member to grant their own original role through rescue without granting another group',async()=>{
 const s=await setup(),guest=await s.rescue(),token=guest.cookie.split('kanban_admin=')[1]!,headers=s.browser('bob',token);
 expect((await s.paired('/admin/users/bob/role',{isAdmin:true,revision:0,confirm:true},randomUUID(),headers)).statusCode).toBe(200);
 expect((await s.access(headers)).authMethod).toBe('account');expect((await s.access(headers)).adminCsrf).toBe((await s.access(headers,s.reference)).adminCsrf);
 expect((await s.post('/admin/users/bob/role',{isAdmin:false,revision:1,confirm:true},randomUUID(),headers)).json().code).toBe('SELF_REVOCATION');
 expect(s.db.prepare('SELECT role,revision FROM group_memberships WHERE group_id=? AND user_id=?').get(s.other,'bob')).toEqual({role:'admin',revision:1});
});

it.each(['user_admin_roles','admin_role_history','auth_requests','group_memberships','group_membership_history'])('rolls role, membership, both histories and acknowledgement back if %s fails',async table=>{
 const s=await setup();s.db.exec('CREATE TRIGGER fail_original_role BEFORE '+(table==='group_memberships'?'UPDATE':'INSERT')+' ON '+table+" BEGIN SELECT RAISE(ABORT,'isolated role failure'); END");
 const before=s.db.serialize();expect((await s.post('/admin/users/bob/role',{isAdmin:true,revision:0,confirm:true})).statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);
});

it.each(['admin_user_metadata','auth_requests'])('rolls metadata and its minimal acknowledgement back if %s fails',async table=>{
 const s=await setup();s.db.exec('CREATE TRIGGER fail_original_metadata BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'isolated metadata failure'); END");
 const before=s.db.serialize();expect((await s.post('/admin/users/bob/metadata',{note:'原文',manualQQ:'123456789',revision:0,confirm:true})).statusCode).toBe(500);expect(s.db.serialize()).toEqual(before);
});

it('retains actual pre-cutover original operation acknowledgements without replaying metadata',async()=>{
 const id=randomUUID(),input={note:'切換前備註',manualQQ:'123456789',revision:0,confirm:true};
 const s=await setup(undefined,async(app,headers)=>{const access=(await app.inject({url:'/api/v2/admin/session',headers})).json();expect((await app.inject({method:'POST',url:'/api/v2/admin/users/bob/metadata',headers:{...headers,'x-admin-csrf':access.adminCsrf,'idempotency-key':id},payload:input})).statusCode).toBe(200);});
 expect((await s.lookup(id)).json()).toEqual({committed:true});const before=s.db.serialize();expect((await s.post('/admin/users/bob/metadata',input,id)).statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);
});

it('synchronizes explicit original membership role/status changes with legacy versions and isolates other groups',async()=>{
 const s=await setup(),change=(role:'admin'|'member',status:'active'|'suspended',revision:number)=>changeGroupMemberships(s.db,requireGroupMember(s.db,groupId,'alice'),{members:[{userId:'bob',role,status,revision}]},new Date(stamp));
 change('admin','active',1);const access=await s.access(s.browser('bob'));expect(s.db.prepare('SELECT revision FROM user_admin_roles WHERE user_id=?').get('bob')).toEqual({revision:1});
 change('admin','active',2);expect((await s.access(s.browser('bob'))).adminCsrf).toBe(access.adminCsrf);
 change('admin','suspended',3);expect((await s.get('/admin/session',s.browser('bob'))).statusCode).toBe(403);
 change('admin','active',4);expect(s.db.prepare('SELECT revision FROM user_admin_roles WHERE user_id=?').get('bob')).toEqual({revision:3});expect((await s.access(s.browser('bob'))).adminCsrf).not.toBe(access.adminCsrf);
 const before=s.db.prepare('SELECT * FROM user_admin_roles ORDER BY user_id').all();changeGroupMemberships(s.db,requireGroupMember(s.db,s.other,'bob'),{members:[{userId:'bob',role:'member',status:'active',revision:1}]},new Date(stamp));expect(s.db.prepare('SELECT * FROM user_admin_roles ORDER BY user_id').all()).toEqual(before);
});

it('matches original lookup validation and only returns commitment under the current authority',async()=>{
 const s=await setup(),id=randomUUID();await s.paired('/admin/users/bob/metadata',{note:'原私人備註',manualQQ:'123456789',revision:0,confirm:true},id);
 const access=await s.access(),headers={...s.browser(),'x-admin-scope':access.scope};
 for(const [path,patch] of [['/admin/operations/'+id,{}],['/admin/operations/'+id+'?extra=1',{}],['/admin/operations/not-a-uuid',{}],['/admin/operations/'+id,{'x-admin-scope':'0'.repeat(64)}],['/admin/operations/'+id,{'x-admin-scope':'invalid'}],['/admin/operations/'+id,{'x-account-scope':'stale'}]] as const){
  const actual=await s.get(path,{...headers,...patch}),expected=await s.get(path,{...headers,...patch},s.reference);expect(actual.statusCode).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
 }
 const result=await s.lookup(id);expect(result.body).toBe('{"committed":true}');expect(result.body).not.toContain('私人備註');
});

it('rejects newly closed targets while preserving original committed acknowledgement replay',async()=>{
 const s=await setup(),id=randomUUID(),input={note:'關閉前備註',manualQQ:'',revision:0,confirm:true};await s.paired('/admin/users/bob/metadata',input,id);
 for(const db of [s.old,s.db])db.prepare("INSERT INTO privacy_requests VALUES('closed-bob','bob','completed','before','before','')").run();
 expect((await s.get('/admin/users/bob')).statusCode).toBe(404);expect((await s.get('/admin/users')).json().total).toBe(1);
 expect((await s.paired('/admin/users/bob/metadata',input,id)).statusCode).toBe(200);expect((await s.paired('/admin/users/bob/metadata',input)).statusCode).toBe(404);
 expect((await s.paired('/admin/users/bob/role',{isAdmin:true,revision:0,confirm:true})).statusCode).toBe(404);
});
