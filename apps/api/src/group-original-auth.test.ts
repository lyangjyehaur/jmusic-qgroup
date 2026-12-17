import {afterEach,expect,it,vi} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,readGroupPolicy,updateGroupPolicy,readGroupAccountProfile,updateGroupNickname} from '@qgroup/database';
import {PRIVACY_VERSION} from '@qgroup/contracts';
import {fixture} from '../testsupport/fixture';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createApp,hash} from './app';
import {createOriginalGroupAuth} from './group-original-auth';
import {createSecurity} from './security';

const origin='https://original-auth.invalid',groupId='g_'+'a'.repeat(32),resources:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of resources.splice(0).reverse())await close();});
async function setup(stage:'fresh'|'pending'|'verified'='fresh',cookie=''){
 const db=openDatabase(':memory:');fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,7,'before')").run();db.prepare('UPDATE site_settings SET allow_name_registration=1,revision=9').run();db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before')").run();db.prepare("INSERT INTO music_account_epochs VALUES('alice',4)").run();db.prepare("INSERT INTO music_profiles VALUES('unit-profile','alice',1,'before',NULL)").run();db.prepare("INSERT INTO music_selections VALUES('unit-profile','main-0',4,0)").run();
 let time=new Date('2026-12-10T08:00:00Z');const exchange=vi.fn(async(_code:string)=>({subject:'F'.repeat(32),nickname:'QQ 名稱',avatarUrl:'',unionId:'original-union'})),qq={clientId:'unit-qq',authorize:(state:string)=>'https://oauth.invalid/?state='+state,exchange};const options={db,origin,now:()=>time,csrfSecret:'unit',qq,botEnabledDefault:false,activityFormationScheduling:false,musicTrendSampling:false,pairedBackupScheduling:false};
 let app=createApp(options);await app.ready();
 const browser=async(value='')=>{const r=await app.inject({url:'/api/v2/session',headers:{cookie:value}});expect(r.statusCode,r.body).toBe(200);return {cookie:String(r.headers['set-cookie']??value).split(';')[0]!,viewer:r.json()};};
 type Browser=Awaited<ReturnType<typeof browser>>;const headers=(b:Browser)=>({cookie:b.cookie,origin,'x-account-scope':b.viewer.scope,'x-csrf-token':b.viewer.csrf});
 const post=(b:Browser,path:string,payload:object,patch:object={})=>app.inject({method:'POST',url:'/api/v2/'+path,headers:{...headers(b),...patch},payload});
 const start=async(b:Browser,patch:object={})=>{const r=await post(b,'auth/qq/start',{mode:'login',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION,returnTo:'/me/music?from=%2Factivities#edit',...patch});expect(r.statusCode,r.body).toBe(200);return new URL(r.json().authorizeUrl).searchParams.get('state')!;};
 const callback=(b:Browser,state:string,query:object={code:'unit-code'})=>app.inject({url:'/auth/qq/callback?'+new URLSearchParams({state,...query}),headers:headers(b)});
 const status=async(b:Browser)=>(await app.inject({url:'/api/v2/auth/qq/status',headers:headers(b)})).json();
 const b=await browser(cookie);let state:string|undefined;
 if(stage!=='fresh'){state=await start(b,{mode:cookie?'bind':'login'});if(stage==='verified')await callback(b,state);}
 const priorStatus=stage==='fresh'?null:await status(b);await app.close();migrateGroupIsolation(db,{sourceId:'unit-original-auth',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 app=createGroupRehearsalApp(options).app;await app.ready();resources.push(async()=>{await app.close();db.close();});
 const policy=(patch:object)=>{const c=requireGroupMember(db,groupId,'alice'),p=readGroupPolicy(db,c);return updateGroupPolicy(db,c,{...p,policy:{...p.policy,...patch}},time);};
 const finish=(value=b,id=hash(state!))=>post(value,'auth/qq/finish',{attemptId:id,confirm:true});
 return {db,app,b,browser,headers,post,start,callback,status,finish,state,priorStatus,policy,exchange,advance:(ms:number)=>{time=new Date(time.getTime()+ms);}};
}
it('retains full original session metadata and original setting versions for visitor, member and admin',async()=>{
 const s=await setup();expect((await s.browser(s.b.cookie)).viewer).toEqual(s.b.viewer);
 for(const id of ['alice','bob']){const b=await s.browser('kanban_session=fixture-'+id);expect(b.viewer).toMatchObject({authenticated:true,nameRegistrationEnabled:true,administrator:id==='alice',musicEpoch:id==='alice'?4:0,musicAccess:{enabled:true,revision:1,ready:id==='alice'}});expect(Object.hasOwn(b.viewer,'navigationMode')).toBe(false);}
 const oldRevision=(await s.browser('kanban_session=fixture-alice')).viewer.musicAccess.revision;s.policy({publicAppearance:false});expect((await s.browser('kanban_session=fixture-alice')).viewer.musicAccess.revision).toBe(oldRevision);
 s.policy({musicAccessRequired:false,nameRegistrationAllowed:false});expect((await s.browser(s.b.cookie)).viewer).toMatchObject({nameRegistrationEnabled:false,musicAccess:{enabled:false,revision:3,ready:false}});expect(s.db.prepare('SELECT allow_name_registration,revision FROM site_settings WHERE group_id=?').get(groupId)).toEqual({allow_name_registration:0,revision:10});
});
it('reads original nickname and epoch without borrowing another group administrator or music profile',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date()).id;
 updateGroupNickname(s.db,requireGroupMember(s.db,groupId,'alice'),{nickname:'原群改名',revision:1});expect((await s.browser('kanban_session=fixture-alice')).viewer.nickname).toBe('原群改名');expect(readGroupAccountProfile(s.db,requireGroupMember(s.db,other,'bob')).nickname).toBe('小白');expect((await s.browser('kanban_session=fixture-bob')).viewer.administrator).toBe(false);
});
it('registers a name on the original URL with original headers, redirects and atomic membership creation',async()=>{
 const s=await setup(),before=s.db.prepare('SELECT count(*) n FROM users').get(),r=await s.post(s.b,'auth/register-name',{nickname:'  新稱呼  ',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION,returnTo:'/activities?period=history#mine'});expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({switched:true,newAccount:true,returnTo:'/activities?period=history#mine'});expect(r.headers['set-cookie']).toContain('HttpOnly');const b=await s.browser(String(r.headers['set-cookie']).split(';')[0]),user=s.db.prepare('SELECT user_id FROM browser_sessions WHERE token_hash=?').get(hash(b.cookie.split('=')[1]!)) as {user_id:string};expect(readGroupAccountProfile(s.db,requireGroupMember(s.db,groupId,user.user_id)).nickname).toBe('新稱呼');expect((await s.post(b,'auth/register-name',{nickname:'另一稱呼',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION})).statusCode).toBe(409);expect(before).toEqual({n:2});expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it.each(['pending','verified'] as const)('continues effective %s QQ authorization across migration and unrelated setting changes',async stage=>{
 const s=await setup(stage);expect(await s.status(s.b)).toEqual(s.priorStatus);s.policy({nameRegistrationAllowed:false,musicAccessRequired:false,publicAppearance:false});
 if(stage==='pending')expect((await s.callback(s.b,s.state!)).headers.location).toBe('/auth/confirm');const status=await s.status(s.b);expect(status.status).toBe('verified');const r=await s.finish();expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({switched:true,newAccount:true,returnTo:'/me/music?from=%2Factivities#edit',qqUnionidBound:true});const b=await s.browser(String(r.headers['set-cookie']).split(';')[0]);expect(b.viewer).toMatchObject({nickname:'QQ 名稱',administrator:false,privacyAccepted:true});expect(Object.hasOwn(b.viewer,'navigationMode')).toBe(false);expect(s.db.prepare("SELECT count(*) n FROM group_memberships WHERE group_id=? AND status='active'").get(groupId)).toEqual({n:3});expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('preserves verified binding to an existing original account without changing its name, role or data',async()=>{
 const s=await setup('verified','kanban_session=fixture-alice'),before=s.db.prepare('SELECT * FROM group_memberships ORDER BY rowid').all();s.policy({publicAppearance:false});const r=await s.finish();expect(r.statusCode,r.body).toBe(200);expect(r.json()).toMatchObject({switched:false,newAccount:false});expect(s.db.prepare('SELECT * FROM group_memberships ORDER BY rowid').all()).toEqual(before);const b=await s.browser(String(r.headers['set-cookie']).split(';')[0]);expect(b.viewer).toMatchObject({nickname:'小青',administrator:true,musicEpoch:4});
});
it.each(['cancel','expired','wrong-browser','identity-tamper'] as const)('keeps %s OAuth refusals and does not create a membership',async reason=>{
 const s=await setup('verified'),before=s.db.prepare('SELECT * FROM group_memberships ORDER BY rowid').all();let b=s.b;
 if(reason==='cancel')expect((await s.post(b,'auth/qq/cancel',{confirm:true})).json()).toEqual({returnTo:'/me/music?from=%2Factivities#edit'});
 if(reason==='expired')s.advance(600000);
 if(reason==='wrong-browser')b=await s.browser();
 if(reason==='identity-tamper')s.db.prepare("UPDATE login_attempts SET return_path='/music' WHERE id=?").run(hash(s.state!));
 expect((await s.finish(b)).statusCode).toBe(409);expect(s.db.prepare('SELECT * FROM group_memberships ORDER BY rowid').all()).toEqual(before);expect(s.db.prepare('SELECT count(*) n FROM users').get()).toEqual({n:2});
});
it('freezes original OAuth provenance, deletes it only with its attempt and never infers provenance for an inserted attempt',async()=>{
 const s=await setup('verified'),id=hash(s.state!);expect(()=>s.db.prepare('UPDATE group_original_login_sources SET group_id=? WHERE attempt_id=?').run(groupId,id)).toThrow('immutable');expect(()=>s.db.prepare('DELETE FROM group_original_login_sources WHERE attempt_id=?').run(id)).toThrow('requires its OAuth attempt');
 const auth=createOriginalGroupAuth(s.db,()=>new Date('2026-12-10T08:00:00Z')),device=createSecurity(s.db,origin,()=>new Date(),'unit').read({cookies:{kanban_session:s.b.cookie.split('=')[1]}} as never)!;
 s.db.prepare("INSERT INTO login_attempts SELECT ?,token_hash,user_id,provider,app_id,mode,status,expires_at,created_at,openid,nickname,return_path,privacy_version,avatar_url,union_id FROM login_attempts WHERE id=?").run('b'.repeat(64),id);expect(auth.attempt('b'.repeat(64),device)).toBeUndefined();s.db.prepare('DELETE FROM login_attempts WHERE id=?').run(id);expect(s.db.prepare('SELECT * FROM group_original_login_sources').all()).toEqual([]);
});
it('rolls back original account/session/consent and membership together when membership history fails',async()=>{
 const s=await setup('verified'),tables=['users','browser_sessions','visitor_sessions','external_identities','unified_privacy_consents','account_audit','group_memberships','group_member_profiles'],before=tables.map(t=>s.db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all());s.db.exec("CREATE TRIGGER fail_original_registration BEFORE INSERT ON group_member_profile_history BEGIN SELECT RAISE(ABORT,'unit'); END");const r=await s.finish();expect(r.statusCode).toBe(500);expect(r.headers['set-cookie']).toBeUndefined();expect(tables.map(t=>s.db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all())).toEqual(before);s.db.exec('DROP TRIGGER fail_original_registration');expect((await s.finish()).statusCode).toBe(200);
});
