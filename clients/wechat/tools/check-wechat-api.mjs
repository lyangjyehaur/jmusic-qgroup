import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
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
 const boardPath=(browser,path)=>browser.boardId&&/^\/(?:activities(?:\/|$)|activity-plans$|music(?:\/|$)|anime(?:\/|$)|me\/(?:music|anime|activities|todos)(?:\/|$))/.test(path)?'/groups/'+browser.boardId+path:path
 const privateRead=async(browser,path)=>{path=boardPath(browser,path);const r=await s.app.inject({url:'/api/v2'+path,headers:{cookie:browser.cookie,'x-account-scope':browser.viewer.scope}});assert.equal(r.statusCode,200,r.body);return r.json()}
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
 const originals=s.db.prepare('SELECT * FROM group_memberships ORDER BY rowid').all()
 const choices=await s.app.inject({url:'/api/v2/boards',headers:{cookie:standalone.cookie,'x-account-scope':standalone.viewer.scope}});assert.equal(choices.statusCode,200,choices.body);assert.deepEqual(choices.json().groups,[])
 const board=await s.app.inject({method:'POST',url:'/api/v2/boards',payload:{name:'微信用戶自己的看板',confirm:true},headers:{cookie:standalone.cookie,origin,'x-account-scope':standalone.viewer.scope,'x-csrf-token':standalone.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()}});assert.equal(board.statusCode,200,board.body);standalone.boardId=board.json().id
 const boardSession=await s.app.inject({url:'/api/v2/groups/'+standalone.boardId+'/session',headers:{cookie:standalone.cookie,'x-account-scope':standalone.viewer.scope}});assert.equal(boardSession.statusCode,200,boardSession.body);standalone.groupScope=boardSession.json().scope;standalone.viewer.musicEpoch=boardSession.json().musicEpoch
 assert.deepEqual(s.db.prepare('SELECT * FROM group_memberships WHERE group_id<>? ORDER BY rowid').all(standalone.boardId),originals)
 for(const path of ['/me/music','/me/anime','/me/songs'])await privateRead(standalone,path)
 const standaloneWrite=async(method,path,payload)=>{const r=await s.app.inject({method,url:'/api/v2'+boardPath(standalone,path),payload,headers:{cookie:standalone.cookie,origin,'x-account-scope':standalone.viewer.scope,'x-group-scope':standalone.groupScope,'x-csrf-token':standalone.viewer.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01','idempotency-key':randomUUID()}});assert.equal(r.statusCode,200,r.body);return r.json()}
 const profile=await privateRead(standalone,'/me/music');assert.ok(before.selections.length)
 const catalog=await standaloneWrite('POST','/me/music/entries',{command:'create',profileId:profile?.id||null,musicEpoch:standalone.viewer.musicEpoch,confirm:true,kind:'sub',name:'独立音乐喜好',category:'音乐'})
 const ownCatalog=await privateRead(standalone,'/music/catalog');assert.ok(ownCatalog.entries.length)
 const currentProfile=await privateRead(standalone,'/me/music')
 await standaloneWrite('PUT','/me/music',{profileId:currentProfile?.id||null,musicEpoch:standalone.viewer.musicEpoch,revision:currentProfile?.revision||0,selections:[{entryId:ownCatalog.entries[0].id,level:2}]})
 const savedMusic=await privateRead(standalone,'/me/music');assert.equal(savedMusic.selections.length,1);assert.equal(savedMusic.selections[0].level,2)
 for(const path of ['/me/todos','/me/activities','/activities'])await privateRead(standalone,path)
 const anime=await privateRead(standalone,'/anime?excludeRemoved=1');assert.ok(anime.entries.length);assert.ok(anime.entries.every(entry=>entry.viewerCount===null||entry.viewerCount===0));assert.deepEqual((await privateRead(standalone,'/me/anime')).preferences,[])
 const plan=await standaloneWrite('POST','/activity-plans',{action:'create',round:{title:'微信独立账号隔离验证',category:'约K',location:'',description:'',deadline:'',privateNames:true,mode:'interest',range:'2030 年'}});assert.ok(plan.id)
 const replay=await write(standaloneGuest,'finish',body);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.headers['set-cookie'],created.headers['set-cookie'])
 const secondGuest=await read(),secondId=randomUUID(),again=await write(secondGuest,'start',{requestId:secondId,code:'isolated-other-device-code',confirm:true,acceptPrivacy:true,privacyVersion:secondGuest.viewer.privacyVersion});assert.equal(again.statusCode,200,again.body);assert.equal(again.json().status,'ready')
 const second=await write(secondGuest,'finish',{requestId:secondId,confirm:true});assert.equal(second.statusCode,200,second.body);assert.equal(second.json().scope,standalone.viewer.scope)
 const secondMember=await read(String(second.headers['set-cookie']).split(';')[0]);secondMember.boardId=standalone.boardId;assert.deepEqual(await privateRead(secondMember,'/me/music'),savedMusic)
 assert.equal(s.db.prepare('SELECT count(*) n FROM users').get().n,users+1);assert.equal(s.db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0);assert.deepEqual(await privateRead(member,'/me/music'),before)
 const source=process.env.QGROUP_API_SOURCE,require=createRequire(join(source,'package.json')),Database=require('better-sqlite3'),restored=new Database(s.db.serialize());restored.pragma('foreign_keys=ON')
 const {createGroupApplication}=await import(pathToFileURL(join(source,'apps/api/src/group-application.ts')).href)
 const restart=createGroupApplication({db:restored,origin,now:()=>new Date(s.status.capturedAt),sessionCookie:{name:'kanban_mini_preview',path:'/mini-preview/'},wechat:{clientId,exchange:async()=>({subject:currentSubject}),checkText:async()=>({suggest:'pass',traceId:'isolated'})},pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false,activityBot:{enabled:false},songSearch:s.noExternal,songArtwork:s.noExternal,animePosterFetcher:s.noExternal,playlistParser:s.noExternal}).app
 try{await restart.ready();const session=await restart.inject({url:'/api/v2/session',headers:{cookie:standalone.cookie}});assert.equal(session.statusCode,200);assert.equal(session.json().scope,standalone.viewer.scope);const boards=await restart.inject({url:'/api/v2/boards',headers:{cookie:standalone.cookie,'x-account-scope':standalone.viewer.scope}});assert.equal(boards.statusCode,200);assert.equal(boards.json().groups[0].id,standalone.boardId);const music=await restart.inject({url:'/api/v2/groups/'+standalone.boardId+'/me/music',headers:{cookie:standalone.cookie,'x-account-scope':standalone.viewer.scope}});assert.equal(music.statusCode,200);assert.deepEqual(music.json(),savedMusic);assert.deepEqual(restored.pragma('foreign_key_check'),[])}finally{await restart.close();restored.close()}
 assert.equal(s.db.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(s.db.pragma('foreign_key_check'),[])
 console.log(JSON.stringify({passed:true,checks:['schema22 existing-account binding','stable scope, nickname, music epoch and permissions','unchanged existing music and website session','standalone registration without website or QQ login','new private board does not weaken original membership','standalone libraries, todos and activity reads','new board music edits and activity-plan creation','creation replay and another-device login keep one account and preferences','serialized SQLite restoration and API restart preserve account, board and preferences','one new standalone user and no bot delivery','distinct staging cookie'],snapshotCapturedAt:s.status.capturedAt,latestProductionAcceptance:false,provider:'simulated; no external I/O',apiEntrypoint:s.apiEntrypoint},null,2))
}finally{await s.app.close();s.db.close()}
