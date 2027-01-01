import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {isolatedAPI} from './isolated-api.mjs'
assert.ok(process.env.QGROUP_API_SOURCE,'Set QGROUP_API_SOURCE to the WeChat API worktree being verified')
const origin='https://kanban.danndann.cn',clientId='wx1234567890abcdef',subject='isolated-wechat-openid'
let currentSubject=subject
const s=await isolatedAPI(origin,{wechat:{clientId,exchange:async()=>({subject:currentSubject}),checkText:async()=>({suggest:'pass',traceId:'isolated'})},sessionCookie:{name:'kanban_mini_preview',path:'/mini-preview/'},wechatPublicPath:'/mini-preview'})
try{
 await s.app.ready()
 const read=async(cookie='')=>{const r=await s.app.inject({url:'/api/v2/session',headers:{cookie}});assert.equal(r.statusCode,200);return {cookie:String(r.headers['set-cookie']??cookie).split(';')[0],viewer:r.json()}}
 const member=await read('kanban_mini_preview='+s.token),guest=await read();assert.equal(member.viewer.authenticated,true);assert.equal(guest.viewer.authenticated,false)
 const users=s.db.prepare('SELECT count(*) n FROM users').get().n
 const privateRead=async(browser,path)=>{const r=await s.app.inject({url:'/api/v2'+path,headers:{cookie:browser.cookie,'x-account-scope':browser.viewer.scope}});assert.equal(r.statusCode,200,r.body);return r.json()}
 const before=await privateRead(member,'/me/music')
 const write=async(browser,path,payload)=>s.app.inject({method:'POST',url:'/api/v2/auth/wechat/'+path,payload,headers:{cookie:browser.cookie,origin,'x-account-scope':browser.viewer.scope,'x-csrf-token':browser.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'}})
 const requestId=randomUUID(),start=await write(guest,'start',{requestId,code:'isolated-test-code',confirm:true,acceptPrivacy:true,privacyVersion:guest.viewer.privacyVersion});assert.equal(start.statusCode,200,start.body);assert.equal(start.json().status,'unbound');assert.ok(start.json().bindingUrl.startsWith(origin+'/mini-preview/auth/wechat/bind#'))
 const pairing=Object.fromEntries(new URLSearchParams(new URL(start.json().bindingUrl).hash.slice(1)))
 const bind=await write(member,'bind',{...pairing,confirm:true,acceptPrivacy:true,privacyVersion:member.viewer.privacyVersion});assert.equal(bind.statusCode,200,bind.body)
 const finish=await write(guest,'finish',{requestId,confirm:true});assert.equal(finish.statusCode,200,finish.body)
 const mini=await read(String(finish.headers['set-cookie']).split(';')[0]);assert.equal(mini.viewer.scope,member.viewer.scope);assert.equal(mini.viewer.nickname,member.viewer.nickname);assert.equal(mini.viewer.musicEpoch,member.viewer.musicEpoch);assert.equal(mini.viewer.administrator,member.viewer.administrator)
 assert.deepEqual(await privateRead(mini,'/me/music'),before);assert.deepEqual(await privateRead(member,'/me/music'),before)
 assert.equal(s.db.prepare('SELECT count(*) n FROM users').get().n,users);assert.equal(s.db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0)
 currentSubject='isolated-standalone-wechat-openid'
 const standaloneGuest=await read(),standaloneId=randomUUID(),started=await write(standaloneGuest,'start',{requestId:standaloneId,code:'isolated-standalone-code',confirm:true,acceptPrivacy:true,privacyVersion:standaloneGuest.viewer.privacyVersion});assert.equal(started.statusCode,200,started.body);assert.equal(started.json().status,'unbound')
 const body={requestId:standaloneId,confirm:true,createAccount:true,nickname:'微信独立用戶',acceptPrivacy:true,privacyVersion:standaloneGuest.viewer.privacyVersion},created=await write(standaloneGuest,'finish',body);assert.equal(created.statusCode,200,created.body)
 const standalone=await read(String(created.headers['set-cookie']).split(';')[0]);assert.equal(standalone.viewer.authenticated,true);assert.equal(standalone.viewer.nickname,body.nickname);assert.equal(standalone.viewer.qq.bound,false);assert.equal(standalone.viewer.administrator,false);assert.equal(standalone.viewer.privacyAccepted,true)
 for(const path of ['/me/music','/me/anime','/me/songs'])await privateRead(standalone,path)
 const gated=await s.app.inject({url:'/api/v2/activities',headers:{cookie:standalone.cookie,'x-account-scope':standalone.viewer.scope}})
 assert.equal(gated.statusCode,standalone.viewer.musicAccess.enabled?403:200,gated.body);if(gated.statusCode===403)assert.equal(gated.json().code,'MUSIC_ACCESS_REQUIRED')
 const standaloneWrite=async(method,path,payload)=>{const r=await s.app.inject({method,url:'/api/v2'+path,payload,headers:{cookie:standalone.cookie,origin,'x-account-scope':standalone.viewer.scope,'x-csrf-token':standalone.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()}});assert.equal(r.statusCode,200,r.body);return r.json()}
 const profile=await privateRead(standalone,'/me/music');assert.ok(before.selections.length)
 await standaloneWrite('PUT','/me/music',{profileId:profile?.id||null,musicEpoch:standalone.viewer.musicEpoch,revision:profile?.revision||0,selections:[{entryId:before.selections[0].entryId,level:2}]})
 const savedMusic=await privateRead(standalone,'/me/music');assert.equal(savedMusic.selections.length,1);assert.equal(savedMusic.selections[0].level,2)
 for(const path of ['/me/todos','/me/activities','/activities'])await privateRead(standalone,path)
 const anime=await privateRead(standalone,'/anime?excludeRemoved=1');assert.ok(anime.entries.length)
 await standaloneWrite('POST','/me/anime',{command:'watch',entryId:anime.entries[0].id,status:'watching',liking:2,progress:0,revision:0});assert.equal((await privateRead(standalone,'/me/anime')).preferences.length,1)
 const plan=await standaloneWrite('POST','/activity-plans',{action:'create',round:{title:'微信独立账号隔离验证',category:'约K',location:'',description:'',deadline:'',privateNames:true,mode:'interest',range:'2030 年'}});assert.ok(plan.id)
 const replay=await write(standaloneGuest,'finish',body);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.headers['set-cookie'],created.headers['set-cookie'])
 const secondGuest=await read(),secondId=randomUUID(),again=await write(secondGuest,'start',{requestId:secondId,code:'isolated-other-device-code',confirm:true,acceptPrivacy:true,privacyVersion:secondGuest.viewer.privacyVersion});assert.equal(again.statusCode,200,again.body);assert.equal(again.json().status,'ready')
 const second=await write(secondGuest,'finish',{requestId:secondId,confirm:true});assert.equal(second.statusCode,200,second.body);assert.equal(second.json().scope,standalone.viewer.scope)
 const secondMember=await read(String(second.headers['set-cookie']).split(';')[0]);assert.deepEqual(await privateRead(secondMember,'/me/music'),savedMusic)
 assert.equal(s.db.prepare('SELECT count(*) n FROM users').get().n,users+1);assert.equal(s.db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0);assert.deepEqual(await privateRead(member,'/me/music'),before)
 assert.equal(s.db.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(s.db.pragma('foreign_key_check'),[])
 console.log(JSON.stringify({passed:true,checks:['schema22 existing-account binding','stable scope, nickname, music epoch and permissions','unchanged existing music and website session','standalone registration without website or QQ login','existing required-interest gate remains until preferences are saved','standalone libraries, todos and activity reads','standalone music and anime edits and activity-plan creation','creation replay and another-device login keep one account and preferences','one new standalone user and no bot delivery','distinct staging cookie'],snapshotCapturedAt:s.status.capturedAt,latestProductionAcceptance:false,provider:'simulated; no external I/O',apiEntrypoint:s.apiEntrypoint},null,2))
}finally{await s.app.close();s.db.close()}
