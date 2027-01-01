import {activityGroupContext} from './group-business';
import {activityRoster, attendeeMusic} from './activity-roster';
import {groupActivityRoster, groupAttendeeMusic} from './group-activity-roster';
import {requireGroupMember} from '@qgroup/database';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, chmodSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, migrateGroupIsolation } from '@qgroup/database';
import {createGroupApplication} from './group-application';
import { PRIVACY_VERSION, AdminUsers } from '@qgroup/contracts';
import { fixture } from '../testsupport/fixture';
import { createApp, hash } from './app';
import { createGroupAdmission, groupAdmissionConfig } from './group-admission';
import { MemberObservation } from '../../bot/src/member-observation';
import { createPairedBackups, openPairedBackup } from './paired-backups';
import { erasureJournal } from './erasure-journal';
import { loadBotConfig } from '../../bot/src/config';
import { createBotObserver } from '../../bot/src/observability';
const cleanups: (()=>Promise<void>|void)[]=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
async function setup(mode: 'enforce'|'observe'|'off'='enforce', route?: (app: ReturnType<typeof createApp>)=>void, frontend=false) {
  const root=mkdtempSync(join(tmpdir(),'group-access-')),site=openDatabase(join(root,'site.sqlite3'));fixture(site);
  let time=new Date('2026-12-15T12:00:00.000Z'),seq=0;
  const config=loadBotConfig({QQBOT_APP_ID:'synthetic-bot',QQBOT_APP_SECRET:'synthetic',KANBAN_DB:join(root,'site.sqlite3'),KANBAN_BOT_GROUP:'synthetic-group',KANBAN_BOT_LOG_DIR:join(root,'logs'),KANBAN_BOT_MEMBER_OBSERVE:'1',KANBAN_BOT_BOUND_QQ_APP_ID:'12345'});
  const store=new MemberObservation(config,createBotObserver(()=>{}),()=>time);
  store.state({connected:true,last_ack:null,last_ready:null,sequence:null,reconnects:0});
  const settings={mode,directory:join(config.logDirectory,'membership-observation'),appId:config.appId,clientId:'12345',group:config.group,since:time.toISOString()};
  const reader=createGroupAdmission(site,settings,()=>time);
  const subject='A'.repeat(32),origin='https://test.example';
  const provider={clientId:'12345',authorize:(state:string)=>'https://qq.test/?state='+state,exchange:async()=>({subject,nickname:'New QQ member',avatarUrl:'',unionId:''})};
  const frontendRoot=frontend?join(root,'frontend'):undefined;
  if(frontendRoot){
    const directory=join(frontendRoot,'releases','fixture');mkdirSync(directory,{recursive:true});
    writeFileSync(join(directory,'frontend-release.json'),JSON.stringify({version:1,source:'origin-main',commit:'b'.repeat(40),tree:'c'.repeat(40),apiCommit:'a'.repeat(40),buildId:hash('auth-shell')}));
    writeFileSync(join(directory,'index.html'),`<html lang="zh-Hant"><head><meta name="qgroup-build" content="${hash('auth-shell')}" /></head><body>auth-shell</body></html>`);
    symlinkSync(directory,join(frontendRoot,'current'));
  }
  const wechatExchange=async (_code:string)=>({subject:'wechat-device'});
  const appOptions={db:site,origin,now:()=>time,qq:provider,wechat:{clientId:'wx1234567890abcdef',exchange:wechatExchange},groupAdmission:settings,frontendRoot,runtimeInfo:frontend?{service:'web',runtime:'typescript',version:1,source:'origin-main',commit:'a'.repeat(40),tree:'d'.repeat(40)}:undefined,pairedBackupScheduling:false,adminCredentialHash:()=>hash('R'.repeat(32))} satisfies Parameters<typeof createApp>[0];let app=createApp(appOptions);route?.(app);await app.ready();
  cleanups.push(async()=>{await app.close();store.close();site.close();rmSync(root,{recursive:true,force:true});});
  const advance=(n=1000)=>{time=new Date(time.getTime()+n);};
  const event=(type:string,extra:Record<string,unknown>={},step=1)=>{seq+=step;store.record({op:0,t:type,s:seq,id:'event-'+seq,d:{group_openid:config.group,member_openid:'person',timestamp:Math.floor(time.getTime()/1000),union_openid:subject,...extra}});};
  const message=()=>event('GROUP_MESSAGE_CREATE',{author:{member_openid:'person',union_openid:subject}});
  const bind=()=>site.prepare("INSERT INTO external_identities VALUES('qq','12345',?,'bob','QQ','before')").run(subject);
  async function browser(cookie='') { const response=await app.inject({url:'/api/v2/session',headers:{cookie}});expect(response.statusCode).toBe(200);return{cookie:String(response.headers['set-cookie']??cookie).split(';')[0]!,...response.json()}; }
  const get=(b:{cookie:string;scope:string},url:string,extra={})=>app.inject({url,headers:{cookie:b.cookie,'x-account-scope':b.scope,...extra}});
  const post=(b:{cookie:string;scope:string;csrf:string},url:string,payload:object,extra={})=>app.inject({method:'POST',url,payload,headers:{cookie:b.cookie,'x-account-scope':b.scope,'x-csrf-token':b.csrf,origin,...extra}});
  async function useGroups(){await app.close();migrateGroupIsolation(site,{sourceId:'unadmitted-unit',groupId:'g_'+'a'.repeat(32),name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);app=createGroupApplication(appOptions).app;await app.ready();}
  return{now:()=>time,site,root,store,settings,reader,app,event,message,bind,advance,browser,get,post,useGroups};
}
describe('official group admission and all-device revocation',()=>{
  it.each(['single','group'] as const)('lets an unqualified WeChat device reach account binding while retaining all original fences (%s)',async composition=>{
    const s=await setup();if(composition==='group')await s.useGroups();
    const guest=await s.browser(),requestId=randomUUID(),startBody={requestId,code:'device-code',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION};
    expect(guest.groupAccess).toMatchObject({mode:'enforce',state:'login_required',allowed:false});
    for(const url of ['/auth/wechat/bind','/auth/wechat/bind.js']){const r=await s.get(guest,url);expect(r.statusCode,r.body).toBe(200);expect(r.headers['cache-control']).toBe('no-store');}
    for(const url of ['/api/v2/activities','/api/v2/me/music','/auth/wechat/bind/other','/api/v2/auth/wechat/other'])expect((await s.get(guest,url)).json().code).toBe('GROUP_ACCESS_REQUIRED');
    for(const patch of [{origin:'https://wrong.invalid'},{'x-csrf-token':'0'.repeat(64)},{'x-account-scope':'wrong'}])expect((await s.post(guest,'/api/v2/auth/wechat/start',startBody,patch)).statusCode).toBeGreaterThanOrEqual(400);
    const started=await s.post(guest,'/api/v2/auth/wechat/start',startBody);expect(started.statusCode,started.body).toBe(200);expect(started.json().status).toBe('unbound');
    expect((await s.post(guest,'/api/v2/auth/wechat/start',startBody)).json()).toEqual(started.json());
    expect((await s.get(guest,'/api/v2/auth/wechat/status?requestId='+requestId)).json()).toEqual(started.json());
    expect((await s.get(guest,'/api/v2/auth/wechat/status?requestId='+requestId,{'x-account-scope':'wrong'})).json().code).toBe('ACCOUNT_CHANGED');
    const other=await s.browser();expect((await s.get(other,'/api/v2/auth/wechat/status?requestId='+requestId)).json().status).toBe('not_found');
    const tables=['users','external_identities','browser_sessions','account_audit',...composition==='group'?['group_memberships','group_member_profiles']:[]],before=tables.map(table=>s.site.prepare('SELECT * FROM '+table+' ORDER BY rowid').all());
    const create=await s.post(guest,'/api/v2/auth/wechat/finish',{requestId,confirm:true,createAccount:true,nickname:'unqualified',acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});expect(create.json().code).toBe('GROUP_ACCESS_REQUIRED');expect(create.headers['set-cookie']).toBeUndefined();
    expect(tables.map(table=>s.site.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())).toEqual(before);
    const binding=Object.fromEntries(new URLSearchParams(new URL(started.json().bindingUrl).hash.slice(1))),body={...binding,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION};
    const memberBefore=await s.browser('kanban_session=fixture-bob');expect((await s.post(memberBefore,'/api/v2/auth/wechat/bind',body)).json().code).toBe('GROUP_ACCESS_REQUIRED');
    s.bind();s.message();const member=await s.browser(memberBefore.cookie);expect(member.groupAccess.allowed).toBe(true);
    const membership=composition==='group'?s.site.prepare('SELECT * FROM group_memberships ORDER BY rowid').all():null;
    const bound=await s.post(member,'/api/v2/auth/wechat/bind',body);expect(bound.statusCode,bound.body).toBe(200);
    const ready=await s.get(guest,'/api/v2/auth/wechat/status?requestId='+requestId);expect(ready.statusCode,ready.body).toBe(200);expect(ready.json()).toMatchObject({status:'ready',nickname:member.nickname});expect(ready.body).not.toContain('wechat-device');
    const done=await s.post(guest,'/api/v2/auth/wechat/finish',{requestId,confirm:true});expect(done.statusCode,done.body).toBe(200);expect(done.json().scope).toBe(member.scope);
    const mini=await s.browser(String(done.headers['set-cookie']).split(';')[0]);expect(mini).toMatchObject({authenticated:true,scope:member.scope,administrator:false,groupAccess:{allowed:true}});
    expect((await s.get(mini,'/api/v2/activities')).statusCode).toBe(200);expect((await s.browser(member.cookie)).scope).toBe(member.scope);
    if(composition==='group')expect(s.site.prepare('SELECT * FROM group_memberships ORDER BY rowid').all()).toEqual(membership);
    s.advance();s.event('GROUP_MEMBER_REMOVE');
    for(const url of ['/api/v2/activities','/api/v2/me/music','/api/v2/auth/wechat/status?requestId='+requestId])expect((await s.get(url.includes('/wechat/')?guest:mini,url)).json().code).toBe('GROUP_ACCESS_REQUIRED');
    expect((await s.post(guest,'/api/v2/auth/wechat/finish',{requestId,confirm:true})).json().code).toBe('GROUP_ACCESS_REQUIRED');
    expect((await s.post(mini,'/api/v2/auth/logout',{confirm:true})).statusCode).toBe(200);
    s.site.prepare("INSERT INTO panel_blacklist VALUES('bob',1,1,?)").run(s.now().toISOString());
    expect((await s.get(member,'/auth/wechat/bind')).json().code).toBe('ACCOUNT_BLOCKED');
    expect(s.site.pragma('foreign_key_check')).toEqual([]);
  });

  it.each(['single','group'] as const)('preserves original registered music reads through observer changes (%s)',async composition=>{
    const s=await setup();s.bind();s.message();
    s.site.prepare("INSERT INTO external_identities VALUES('qq','12345',?,'alice','QQ','before')").run('B'.repeat(32));
    s.event('GROUP_MESSAGE_CREATE',{author:{member_openid:'alice-person',union_openid:'B'.repeat(32)}});
    s.site.exec("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('alice-music','alice',1,'before'),('bob-music','bob',1,'before'); INSERT INTO music_selections VALUES('alice-music','main-0',4,0),('bob-music','main-0',4,0)");
    s.site.exec("INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('target-party','listen','bob','individual','before'); INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at) VALUES('target-attendee','listen','bob','bob','target-party','原報名者','保留備註','self','waiting','before','before'); INSERT INTO attendee_payment_origins VALUES('target-attendee','old-payer','保留付款人',0,'alice')");
    if(composition==='group')await s.useGroups();
    const viewer=await s.browser('kanban_session=fixture-alice'),path='/api/v2/activities/listen';
    const before=(await s.get(viewer,path+'/roster')).json();
    const person=(s.site.prepare("SELECT id FROM attendees WHERE event_id='listen' AND user_id='bob' AND status IN ('confirmed','waiting','tentative')").get() as {id:string}).id;
    const tables=['attendees','events','roster_parties','attendee_payment_origins','finance_entries','bot_outbox'];
    const kept=tables.map(table=>s.site.prepare('SELECT * FROM '+table).all());
    s.advance();s.event('GROUP_MEMBER_REMOVE');
    const response=await s.get(viewer,path+'/roster');expect(response.statusCode,response.body).toBe(200);
    expect(response.json()).toEqual(before);
    const annotated=await s.get(viewer,path+'/roster?includeAccess=1');expect(annotated.statusCode,annotated.body).toBe(200);
    expect(annotated.json().participants.find((p:{id:string})=>p.id===person)).toMatchObject({accessState:'removed',musicAccessBlocked:false});
    expect(annotated.json().participants.map(({accessState,musicAccessBlocked,participationNeedsReview,...p}:Record<string,unknown>)=>p)).toEqual(before.participants);
    const publicView=composition==='single'?activityRoster(s.site,'listen',null,undefined,s.reader,true):groupActivityRoster(s.site,activityGroupContext(s.site,'g_'+'a'.repeat(32),null,'listen'),'listen',undefined,s.reader,true);
    expect(JSON.stringify(publicView)).not.toContain('accessState');
    expect(publicView.participants.find(p=>p.id===person)).toMatchObject({participationNeedsReview:true});
    expect((await s.get(viewer,path+'/roster?includeAccess=wrong')).statusCode).toBe(400);
    expect((await s.get(viewer,path+'/attendees/'+person+'/music')).statusCode).toBe(200);
    const roster=()=>composition==='single'?activityRoster(s.site,'listen','alice'):groupActivityRoster(s.site,requireGroupMember(s.site,'g_'+'a'.repeat(32),'alice'),'listen',undefined,s.reader);
    const music=()=>composition==='single'?attendeeMusic(s.site,'listen',person,'alice'):groupAttendeeMusic(s.site,requireGroupMember(s.site,'g_'+'a'.repeat(32),'alice'),'listen',person,s.reader);
    s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});
    expect(roster().participants.find(p=>p.id===person)?.accessState).toBeUndefined();expect(music().state).toBe('ready');
    const unavailable=composition==='single'?activityRoster(s.site,'listen','alice',undefined,s.reader,true):groupActivityRoster(s.site,requireGroupMember(s.site,'g_'+'a'.repeat(32),'alice'),'listen',undefined,s.reader,true);
    expect(unavailable.participants.find(p=>p.id===person)).toMatchObject({accessState:'unavailable',musicAccessBlocked:false});
    s.store.state({connected:true,last_ack:null,last_ready:null,sequence:null,reconnects:1});s.advance();s.event('GROUP_MEMBER_ADD');
    expect((await s.get(viewer,path+'/roster')).json()).toEqual(before);
    expect((await s.get(viewer,path+'/attendees/'+person+'/music')).json().state).toBe('ready');
    expect((await s.get(viewer,path+'/roster?includeAccess=1')).json()).toEqual(before);
    expect(tables.map(table=>s.site.prepare('SELECT * FROM '+table).all())).toEqual(kept);
  });

  it.each(['guest','qq_required','pending','removed','unavailable'] as const)('serves the QQ confirmation shell for %s without granting panel access',async state=>{
    const s=await setup('enforce',undefined,true);
    if(['pending','removed','unavailable'].includes(state))s.bind();
    if(state==='removed'){s.event('GROUP_MEMBER_ADD');s.advance();s.event('GROUP_MEMBER_REMOVE');}
    if(state==='unavailable')s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});
    const browser=await s.browser(state==='guest'?'':'kanban_session=fixture-bob');
    expect(browser.groupAccess.state).toBe(state==='guest'?'login_required':state);
    const callback=await s.get(browser,'/auth/qq/callback?state=invalid');expect(callback.statusCode).toBe(303);
    for(const url of[String(callback.headers.location),'/auth/confirm','/auth/confirm?status=invalid']){
      const page=await s.get(browser,url);expect(page.statusCode).toBe(200);expect(page.headers['content-type']).toMatch(/text\/html/);expect(page.body).toContain('auth-shell');expect(page.headers['cache-control']).toBe('no-store');
    }
    for(const url of['/api/v2/activities','/api/v2/me/music','/auth/confirm/other','/auth/other'])expect((await s.get(browser,url)).json().code).toBe('GROUP_ACCESS_REQUIRED');
    expect(s.site.prepare('SELECT count(*) n FROM login_attempts').get()).toEqual({n:0});
  });
  it.each(['login','bind'] as const)('completes QQ %s through the confirmation shell while qualification is pending',async mode=>{
    const s=await setup('enforce',undefined,true),browser=await s.browser(mode==='login'?'':'kanban_session=fixture-bob');
    const start=await s.post(browser,'/api/v2/auth/qq/start',{mode,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION,returnTo:'/anime?from=login#kept'});expect(start.statusCode).toBe(200);
    const state=new URL(start.json().authorizeUrl).searchParams.get('state')!;
    const callback=await s.get(browser,'/auth/qq/callback?'+new URLSearchParams({state,code:'synthetic'}));expect(callback.statusCode).toBe(303);
    expect((await s.get(browser,String(callback.headers.location))).statusCode).toBe(200);
    const status=(await s.get(browser,'/api/v2/auth/qq/status')).json();expect(status.status).toBe('verified');
    const finish=await s.post(browser,'/api/v2/auth/qq/finish',{attemptId:status.attemptId,confirm:true});expect(finish.statusCode).toBe(200);expect(finish.json().returnTo).toBe('/anime?from=login#kept');
    const member=await s.browser(String(finish.headers['set-cookie']).split(';')[0]);expect(member.authenticated).toBe(true);expect(member.groupAccess).toMatchObject({state:'pending',allowed:false});
    expect((await s.get(member,'/api/v2/me/music')).json().code).toBe('GROUP_ACCESS_REQUIRED');
  });
  it('queries current admitted accounts, with blacklist/closure priority and independently readable blocked accounts',async()=>{
    const s=await setup();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");s.bind();s.message();
    const admin=await s.browser('kanban_session=fixture-alice');
    const list=async(filter:string)=>{const response=await s.get(admin,'/api/v2/admin/users?access='+filter);expect(response.statusCode).toBe(200);return AdminUsers.parse(response.json());};
    let data=await list('allowed');expect(data.total).toBe(1);expect(data.users[0]).toMatchObject({id:'bob',blocked:false,groupConfirmedAt:s.now().toISOString()});expect(data.admission).toMatchObject({mode:'enforce',available:true});
    expect(JSON.stringify(data)).not.toContain('A'.repeat(32));expect(JSON.stringify(data)).not.toContain('member_ref');
    s.site.prepare('INSERT INTO panel_blacklist VALUES(?,1,1,?)').run('bob',s.now().toISOString());
    expect((await list('allowed')).total).toBe(0);expect((await list('blocked')).users[0]).toMatchObject({id:'bob',blacklistedAt:s.now().toISOString()});
    s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});
    data=await list('allowed');expect(data.total).toBe(0);expect(data.admission?.available).toBe(false);expect((await list('blocked')).total).toBe(1);
    s.site.exec("INSERT INTO privacy_requests(id,user_id,note,status,created_at,updated_at) VALUES('closing','bob','','pending','before','before')");
    expect((await list('blocked')).total).toBe(0);
  });
  it('paginates and searches after qualification rather than limiting candidates first',async()=>{
    const s=await setup();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");
    for(let n=0;n<23;n++){
      const id='allowed-'+String(n).padStart(2,'0'),subject=n.toString(16).padStart(32,'0');
      s.site.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(id,hash(id),id,'before');
      s.site.prepare("INSERT INTO external_identities VALUES('qq','12345',?,?,?,'before')").run(subject,id,id);
      s.event('GROUP_MESSAGE_CREATE',{author:{member_openid:id,union_openid:subject}});
    }
    const admin=await s.browser('kanban_session=fixture-alice');
    const first=(await s.get(admin,'/api/v2/admin/users?access=allowed')).json();expect(first.total).toBe(23);expect(first.users).toHaveLength(20);expect(first.users[0].id).toBe('allowed-00');
    const last=(await s.get(admin,'/api/v2/admin/users?access=allowed&offset=20')).json();expect(last.total).toBe(23);expect(last.users.map((u:{id:string})=>u.id)).toEqual(['allowed-20','allowed-21','allowed-22']);
    const found=(await s.get(admin,'/api/v2/admin/users?access=allowed&search=allowed-22')).json();expect(found.total).toBe(1);expect(found.users[0].id).toBe('allowed-22');
    expect((await s.get(admin,'/api/v2/admin/users?access=forged')).statusCode).toBe(400);
    const member=await s.browser('kanban_session=fixture-bob');expect((await s.get(member,'/api/v2/admin/users?access=blocked')).statusCode).toBe(403);
  });
  it.each(['single','group'] as const)('lists registered accounts without admission, including blacklist priority and reasons (%s)',async composition=>{
    const s=await setup();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");s.bind();
    const add=(id:string,n:number)=>{
      const subject=n.toString(16).padStart(32,'0');
      s.site.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(id,hash(id),id,'before');
      s.site.prepare("INSERT INTO external_identities VALUES('qq','12345',?,?,?,'before')").run(subject,id,id);
      return subject;
    };
    const allowed=add('admitted',1),blocked=add('blocked',2),removed=add('departed',3),conflict=add('conflict',4);add('closing',5);
    s.event('GROUP_MEMBER_ADD',{member_openid:'admitted',union_openid:allowed});
    s.event('GROUP_MEMBER_ADD',{member_openid:'blocked',union_openid:blocked});
    s.site.prepare('INSERT INTO panel_blacklist VALUES(?,1,1,?)').run('blocked',s.now().toISOString());
    s.event('GROUP_MEMBER_ADD',{member_openid:'departed',union_openid:removed});s.advance();s.event('GROUP_MEMBER_REMOVE',{member_openid:'departed',union_openid:removed});
    s.event('GROUP_MEMBER_ADD',{member_openid:'conflict',union_openid:conflict});s.advance();s.event('GROUP_MEMBER_ADD',{member_openid:'conflict',union_openid:'F'.repeat(32)});
    s.site.exec("INSERT INTO privacy_requests(id,user_id,note,status,created_at,updated_at) VALUES('closed','closing','','pending','before','before')");
    if(composition==='group')await s.useGroups();
    const admin=await s.browser('kanban_session=fixture-alice');
    const response=await s.get(admin,'/api/v2/admin/users?access=not_allowed');expect(response.statusCode).toBe(200);const data=AdminUsers.parse(response.json());
    expect(Object.fromEntries(data.users.map(u=>[u.id,u.accessReason]))).toEqual({alice:'qq_required',bob:'pending',blocked:'blacklisted',departed:'removed',conflict:'conflict'});
    expect(data).toMatchObject({total:5,admission:{mode:'enforce',available:true}});
    expect(JSON.stringify(data)).not.toContain('member_ref');expect(JSON.stringify(data)).not.toContain('F'.repeat(32));
    const search=AdminUsers.parse((await s.get(admin,'/api/v2/admin/users?access=not_allowed&search=departed')).json());expect(search.total).toBe(1);expect(search.users[0]).toMatchObject({id:'departed',accessReason:'removed'});
    const member=await s.browser('kanban_session=fixture-bob');expect((await s.get(member,'/api/v2/admin/users?access=not_allowed')).statusCode).toBe(403);
  });
  it.each(['single','group'] as const)('paginates unadmitted accounts after filtering and preserves QQ/search filters (%s)',async composition=>{
    const s=await setup();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");
    for(let n=0;n<23;n++){
      const id='waiting-'+String(n).padStart(2,'0');s.site.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(id,hash(id),id,'before');
      s.site.prepare("INSERT INTO external_identities VALUES('qq','12345',?,?,?,'before')").run(n.toString(16).padStart(32,'0'),id,id);
    }
    if(composition==='group')await s.useGroups();
    const admin=await s.browser('kanban_session=fixture-alice');
    const list=async(query:string)=>AdminUsers.parse((await s.get(admin,'/api/v2/admin/users?access=not_allowed&unionid=missing'+query)).json());
    const first=await list('');expect(first.total).toBe(23);expect(first.users).toHaveLength(20);expect(first.users.every(u=>u.accessReason==='pending')).toBe(true);
    const last=await list('&offset=20');expect(last.users.map(u=>u.id)).toEqual(['waiting-20','waiting-21','waiting-22']);
    const search=await list('&search=waiting-22');expect(search.total).toBe(1);expect(search.users[0]?.id).toBe('waiting-22');
  });
  it.each(['single','group'] as const)('does not turn an unavailable observer into an unadmitted account list (%s)',async composition=>{
    const s=await setup();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");s.bind();s.event('GROUP_MEMBER_ADD');
    if(composition==='group')await s.useGroups();
    const admin=await s.browser('kanban_session=fixture-alice');
    const list=async()=>AdminUsers.parse((await s.get(admin,'/api/v2/admin/users?access=not_allowed')).json());
    s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});
    let data=await list();expect(data.admission?.available).toBe(false);expect(data.users.map(u=>u.id)).toEqual(['alice']);
    chmodSync(join(s.settings.directory,'status.json'),0o644);
    data=await list();expect(data.admission?.available).toBe(false);expect(data.users.map(u=>u.id)).toEqual(['alice']);
    s.site.prepare('INSERT INTO panel_blacklist VALUES(?,1,1,?)').run('bob',s.now().toISOString());
    data=await list();expect(data.users.find(u=>u.id==='bob')).toMatchObject({accessReason:'blacklisted'});
    chmodSync(join(s.settings.directory,'status.json'),0o600);
  });
  it('keeps batch qualification consistent across departure, delayed message, rejoin, gap and conflicts',async()=>{
    const s=await setup();s.bind();
    const check=(state:string)=>{const batch=s.reader.checkMany(['bob','alice']);expect(batch.available).toBe(true);expect(batch.accounts.get('bob')).toMatchObject({...s.reader.check('bob'),state});expect(batch.accounts.get('alice')).toMatchObject({state:'qq_required',allowed:false});};
    check('pending');s.event('GROUP_MEMBER_ADD');check('allowed');s.event('GROUP_MEMBER_REMOVE');check('removed');
    s.advance();s.message();check('removed');s.advance();s.event('GROUP_MEMBER_ADD');check('allowed');
    s.advance();s.event('UNKNOWN',{},2);check('allowed');s.advance();s.message();check('allowed');
    s.advance();s.event('GROUP_MEMBER_ADD',{union_openid:'B'.repeat(32)});check('conflict');
    s.advance(16000);const stale=s.reader.checkMany(['bob']);expect(stale.available).toBe(false);expect(stale.accounts.get('bob')).toMatchObject({state:'conflict',allowed:false,confirmedAt:null});
  });
  it('reports disabled/observe mode without manufacturing grants',async()=>{
    for(const mode of ['off','observe'] as const){const s=await setup(mode);s.bind();s.message();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");const admin=await s.browser('kanban_session=fixture-alice');
      const data=(await s.get(admin,'/api/v2/admin/users?access=allowed')).json();expect(data.total).toBe(mode==='off'?0:1);expect(data.admission).toMatchObject({mode,available:mode!=='off'});
    }
  });
  it('saves a newcomer before registration, then automatically admits the first QQ login',async()=>{
    const s=await setup();s.event('GROUP_MEMBER_ADD');expect(s.site.prepare("SELECT count(*) n FROM external_identities").get()).toEqual({n:0});
    const guest=await s.browser();expect((await s.get(guest,'/api/v2/activities')).statusCode).toBe(403);
    const start=await s.post(guest,'/api/v2/auth/qq/start',{mode:'login',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION,returnTo:'/me/music'});
    expect(start.statusCode).toBe(200);const state=new URL(start.json().authorizeUrl).searchParams.get('state')!;
    expect((await s.get(guest,'/auth/qq/callback?'+new URLSearchParams({state,code:'synthetic'}))).statusCode).toBe(303);
    const status=(await s.get(guest,'/api/v2/auth/qq/status')).json();
    const finish=await s.post(guest,'/api/v2/auth/qq/finish',{attemptId:status.attemptId,confirm:true});expect(finish.statusCode).toBe(200);
    const member=await s.browser(String(finish.headers['set-cookie']).split(';')[0]);expect(member.groupAccess).toMatchObject({state:'allowed',allowed:true});
    expect((await s.get(member,'/api/v2/me/music')).statusCode).toBe(200);
  });
  it('revokes every existing device and all legacy/public/music entrances; logout remains closed to data',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');const first=await s.browser('kanban_session=fixture-bob');
    s.site.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('second'),'bob','before');const second=await s.browser('kanban_session=second');
    expect((await s.get(first,'/api/v2/me/music')).statusCode).toBe(200);s.advance();s.event('GROUP_MEMBER_REMOVE',{union_openid:undefined});
    for(const b of[first,second])for(const url of['/api/v2/activities','/api/v2/music','/api/v2/me/music','/api/v2/search?q=x','/api/events','/music/api/state','/api/public/v1/activities','/api/v2/nonexistent'])expect((await s.get(b,url)).statusCode,url).toBe(403);
    expect((await s.browser(first.cookie)).groupAccess.state).toBe('removed');const denied=await s.post(first,'/music/api/save',{});expect(denied.statusCode).toBe(403);expect(denied.json().message).toContain('看板');expect(denied.json().message).not.toContain('面板');
    const logout=await s.post(second,'/api/v2/auth/logout',{confirm:true});expect(logout.statusCode).toBe(200);const guest=await s.browser();expect((await s.get(guest,'/api/v2/activities')).statusCode).toBe(403);
    expect(s.site.prepare("SELECT count(*) n FROM panel_blocked_visits WHERE user_id='bob'").get()).toMatchObject({n:expect.any(Number)});
  });
  it('retains REMOVE before first registration and never accepts a late message as rejoining',async()=>{
    const s=await setup();s.event('GROUP_MEMBER_ADD');s.advance();s.event('GROUP_MEMBER_REMOVE');s.advance();s.message();s.bind();expect(s.reader.check('bob')?.state).toBe('removed');
    s.advance();s.event('GROUP_MEMBER_ADD');expect(s.reader.check('bob')?.allowed).toBe(true);
  });
  it('retains grants and their confirmation time through gaps, READY and reconnection',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');const confirmed=s.reader.checkMany(['bob']).accounts.get('bob')!.confirmedAt;
    s.advance();s.event('UNKNOWN',{},2);expect(s.reader.check('bob')?.allowed).toBe(true);
    s.advance();s.event('READY');expect(s.reader.check('bob')?.allowed).toBe(true);
    s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});expect(s.reader.check('bob')?.state).toBe('unavailable');
    const offline=s.reader.checkMany(['bob']);expect(offline.available).toBe(false);expect(offline.accounts.get('bob')).toMatchObject({state:'allowed',allowed:true,confirmedAt:confirmed});
    s.advance();s.store.state({connected:true,last_ack:null,last_ready:null,sequence:null,reconnects:1});expect(s.reader.check('bob')?.allowed).toBe(true);
    expect(s.reader.checkMany(['bob']).accounts.get('bob')!.confirmedAt).toBe(confirmed);expect(s.store.snapshot()).toMatchObject({source:{gap:1,reconciliation_required:1}});
  });
  it('lists durable admitted accounts while offline or stale, without serving protected data',async()=>{
    const s=await setup();s.bind();s.message();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");
    const admin=await s.browser('kanban_session=fixture-alice'),member=await s.browser('kanban_session=fixture-bob');
    s.advance(16000);const stale=(await s.get(admin,'/api/v2/admin/users?access=allowed')).json();expect(stale.total).toBe(1);expect(stale.admission.available).toBe(false);
    expect((await s.get(member,'/api/v2/me/music')).statusCode).toBe(503);
    s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:1});
    const offline=(await s.get(admin,'/api/v2/admin/users?access=allowed')).json();expect(offline.users.map((u:{id:string})=>u.id)).toEqual(['bob']);expect(offline.admission.available).toBe(false);
    s.advance();s.store.state({connected:true,last_ack:null,last_ready:null,sequence:null,reconnects:1});expect((await s.get(member,'/api/v2/me/music')).statusCode).toBe(200);
    s.advance();s.event('GROUP_MEMBER_REMOVE');s.store.state({connected:false,last_ack:null,last_ready:null,sequence:null,reconnects:2});
    expect((await s.get(admin,'/api/v2/admin/users?access=allowed')).json().total).toBe(0);
  });
  it('rejects stale, pending, replaced, wrong-scope and disconnected status',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');const original=readFileSync(s.store.statusPath,'utf8');
    s.advance(16000);expect(s.reader.check('bob')?.state).toBe('unavailable');s.store.heartbeat();expect(s.reader.check('bob')?.allowed).toBe(true);
    writeFileSync(s.store.statusPath,JSON.stringify({...JSON.parse(original),healthy:false}));expect(s.reader.check('bob')?.state).toBe('unavailable');s.store.heartbeat();
    const wrong=createGroupAdmission(s.site,{...s.settings,clientId:'54321'},()=>new Date());expect(wrong.check('bob')?.state).toBe('qq_required');
    chmodSync(s.store.statusPath,0o644);expect(s.reader.check('bob')?.state).toBe('unavailable');chmodSync(s.store.statusPath,0o600);
    const saved=s.store.statusPath+'.saved';writeFileSync(saved,original,{mode:0o600});rmSync(s.store.statusPath);symlinkSync(saved,s.store.statusPath);expect(s.reader.check('bob')?.state).toBe('unavailable');rmSync(s.store.statusPath);
  });
  it('fences a delayed response if REMOVE arrives while the request is in flight',async()=>{
    let enter!:()=>void,release!:()=>void;const entered=new Promise<void>(r=>enter=r),wait=new Promise<void>(r=>release=r);
    const s=await setup('enforce',app=>app.get('/api/v2/slow-group',async()=>{enter();await wait;return{privateResult:'hidden'};}));s.bind();s.event('GROUP_MEMBER_ADD');const b=await s.browser('kanban_session=fixture-bob');const request=s.get(b,'/api/v2/slow-group');await entered;s.advance();s.event('GROUP_MEMBER_REMOVE');release();const response=await request;expect(response.statusCode).toBe(403);expect(response.body).not.toContain('privateResult');
  });
  it('keeps blacklist priority over admission and administrator recovery',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');s.site.exec("INSERT INTO panel_blacklist VALUES('bob',1,1,'before');INSERT INTO user_admin_roles VALUES('bob',1,1,'before')");const b=await s.browser('kanban_session=fixture-bob');expect((await s.get(b,'/api/v2/me/music')).json().code).toBe('ACCOUNT_BLOCKED');expect((await s.get(b,'/api/v2/admin/users')).json().code).toBe('ACCOUNT_BLOCKED');
  });
  it('preserves verified admin management without a URL/header bypass',async()=>{
    const s=await setup();s.site.exec("INSERT INTO user_admin_roles VALUES('alice',1,1,'before')");const admin=await s.browser('kanban_session=fixture-alice'),b=await s.browser('kanban_session=fixture-bob');
    expect((await s.get(admin,'/api/v2/admin/users')).statusCode).toBe(200);expect((await s.get(b,'/api/v2/admin/users',{'x-admin':'1'})).statusCode).toBe(403);
    const guest=await s.browser();expect((await s.post(guest,'/api/v2/admin/login',{key:'R'.repeat(32),confirm:true})).statusCode).toBe(200);
    const denied=await s.get(admin,'/api/v2/me/music');expect(denied.statusCode).toBe(403);expect(denied.json().message).not.toContain('面板');expect((await s.get(admin,'/api/v2/admin/blocked-visits')).statusCode).toBe(200);
  });
  it('does not enforce or log group denials in off/observe mode',async()=>{
    for(const mode of['off','observe'] as const){const s=await setup(mode),b=await s.browser('kanban_session=fixture-bob');expect((await s.get(b,'/api/v2/me/music')).statusCode).toBe(200);expect(s.site.prepare('SELECT count(*) n FROM panel_blocked_visits').get()).toEqual({n:0});}
  });
  it('fails closed on identity conflicts, duplicate conflicts and unavailable storage',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');s.advance();s.event('GROUP_MEMBER_ADD',{union_openid:'B'.repeat(32)});expect(s.reader.check('bob')?.state).toBe('conflict');
    const db=new Database(s.store.path);db.exec('DROP TABLE observation_events');db.close();expect(s.reader.check('bob')?.allowed).toBe(false);
  });
  it('backs up independent observation history without restoring website authority',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');
    const backups=createPairedBackups(s.site,erasureJournal(s.site),()=>new Date('2026-12-15T12:01:00Z'),s.reader.snapshot)!;
    const saved=backups.capture(), folder=join(s.root,'paired-backups',saved.id);
    const opened=openPairedBackup(folder);try{expect(opened.manifest).toMatchObject({version:3,membership:'independent_non_authoritative'});expect(opened.manifest.files.some(f=>f.path==='membership.sqlite3')).toBe(true);}finally{opened.db.close();}
    const copy=new Database(join(folder,'membership.sqlite3'),{readonly:true});try{expect(copy.pragma('integrity_check',{simple:true})).toBe('ok');expect(copy.prepare('SELECT count(*) n FROM observation_events').get()).toEqual({n:1});}finally{copy.close();}
  });
  it('waits for a trustworthy message when ADD has no application identity',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD',{union_openid:undefined});expect(s.reader.check('bob')?.state).toBe('pending');
    s.advance();s.message();expect(s.reader.check('bob')?.allowed).toBe(true);
  });
  it('rejects conflicting duplicate receipts and resolves simultaneous departure before a later rejoin',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');
    s.store.record({op:0,t:'GROUP_MEMBER_ADD',s:2,id:'event-1',d:{group_openid:s.store.config.group,member_openid:'person',timestamp:Math.floor(new Date('2026-12-15T12:00:00.400Z').getTime()/1000),union_openid:'B'.repeat(32)}});
    expect(s.reader.check('bob')?.state).toBe('conflict');
    const other=await setup();other.bind();other.event('GROUP_MEMBER_ADD');other.event('GROUP_MEMBER_REMOVE');other.event('GROUP_MEMBER_ADD');expect(other.reader.check('bob')?.state).toBe('removed');
    other.advance();other.event('GROUP_MEMBER_ADD');expect(other.reader.check('bob')?.allowed).toBe(true);
  });
  it('retains grants across actual bot process and API reader restart without a new message',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');expect(s.reader.check('bob')?.allowed).toBe(true);s.advance();s.store.close();
    const now=s.now(), restarted=new MemberObservation(s.store.config,createBotObserver(()=>{}),s.now);cleanups.push(()=>restarted.close());
    expect(s.reader.checkMany(['bob']).accounts.get('bob')?.allowed).toBe(true);
    restarted.state({connected:true,last_ack:null,last_ready:null,sequence:null,reconnects:0});expect(s.reader.check('bob')?.allowed).toBe(true);
    expect(createGroupAdmission(s.site,s.settings,s.now).check('bob')?.allowed).toBe(true);
    restarted.record({op:0,t:'GROUP_MESSAGE_CREATE',s:1,id:'post-restart',d:{group_openid:s.store.config.group,timestamp:Math.floor(now.getTime()/1000),author:{member_openid:'person',union_openid:'A'.repeat(32)}}});
    expect(s.reader.check('bob')?.allowed).toBe(true);
  });
  it('uses a fixed activation boundary instead of the latest process recovery time',async()=>{
    const s=await setup();s.bind();s.store.close();s.advance(400);
    const fixed=createGroupAdmission(s.site,{...s.settings,since:s.now().toISOString()},s.now);
    const restarted=new MemberObservation(s.store.config,createBotObserver(()=>{}),s.now);cleanups.push(()=>restarted.close());restarted.state({connected:true,sequence:null,last_ack:null,last_ready:null,reconnects:0});
    const record=(sequence:number)=>restarted.record({op:0,t:'GROUP_MEMBER_ADD',s:sequence,id:'boundary-'+sequence,d:{group_openid:s.store.config.group,member_openid:'person',union_openid:'A'.repeat(32),timestamp:Math.floor(s.now().getTime()/1000)}});
    record(1);expect(s.reader.check('bob')?.allowed).toBe(true);expect(fixed.check('bob')?.state).toBe('pending');s.advance();record(2);expect(fixed.check('bob')?.allowed).toBe(true);
  });
  it('never revives evidence recorded before the initial fixed activation',async()=>{
    const s=await setup();s.bind();s.event('GROUP_MEMBER_ADD');s.advance();
    const settings={...s.settings,since:s.now().toISOString()},reader=createGroupAdmission(s.site,settings,s.now);
    expect(reader.check('bob')?.state).toBe('pending');s.event('READY');s.advance();s.event('UNKNOWN',{},2);expect(reader.check('bob')?.state).toBe('pending');
    s.message();expect(reader.check('bob')?.allowed).toBe(true);
  });
  it('validates explicit startup scope and disabled defaults',()=>{expect(groupAdmissionConfig({})).toBeUndefined();expect(()=>groupAdmissionConfig({REBUILD_GROUP_ACCESS_MODE:'enforce'})).toThrow();});
});
