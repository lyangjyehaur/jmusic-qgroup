import {afterEach,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {openDatabase,migrateGroupIsolation} from '@qgroup/database';
import {PRIVACY_VERSION} from '@qgroup/contracts';
import {createApp,hash} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {fixture} from '../testsupport/fixture';
import {wechatContentParts} from './wechat-content-safety';
import {wechatProvider} from './wechat-provider';

const origin='https://kanban.danndann.cn',clientId='wx1234567890abcdef',subject='isolated-openid';
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();vi.restoreAllMocks()});
async function setup(grouped=false){
 const db=openDatabase(':memory:');fixture(db);
 if(grouped)migrateGroupIsolation(db,{sourceId:'content-safety-test',groupId:'g_'+'a'.repeat(32),name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:test'});
 const checkText=vi.fn(async(_openid:string,_content:string,_scene:1|3|4)=>({suggest:'pass' as 'pass'|'risky'|'review',traceId:'isolated'}));
 const options={db,origin,csrfSecret:'stable-test-secret',wechat:{clientId,exchange:async()=>({subject}),checkText},now:()=>new Date('2027-01-01T00:00:00Z')};
 const app=grouped?createGroupRehearsalApp(options).app:createApp(options);await app.ready();closes.push(async()=>{await app.close();db.close()});
 const read=async(cookie='')=>{const r=await app.inject({url:'/api/v2/session',headers:{cookie}});expect(r.statusCode,r.body).toBe(200);return{cookie:String(r.headers['set-cookie']||cookie).split(';')[0]!,viewer:r.json()}};
 const write=(browser:Awaited<ReturnType<typeof read>>,route:string,payload:object)=>app.inject({method:'POST',url:'/api/v2/auth/wechat/'+route,payload,headers:{cookie:browser.cookie,origin,'x-account-scope':browser.viewer.scope,'x-csrf-token':browser.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'}});
 const bind=async()=>{const guest=await read(),alice=await read('kanban_session=fixture-alice'),requestId=randomUUID();const start=await write(guest,'start',{requestId,code:'isolated-code',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});expect(start.statusCode,start.body).toBe(200);const pair=Object.fromEntries(new URLSearchParams(new URL(start.json().bindingUrl).hash.slice(1)));expect((await write(alice,'bind',{...pair,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION})).statusCode).toBe(200);const result=await write(guest,'finish',{requestId,confirm:true});expect(result.statusCode,result.body).toBe(200);return read(String(result.headers['set-cookie']).split(';')[0])};
 const rename=async(browser:Awaited<ReturnType<typeof read>>,extra:Record<string,string>={})=>{const h={cookie:browser.cookie,origin,'x-account-scope':browser.viewer.scope,'x-csrf-token':browser.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01',...extra};const current=await app.inject({url:'/api/v2/me/profile',headers:h});expect(current.statusCode,current.body).toBe(200);return app.inject({method:'PUT',url:'/api/v2/me/profile',headers:{...h,'idempotency-key':randomUUID()},payload:{nickname:'待安全核对的称呼',revision:current.json().revision}})};
 return {db,app,read,write,bind,rename,checkText};
}
it.each([false,true])('moderates an authenticated new mini session even with no client header (grouped=%s)',async grouped=>{
 const s=await setup(grouped),member=await s.bind();expect(member.cookie).toContain('=wx1.'+subject+'.');
 const changed=await s.rename(member);expect(changed.statusCode,changed.body).toBe(200);expect(s.checkText).toHaveBeenCalledWith(subject,'待安全核对的称呼',1);
});
it('requires current explicit text-processing consent before contacting the provider',async()=>{
 const s=await setup(),member=await s.bind(),before=s.db.serialize();const result=await s.rename(member,{'x-wechat-content-privacy-version':'old'});expect(result.statusCode,result.body).toBe(400);expect(result.json().code).toBe('WECHAT_CONTENT_CONSENT_REQUIRED');expect(s.checkText).not.toHaveBeenCalled();expect(s.db.serialize()).toEqual(before);
});
it('checks the stored draft again before publication without resubmitted text',async()=>{
 const s=await setup(),member=await s.bind(),website=await s.read('kanban_session=fixture-alice');const headers={cookie:website.cookie,origin,'x-account-scope':website.viewer.scope,'x-csrf-token':website.viewer.csrf,'idempotency-key':randomUUID()};
 const values={title:'旧稿待核对',category:'约K',location:'隔离本机',startsAt:'2030-01-03T18:00:00+08:00',deadline:'2030-01-02T18:00:00+08:00',capacity:12,description:'保存后待发布',durationHours:3,minimumParticipants:0,withdrawalDeadline:null,visibility:'public',timezone:'Asia/Shanghai',feePolicy:'费用规则',botEnabled:false,joinOwner:true};const draft=await s.app.inject({method:'POST',url:'/api/v2/activities/drafts',headers,payload:{values,clientIntent:randomUUID()}});expect(draft.statusCode,draft.body).toBe(200);const saved=draft.json();s.checkText.mockResolvedValueOnce({suggest:'risky',traceId:'isolated'});const before=s.db.serialize();
 const result=await s.app.inject({method:'POST',url:'/api/v2/activities/'+saved.id+'/draft/publish',headers:{cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()},payload:{revision:saved.revision,confirm:true,acceptConditions:true}});expect(result.statusCode,result.body).toBe(422);expect(s.checkText).toHaveBeenCalledWith(subject,expect.stringContaining('旧稿待核对'),3);expect(s.db.serialize()).toEqual(before);
});
it.each(['risky','review','unavailable'] as const)('leaves database, receipts and bot work unchanged when the provider says %s',async decision=>{
 const s=await setup(),member=await s.bind();const before=s.db.serialize();
 if(decision==='unavailable')s.checkText.mockRejectedValueOnce(Error('private-provider-body'));
 else s.checkText.mockResolvedValueOnce({suggest:decision,traceId:'isolated'});
 const result=await s.rename(member);expect(result.statusCode,result.body).toBe(decision==='unavailable'?503:422);expect(result.body).not.toContain('private-provider-body');expect(s.db.serialize()).toEqual(before);
});
it('does not moderate or change existing website requests',async()=>{
 const s=await setup(),member=await s.read('kanban_session=fixture-alice');s.checkText.mockRejectedValue(Error('must not call'));
 const result=await s.rename(member);expect(result.statusCode,result.body).toBe(200);expect(s.checkText).not.toHaveBeenCalled();
});
it('rejects a later unsafe import chunk before persisting any song or receipt',async()=>{
 const s=await setup(),member=await s.bind(),headers={cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'};
 const read=await s.app.inject({url:'/api/v2/me/songs',headers});expect(read.statusCode,read.body).toBe(200);
 const songs=Array.from({length:70},(_,i)=>({title:'歌'.repeat(80)+i,artist:'歌手',version:'原版',sourceId:null,durationMs:null}));
 s.checkText.mockResolvedValueOnce({suggest:'pass',traceId:'first'}).mockResolvedValueOnce({suggest:'risky',traceId:'second'});const before=s.db.serialize();
 const result=await s.app.inject({method:'POST',url:'/api/v2/me/songs',headers:{...headers,'idempotency-key':randomUUID()},payload:{command:'import',revision:read.json().revision,songs}});expect(result.statusCode,result.body).toBe(422);expect(s.checkText).toHaveBeenCalledTimes(2);expect(s.db.serialize()).toEqual(before);
});
it('cannot authenticate by changing the OpenID marker or borrow another linked identity',async()=>{
 const s=await setup(),member=await s.bind();const altered=member.cookie.replace(subject,'other-openid'),guest=await s.read(altered);expect(guest.viewer.authenticated).toBe(false);
 const token='wx1.other-openid.'+'a'.repeat(64);s.db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(token),'alice','2027-01-01');
 const wrong=await s.read('kanban_session='+token);expect((await s.rename(wrong)).statusCode).toBe(403);expect(s.checkText).not.toHaveBeenCalled();
});
it('checks new-account names independently of the removable client header',async()=>{
 const s=await setup(),guest=await s.read(),requestId=randomUUID();expect((await s.write(guest,'start',{requestId,code:'isolated-code',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION})).statusCode).toBe(200);
 s.checkText.mockResolvedValueOnce({suggest:'risky',traceId:'isolated'});const before=s.db.serialize();
 const result=await s.write(guest,'finish',{requestId,confirm:true,createAccount:true,nickname:'被拒绝的称呼',acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});expect(result.statusCode,result.body).toBe(422);expect(s.db.serialize()).toEqual(before);
});
it('preserves pending login tokens issued before the channel marker existed',async()=>{
 const s=await setup(),guest=await s.read(),alice=await s.read('kanban_session=fixture-alice'),requestId=randomUUID();const started=await s.write(guest,'start',{requestId,code:'isolated-code',confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});
 const attempt=s.db.prepare("SELECT id,return_path FROM login_attempts WHERE provider='wechat'").get() as {id:string;return_path:string};const state=JSON.parse(attempt.return_path);delete state.tokenVersion;s.db.prepare('UPDATE login_attempts SET return_path=? WHERE id=?').run(JSON.stringify(state),attempt.id);
 const pair=Object.fromEntries(new URLSearchParams(new URL(started.json().bindingUrl).hash.slice(1)));expect((await s.write(alice,'bind',{...pair,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION})).statusCode).toBe(200);
 const payload={requestId,confirm:true},first=await s.write(guest,'finish',payload),second=await s.write(guest,'finish',payload);expect(first.statusCode,first.body).toBe(200);expect(second.headers['set-cookie']).toBe(first.headers['set-cookie']);expect(String(first.headers['set-cookie'])).not.toContain('wx1.');expect((await s.read(String(first.headers['set-cookie']).split(';')[0])).viewer.authenticated).toBe(true);
});
it('checks every Unicode song and native registration field without including identity, links or secrets',()=>{
 const songs=Array.from({length:120},(_,i)=>({title:'𠮷'.repeat(24)+i,artist:'歌手',version:'原版',sourceId:'SECRET_SOURCE'}));
 const parts=wechatContentParts('/api/v2/me/songs',{command:'import',songs,secret:'SECRET_PROOF',url:'https://private.invalid'});const all=parts.map(p=>p.text).join('');expect(all).toContain(songs.at(-1)!.title);expect(all).not.toContain('SECRET');expect(all).not.toContain('private.invalid');expect(parts.every(p=>Array.from(p.text).length<=2400)).toBe(true);
 expect(wechatContentParts('/api/v2/activities/one/registration',{people:[{name:'同行',note:'报名备注',userId:'SECRET'}],previewToken:'SECRET'})).toEqual([{text:'同行\n报名备注',scene:4}]);
 expect(wechatContentParts('/api/v2/activities/one/attendees/person/registration',{name:'更正同行',note:'更正备注',reason:'更正原因'}).map(p=>p.text).join('')).toContain('更正原因');
 expect(wechatContentParts('/api/v2/me/privacy/erase',{secret:'SECRET',target:'both'})).toEqual([]);
});
it('uses normal stable-token caching and retries one invalid-token response without forced refresh',async()=>{
 let stable=0,checks=0;const fetcher=vi.fn<typeof fetch>(async(url,init)=>{if(String(url).includes('stable_token')){stable++;expect(JSON.parse(String(init?.body))).toMatchObject({force_refresh:false,grant_type:'client_credential'});return new Response(JSON.stringify({access_token:'token-'+stable,expires_in:7200}))}checks++;expect(JSON.parse(String(init?.body))).toEqual({openid:subject,content:'核对文字',scene:3,version:2});return new Response(JSON.stringify(checks===1?{errcode:40014}:{errcode:0,result:{suggest:'pass'},trace_id:'isolated'}))});
 const provider=wechatProvider({REBUILD_WECHAT_APP_ID:clientId,REBUILD_WECHAT_APP_SECRET:'a'.repeat(32)},fetcher)!;expect(await provider.checkText!(subject,'核对文字',3)).toEqual({suggest:'pass',traceId:'isolated'});await provider.checkText!(subject,'核对文字',3);expect(stable).toBe(2);expect(checks).toBe(3);
});
it('returns a committed board receipt after provider outage without creating another board',async()=>{
 const s=await setup(true),member=await s.bind(),headers={cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()},payload={name:'已确认的看板',confirm:true};
 const first=await s.app.inject({method:'POST',url:'/api/v2/boards',headers,payload});expect(first.statusCode,first.body).toBe(200);
 s.checkText.mockClear();s.checkText.mockRejectedValue(Error('provider offline'));const before=s.db.serialize();
 const replay=await s.app.inject({method:'POST',url:'/api/v2/boards',headers,payload});expect(replay.statusCode,replay.body).toBe(200);expect(replay.rawPayload).toEqual(first.rawPayload);expect(s.checkText).not.toHaveBeenCalled();expect(s.db.serialize()).toEqual(before);
 s.checkText.mockResolvedValue({suggest:'risky',traceId:'isolated'});const conflict=await s.app.inject({method:'POST',url:'/api/v2/boards',headers,payload:{...payload,name:'另一份未检查内容'}});expect(conflict.statusCode,conflict.body).toBe(422);expect(s.db.serialize()).toEqual(before);
});
it.each([false,true])('preserves a committed nickname receipt when later safety checks are unavailable (grouped=%s)',async grouped=>{
 const s=await setup(grouped),member=await s.bind(),headers={cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()};
 const current=await s.app.inject({url:'/api/v2/me/profile',headers});expect(current.statusCode,current.body).toBe(200);const payload={nickname:'已确认称呼',revision:current.json().revision};
 const first=await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers,payload});expect(first.statusCode,first.body).toBe(200);s.checkText.mockClear();s.checkText.mockRejectedValue(Error('provider offline'));const before=s.db.serialize();
 const replay=await s.app.inject({method:'PUT',url:'/api/v2/me/profile',headers,payload});expect(replay.statusCode,replay.body).toBe(200);expect(replay.rawPayload).toEqual(first.rawPayload);expect(s.checkText).not.toHaveBeenCalled();expect(s.db.serialize()).toEqual(before);
});
it('checks percent-encoded group writes and preserves a committed group receipt after outage',async()=>{
 const s=await setup(true),member=await s.bind(),group='g_'+'a'.repeat(32),headers={cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'};
 const details=await s.app.inject({url:'/api/v2/groups/'+group+'/session',headers});expect(details.statusCode,details.body).toBe(200);const h={...headers,'x-group-scope':details.json().scope,'idempotency-key':randomUUID()},payload={nickname:'编码路径称呼',revision:details.json().profile.revision},url='/api/v2/groups/%67_'+group.slice(2)+'/me/profile';
 s.checkText.mockResolvedValueOnce({suggest:'risky',traceId:'isolated'});const before=s.db.serialize();const refused=await s.app.inject({method:'PUT',url,headers:h,payload});expect(refused.statusCode,refused.body).toBe(422);expect(s.checkText).toHaveBeenCalledWith(subject,payload.nickname,1);expect(s.db.serialize()).toEqual(before);
 const first=await s.app.inject({method:'PUT',url,headers:h,payload});expect(first.statusCode,first.body).toBe(200);s.checkText.mockClear();s.checkText.mockRejectedValue(Error('provider offline'));const saved=s.db.serialize();
 const replay=await s.app.inject({method:'PUT',url,headers:h,payload});expect(replay.statusCode,replay.body).toBe(200);expect(replay.rawPayload).toEqual(first.rawPayload);expect(s.checkText).not.toHaveBeenCalled();expect(s.db.serialize()).toEqual(saved);
});
it.each(['oversized','invalid','private'] as const)('fails closed without disclosing provider data (%s)',async mode=>{
 const provider=wechatProvider({REBUILD_WECHAT_APP_ID:clientId,REBUILD_WECHAT_APP_SECRET:'a'.repeat(32)},async url=>new Response(String(url).includes('stable_token')?JSON.stringify({access_token:'SECRET_TOKEN',expires_in:7200}):mode==='oversized'?'x'.repeat(65537):mode==='invalid'?'invalid-json':JSON.stringify({errcode:87014,errmsg:'PRIVATE_PROVIDER_DETAIL'})))!;
 await expect(provider.checkText!(subject,'PRIVATE_USER_TEXT',1)).rejects.toMatchObject({code:'CONTENT_CHECK_UNAVAILABLE',status:503});
 try{await provider.checkText!(subject,'PRIVATE_USER_TEXT',1)}catch(error){expect(String(error)).not.toMatch(/SECRET|PRIVATE/)}
});

it.each([false,true])('returns a committed song import after a safety outage (grouped=%s)',async grouped=>{
 const s=await setup(grouped),member=await s.bind(),headers={cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()};
 const current=await s.app.inject({url:'/api/v2/me/songs',headers});expect(current.statusCode,current.body).toBe(200);
 const payload={command:'import',revision:current.json().revision,level:'yes',songs:[{title:'已保存歌曲',artist:'歌手',version:'原版',sourceId:null,durationMs:null}]};
 const first=await s.app.inject({method:'POST',url:'/api/v2/me/songs',headers,payload});expect(first.statusCode,first.body).toBe(200);
 s.checkText.mockClear();s.checkText.mockRejectedValue(Error('provider offline'));const before=s.db.serialize();
 const replay=await s.app.inject({method:'POST',url:'/api/v2/me/songs',headers,payload});expect(replay.statusCode,replay.body).toBe(200);expect(replay.rawPayload).toEqual(first.rawPayload);expect(s.checkText).not.toHaveBeenCalled();expect(s.db.serialize()).toEqual(before);
});
it.each([false,true])('returns a committed activity draft after a safety outage (grouped=%s)',async grouped=>{
 const s=await setup(grouped),member=await s.bind(),headers:Record<string,string>={cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()},group='g_'+'a'.repeat(32);
 if(grouped){const details=await s.app.inject({url:'/api/v2/groups/'+group+'/session',headers});expect(details.statusCode,details.body).toBe(200);headers['x-group-scope']=details.json().scope;}
 const url=grouped?'/api/v2/groups/'+group+'/activities/drafts':'/api/v2/activities/drafts',payload={values:{title:'已保存活动',category:'其他',location:'隔离地点',startsAt:'2027-01-03T18:00:00+08:00',deadline:'2027-01-03T16:00:00+08:00',capacity:10,botEnabled:false}};
 const first=await s.app.inject({method:'POST',url,headers,payload});expect(first.statusCode,first.body).toBe(200);
 s.checkText.mockClear();s.checkText.mockRejectedValue(Error('provider offline'));const before=s.db.serialize();
 const replay=await s.app.inject({method:'POST',url,headers,payload});expect(replay.statusCode,replay.body).toBe(200);expect(replay.rawPayload).toEqual(first.rawPayload);expect(s.checkText).not.toHaveBeenCalled();expect(s.db.serialize()).toEqual(before);
});
it('a committed receipt cannot restore suspended group access',async()=>{
 const s=await setup(true),member=await s.bind(),group='g_'+'a'.repeat(32),headers={cookie:member.cookie,origin,'x-account-scope':member.viewer.scope,'x-csrf-token':member.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()};
 const details=await s.app.inject({url:'/api/v2/groups/'+group+'/session',headers});expect(details.statusCode,details.body).toBe(200);const h={...headers,'x-group-scope':details.json().scope},payload={nickname:'原成功称呼',revision:details.json().profile.revision},url='/api/v2/groups/'+group+'/me/profile';
 expect((await s.app.inject({method:'PUT',url,headers:h,payload})).statusCode).toBe(200);s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(group);
 s.checkText.mockClear();s.checkText.mockRejectedValue(Error('provider offline'));const before=s.db.serialize();const replay=await s.app.inject({method:'PUT',url,headers:h,payload});expect(replay.statusCode,replay.body).toBe(404);expect(s.checkText).not.toHaveBeenCalled();expect(s.db.serialize()).toEqual(before);
});
