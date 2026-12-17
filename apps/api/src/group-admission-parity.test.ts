import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createApp,hash} from './app';
import {createGroupApplication} from './group-application';
import {MemberObservation} from '../../bot/src/member-observation';
import {loadBotConfig} from '../../bot/src/config';
import {createBotObserver} from '../../bot/src/observability';
import {openPairedBackup,openGroupPairedBackup,PairedBackupManifest} from './paired-backups';
import {PRIVACY_VERSION} from '@qgroup/contracts';
import {randomUUID} from 'node:crypto';

const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const original='g_'+'a'.repeat(32),origin='https://admission-parity.invalid',subject='A'.repeat(32);
const accountPaths=['/api/v2/me/accounts','/api/v2/me/devices','/api/v2/me/account-history','/api/v2/me/songs','/api/v2/me/payment-codes'];
async function setup(mode:'off'|'observe'|'enforce'='enforce',configure?:(before:ReturnType<typeof createApp>,after:ReturnType<typeof createGroupApplication>['app'])=>void){
 const root=mkdtempSync(join(tmpdir(),'admission-parity-')),source=openDatabase(join(root,'source.sqlite3'));fixture(source);
 source.exec("INSERT INTO external_identities VALUES('qq','12345','"+subject+"','bob','QQ','before');INSERT INTO user_admin_roles VALUES('alice',1,3,'before')");
 await source.backup(join(root,'candidate.sqlite3'));const db=openDatabase(join(root,'candidate.sqlite3'));
 let time=new Date('2026-12-15T12:00:00Z'),sequence=0;
 migrateGroupIsolation(db,{sourceId:'qualification-parity',groupId:original,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const config=loadBotConfig({QQBOT_APP_ID:'synthetic-bot',QQBOT_APP_SECRET:'synthetic',KANBAN_DB:source.name,KANBAN_BOT_GROUP:'synthetic-group',KANBAN_BOT_LOG_DIR:join(root,'logs'),KANBAN_BOT_MEMBER_OBSERVE:'1',KANBAN_BOT_BOUND_QQ_APP_ID:'12345'});
 const store=new MemberObservation(config,createBotObserver(()=>{}),()=>time);store.state({connected:true,last_ack:null,last_ready:null,sequence:null,reconnects:0});
 const groupAdmission={mode,directory:join(config.logDirectory,'membership-observation'),appId:config.appId,clientId:'12345',group:config.group,since:time.toISOString()};
 const qq={clientId:'12345',authorize:(state:string)=>'https://qq.invalid/?state='+state,exchange:async()=>({subject,nickname:'QQ',avatarUrl:'',unionId:''})};
 const options={origin,now:()=>time,csrfSecret:'parity',qq,groupAdmission,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,adminCredentialHash:()=>hash('R'.repeat(32)),botEnabledDefault:false};
 const before=createApp({...options,db:source}),after=createGroupApplication({...options,db});
 cleanup.push(async()=>{await before.close();await after.app.close();store.close();db.close();source.close();rmSync(root,{recursive:true,force:true});});
 configure?.(before,after.app);await before.ready();await after.app.ready();
 const event=(type:string)=>{sequence++;store.record({op:0,t:type,s:sequence,id:'parity-'+sequence,d:{group_openid:config.group,member_openid:'person',timestamp:Math.floor(time.getTime()/1000),union_openid:subject}});};
 const headers=(who='bob')=>({cookie:'kanban_session=fixture-'+who,'x-account-scope':hash('kanban-drafts-v1:'+who)});
 const session=async(app:typeof before,who='bob')=>{const r=await app.inject({url:'/api/v2/session',headers:headers(who)});expect(r.statusCode,r.body).toBe(200);return r.json();};
 const parity=async(url:string,who='bob')=>{
  const a=await before.inject({url,headers:headers(who)}),b=await after.app.inject({url,headers:headers(who)});
  expect(b.statusCode,url+': '+b.body).toBe(a.statusCode);expect(b.rawPayload,url).toEqual(a.rawPayload);
  for(const key of ['cache-control','vary','content-type'])expect(b.headers[key],url+': '+key).toEqual(a.headers[key]);return b;
 };
 return{root,source,db,store,event,before,after,headers,session,parity,options,advance:()=>{time=new Date(time.getTime()+1000);}};
}
it.each(['off','observe','enforce'] as const)('preserves original session, reads, refusals and administrator recovery in %s mode',async mode=>{
 const s=await setup(mode);s.event('GROUP_MEMBER_ADD');
 for(const url of accountPaths)await s.parity(url);
 for(const who of ['alice','bob'])for(const url of ['/api/v2/session','/api/v2/activities','/api/v2/me/music','/api/v2/admin/users','/api/v2/admin/blocked-visits','/api/v2/not-present'])await s.parity(url,who);
 s.advance();s.event('GROUP_MEMBER_REMOVE');
 for(const url of accountPaths)await s.parity(url);
 for(const who of ['alice','bob'])for(const url of ['/api/v2/session','/api/v2/activities','/api/v2/me/music','/api/v2/admin/users','/api/v2/admin/blocked-visits','/api/v2/not-present'])await s.parity(url,who);
});
it('keeps blacklist priority, logout and all original legacy/public fences after departure',async()=>{
 const s=await setup();s.event('GROUP_MEMBER_ADD');s.source.exec("INSERT INTO panel_blacklist VALUES('bob',1,1,'before')");s.db.exec("INSERT INTO panel_blacklist VALUES('bob',1,1,'before')");
 for(const url of ['/api/v2/me/music','/api/v2/admin/users'])expect((await s.parity(url)).json().code).toBe('ACCOUNT_BLOCKED');
 s.source.exec("DELETE FROM panel_blacklist");s.db.exec("DELETE FROM panel_blacklist");s.advance();s.event('GROUP_MEMBER_REMOVE');
 for(const url of ['/api/events','/music/api/state','/api/public/v1/activities','/api/v2/search?q=x'])await s.parity(url);
 const a=await s.session(s.before),b=await s.session(s.after.app);
 for(const [app,v] of [[s.before,a],[s.after.app,b]] as const){const r=await app.inject({method:'POST',url:'/api/v2/auth/logout',headers:{...s.headers(),origin,'x-csrf-token':v.csrf},payload:{confirm:true}});expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({ok:true});}
});
it('uses the original observer only for its immutable group and preserves the other group authority',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',new Date()).id;
 changeGroupMemberships(s.db,requireGroupMember(s.db,other,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},new Date());
 s.event('GROUP_MEMBER_ADD');s.advance();s.event('GROUP_MEMBER_REMOVE');
 expect((await s.after.app.inject({url:'/api/v2/activities',headers:s.headers()})).statusCode).toBe(403);
 expect((await s.after.app.inject({url:'/api/v2/groups/'+original+'/activities',headers:s.headers()})).statusCode).toBe(403);
 for(const url of ['/api/v2/me/groups','/api/v2/groups/'+other+'/session','/api/v2/groups/'+other+'/activities'])expect((await s.after.app.inject({url,headers:s.headers()})).statusCode,url).toBe(200);
 const otherSession=(await s.after.app.inject({url:'/api/v2/groups/'+other+'/session',headers:s.headers()})).json();expect(otherSession.groupAccess).toBeUndefined();
 changeGroupMemberships(s.db,requireGroupMember(s.db,other,'alice'),{members:[{userId:'bob',role:'member',status:'left',revision:1}]},new Date());
 expect((await s.after.app.inject({url:'/api/v2/groups/'+other+'/activities',headers:s.headers()})).statusCode).toBe(404);
});
it('keeps shared account operations independent of another group observer without relaxing original resource access',async()=>{
 const s=await setup();s.event('GROUP_MEMBER_ADD');s.advance();s.event('GROUP_MEMBER_REMOVE');
 for(const url of accountPaths)expect((await s.after.app.inject({url,headers:s.headers()})).statusCode,url).toBe(403);
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',new Date()).id;
 changeGroupMemberships(s.db,requireGroupMember(s.db,other,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},new Date());
 for(const url of accountPaths)expect((await s.after.app.inject({url,headers:s.headers()})).statusCode,url).toBe(200);
 const session=await s.session(s.after.app);expect(session.groupAccess).toMatchObject({allowed:false,state:'removed'});
 for(const url of ['/api/v2/activities','/api/v2/me/music','/api/v2/groups/'+original+'/activities'])expect((await s.after.app.inject({url,headers:s.headers()})).statusCode,url).toBe(403);
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(other);
 for(const url of accountPaths)expect((await s.after.app.inject({url,headers:s.headers()})).statusCode,url).toBe(403);
});
it('checks both accounts for shared device grants and retains token, scope, CSRF and blacklist fences',async()=>{
 const s=await setup();s.event('GROUP_MEMBER_ADD');s.advance();s.event('GROUP_MEMBER_REMOVE');
 const other=provisionGroup(s.db,{name:'其他群',adminUserIds:['alice']},'offline:unit',new Date()).id;
 changeGroupMemberships(s.db,requireGroupMember(s.db,other,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},new Date());
 const bob=await s.session(s.after.app),alice=await s.session(s.after.app,'alice');
 const post=(who:string,path:string,payload:object,patch:object={})=>s.after.app.inject({method:'POST',url:'/api/v2/'+path,headers:{...s.headers(who),origin,'x-csrf-token':who==='bob'?bob.csrf:alice.csrf,...patch},payload});
 const issued=await post('bob','me/devices/link',{confirm:true,authorizeOwnDevice:true});expect(issued.statusCode,issued.body).toBe(200);const token=issued.json().token;
 for(const patch of [{origin:'https://evil.invalid'},{'x-csrf-token':'0'.repeat(64)},{'x-account-scope':'stale'}])expect((await post('alice','device-links/accept',{token,confirm:true,acceptAccess:true},patch)).statusCode).toBeGreaterThanOrEqual(400);
 expect((await post('alice','device-links/view',{token:'U'.repeat(32)})).statusCode).toBe(404);
 expect((await post('alice','device-links/view',{token})).json()).toMatchObject({status:'pending',alreadyAuthorized:false});
 changeGroupMemberships(s.db,requireGroupMember(s.db,other,'alice'),{members:[{userId:'bob',role:'member',status:'left',revision:1}]},new Date());
 expect((await post('alice','device-links/accept',{token,confirm:true,acceptAccess:true})).statusCode).toBe(403);
 expect(s.db.prepare('SELECT status FROM device_links').get()).toEqual({status:'pending'});
 changeGroupMemberships(s.db,requireGroupMember(s.db,other,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:2}]},new Date());
 s.db.exec("INSERT INTO panel_blacklist VALUES('bob',1,1,'before')");expect((await post('alice','device-links/view',{token})).json().code).toBe('ACCOUNT_BLOCKED');s.db.exec('DELETE FROM panel_blacklist');
 expect((await post('alice','device-links/accept',{token,confirm:true,acceptAccess:true})).statusCode).toBe(200);
 expect((await post('alice','device-links/view',{token})).json()).toMatchObject({status:'accepted',alreadyAuthorized:true});
 expect((await post('alice','me/accounts/switch',{scope:hash('kanban-drafts-v1:bob'),confirm:true})).statusCode).toBe(200);
 const refreshed=await s.session(s.after.app,'alice');expect(refreshed.scope).toBe(bob.scope);expect(refreshed.groupAccess).toMatchObject({allowed:false,state:'removed'});
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(other);
 expect((await post('bob','device-links/view',{token})).statusCode).toBe(403);
});
it('retrieves a completed schema-22 receipt through its body proof after the account session has closed',async()=>{
 const s=await setup();s.event('GROUP_MEMBER_ADD');const session=await s.session(s.after.app);
 const summary=await s.after.app.inject({url:'/api/v2/account/privacy',headers:s.headers()});expect(summary.statusCode,summary.body).toBe(200);
 const input={requestId:randomUUID(),secret:'ab'.repeat(32),confirm:true,target:'account',revision:summary.json().revision};
 const erased=await s.after.app.inject({method:'POST',url:'/api/v2/account/privacy/erase',headers:{...s.headers(),origin,'x-csrf-token':session.csrf},payload:input});expect(erased.statusCode,erased.body).toBe(200);
 const receipt=await s.after.app.inject({method:'POST',url:'/api/v2/account/privacy/receipt',payload:{requestId:input.requestId,secret:input.secret}});expect(receipt.statusCode,receipt.body).toBe(200);expect(receipt.json()).toEqual(erased.json());expect(receipt.headers['cache-control']).toBe('no-store');
 const invalid=await s.after.app.inject({method:'POST',url:'/api/v2/account/privacy/receipt',payload:{requestId:input.requestId,secret:'cd'.repeat(32)}});expect(invalid.statusCode,invalid.body).toBe(404);
 expect((await s.after.app.inject({url:'/api/v2/account/privacy',headers:s.headers()})).statusCode).toBe(401);
});
it('fences an in-flight original response after departure',async()=>{
 let enter!:()=>void,release!:()=>void;
 const entered=new Promise<void>(r=>enter=r),wait=new Promise<void>(r=>release=r);
 const s=await setup('enforce',(_before,after)=>{after.get('/api/v2/delayed-parity',async()=>{enter();await wait;return{privateValue:'must disappear'};});});s.event('GROUP_MEMBER_ADD');
 const pending=s.after.app.inject({url:'/api/v2/delayed-parity',headers:s.headers()});await entered;s.advance();s.event('GROUP_MEMBER_REMOVE');release();
 const response=await pending;expect(response.statusCode).toBe(403);expect(response.body).not.toContain('must disappear');
});
it('continues original verified QQ login with unchanged redirect after migration',async()=>{
 const s=await setup();s.event('GROUP_MEMBER_ADD');
 for(const app of [s.before,s.after.app]){
  const v=await s.session(app),headers={...s.headers(),origin,'x-csrf-token':v.csrf};
  const start=await app.inject({method:'POST',url:'/api/v2/auth/qq/start',headers,payload:{mode:'bind',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION,returnTo:'/me/music?from=%2Factivities#edit'}});expect(start.statusCode,start.body).toBe(200);
  const state=new URL(start.json().authorizeUrl).searchParams.get('state')!;
  expect((await app.inject({url:'/auth/qq/callback?'+new URLSearchParams({state,code:'synthetic'}),headers})).statusCode).toBe(303);
  const status=(await app.inject({url:'/api/v2/auth/qq/status',headers})).json();
  const finish=await app.inject({method:'POST',url:'/api/v2/auth/qq/finish',headers,payload:{attemptId:status.attemptId,confirm:true}});
  expect(finish.statusCode,finish.body).toBe(200);expect(finish.json()).toEqual({switched:false,newAccount:false,returnTo:'/me/music?from=%2Factivities#edit',qqUnionidBound:false});
 }
});
it('reads group-22 archives with independent membership data and validates manifests without it',async()=>{
 const s=await setup();s.event('GROUP_MEMBER_ADD');
 const backup=s.after.services.backups!.capture(),path=join(s.root,'paired-backups',backup.id);
 const manifest=JSON.parse(readFileSync(join(path,'manifest.json'),'utf8'));
 expect(PairedBackupManifest.parse(manifest)).toMatchObject({version:3,schema:22,membership:'independent_non_authoritative'});
 const copy=openGroupPairedBackup(path);try{expect(copy.manifest.schema).toBe(22);copy.assertUnchanged();}finally{copy.db.close();}
 expect(()=>openPairedBackup(path)).toThrow('matching scoped');
 const bad={...manifest};delete bad.membership;expect(()=>PairedBackupManifest.parse(bad)).toThrow();
 const plain={...bad,files:bad.files.filter((f:{path:string})=>f.path!=='membership.sqlite3')};expect(PairedBackupManifest.parse(plain).schema).toBe(22);
});
