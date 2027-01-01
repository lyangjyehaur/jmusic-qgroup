import assert from 'node:assert/strict'
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import {typescriptPath} from './validate.mjs'
const require = createRequire(import.meta.url)
const ts = require(typescriptPath())
const root = resolve(dirname(new URL(import.meta.url).pathname), '..')
const checks = []
const check = async (name, job) => { await job(); checks.push(name) }
const storage = new Map()
let handler, lastPage
const calls = []
const app = { globalData: { viewer: null, token: '', account: null } }
const wx = {
 getAccountInfoSync(){ return { miniProgram: { envVersion: environment } } },
 getStorageSync: k => storage.get(k), setStorageSync: (k,v) => storage.set(k,structuredClone(v)), removeStorageSync:k=>storage.delete(k),
 getStorageInfoSync:()=>({keys:Array.from(storage.keys())}),getRandomValues:options=>options.success({randomValues:crypto.getRandomValues(new Uint8Array(options.length)).buffer}),
 request(options){ calls.push(options); handler(options) },
 showToast(){}, setNavigationBarTitle(){}, stopPullDownRefresh(){}, navigateTo(){}, redirectTo(){}, switchTab(){}, reLaunch(options){wx.lastLaunch=options.url},
 showModal(options){options.success({confirm:true})}, setClipboardData(options){wx.clipboard=options.data}, login(options){options.success({code:'temporary-wechat-code'})},
}
const cache=new Map()
let environment='develop'
let servicePackage=false
function load(file){
 file=resolve(root,file); if(!existsSync(file))file+='.ts'
 if(cache.has(file))return cache.get(file).exports
 const module={exports:{}};cache.set(file,module)
 const source=file.endsWith('/config-build.ts')&&servicePackage?'export const SERVICE_BUILD = true':readFileSync(file,'utf8')
 const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
 const context=vm.createContext({module,exports:module.exports,require:id=>id.startsWith('.')?load(resolve(dirname(file),id)):require(id),wx,getApp:()=>app,Page:definition=>{lastPage=definition},Component(){},App(){},console,Promise,Map,Set,Intl,Date,Math,Number,String,Error,Object,Array,JSON,Uint8Array})
 vm.runInContext(output,context,{filename:file});return module.exports
}
function page(name){const file=`miniprogram/pages/${name}/${name}.ts`;cache.delete(resolve(root,file));load(file);const definition=lastPage; const result={...definition,data:structuredClone(definition.data)};result.setData=values=>{for(const [key,value] of Object.entries(values)){const parts=key.split('.');let target=result.data;for(const part of parts.slice(0,-1))target=target[part];target[parts.at(-1)]=value}};return result}
const api=load('miniprogram/utils/request.ts')
api.setApiBase('http://127.0.0.1:5101')
const viewer={authenticated:true,scope:'account-a',csrf:'csrf-a',nickname:'本机测试',privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false}
const respond=(o,data,statusCode=200,cookies=[])=>o.success({statusCode,data,cookies})
handler=o=>respond(o,viewer)
await check('trial, release and service packages use the website API and ignore development overrides',async()=>{
 const saved=storage.get('qgroup:mini:api-base')
 try{
  for(const target of [{env:'trial',package:false},{env:'release',package:false},{env:'develop',package:true}]){
   environment=target.env;servicePackage=target.package;cache.clear()
   storage.set('qgroup:mini:api-base','https://kanban.danndann.cn/mini-preview')
   const service=load('miniprogram/utils/request.ts'),config=load('miniprogram/config.ts')
   assert.equal(config.DEVELOPMENT_SETTINGS,false);assert.equal(service.apiBase(),'https://kanban.danndann.cn')
   assert.throws(()=>service.setApiBase('http://localhost:5101'),/开发/)
   handler=o=>{assert.equal(o.url,'https://kanban.danndann.cn/api/v2/session');assert.equal(o.header.Cookie,undefined);respond(o,viewer)};await service.session(true)
   handler=o=>{assert.equal(o.header.Origin,'https://kanban.danndann.cn');assert.equal(o.url,'https://kanban.danndann.cn/api/v2/auth/wechat/start');respond(o,{ok:true})};await service.request({url:'/api/v2/auth/wechat/start',method:'POST',data:{}})
   assert.equal(page('settings').data.development,false);page('login').copyLogin();assert.equal(wx.clipboard,'https://kanban.danndann.cn/beta/login')
  }
 }finally{environment='develop';servicePackage=false;cache.clear();if(saved===undefined)storage.delete('qgroup:mini:api-base');else storage.set('qgroup:mini:api-base',saved);handler=o=>respond(o,viewer)}
})
await check('session authority and CSRF headers',async()=>{
 await api.session(true);handler=o=>{assert.equal(o.header['x-account-scope'],'account-a');assert.equal(o.header['x-csrf-token'],'csrf-a');assert.equal(o.header.Authorization,undefined);if(o.method==='POST')assert.equal(o.header.Origin,api.apiBase());respond(o,{ok:true})};await api.request({url:'/api/v2/activities'});await api.request({url:'/api/v2/activity-plans',method:'POST',data:{}})
})
await check('cookies merge across concurrent responses and stay partitioned by server',async()=>{
 const pending=[];handler=o=>pending.push(o)
 const one=api.request({url:'/api/v2/activities'}),two=api.request({url:'/api/v2/music/catalog'})
 respond(pending[0],{},200,['one=1; Path=/; HttpOnly']);respond(pending[1],{},200,['two=2; Path=/; HttpOnly']);await Promise.all([one,two])
 handler=o=>{assert.match(o.header.Cookie,/one=1/);assert.match(o.header.Cookie,/two=2/);respond(o,{})};await api.request({url:'/api/v2/activities'})
 api.setApiBase('http://localhost:5101');handler=o=>{assert.equal(o.header.Cookie,undefined);respond(o,viewer)};await api.session(true)
})
await check('switching server rejects stale responses',async()=>{
 let delayed;handler=o=>{delayed=o};const job=api.request({url:'/api/v2/activities'});api.setApiBase('http://127.0.0.1:5101');respond(delayed,{});await assert.rejects(job,/接口已变更/)
})
await check('production writes and arbitrary server settings remain disabled',async()=>{
 assert.throws(()=>api.setApiBase('https://untrusted.invalid'),/接口/)
 handler=o=>respond(o,viewer);await api.session(true)
 storage.set('qgroup:mini:api-base','https://kanban.danndann.cn');let called=false;handler=()=>{called=true};await assert.rejects(api.request({url:'/api/v2/activities/drafts',method:'POST',data:{}}),/允许范围/);assert.equal(called,false);storage.delete('qgroup:mini:api-base')
})
await check('HTTP failure keeps the server error message',async()=>{
 handler=o=>respond(o,{error:{code:'GROUP_ACCESS_REQUIRED',message:'群资格受限'}},403);await assert.rejects(api.request({url:'/api/v2/activities'}),e=>e.code==='GROUP_ACCESS_REQUIRED'&&e.message==='群资格受限')
})
await check('request ID is preserved without automatic POST retries',async()=>{
 let count=0;handler=o=>{count++;assert.equal(o.header['idempotency-key'],'550e8400-e29b-41d4-a716-446655440000');o.fail({})};await assert.rejects(api.request({url:'/api/v2/activities/drafts',method:'POST',data:{},requestId:'550e8400-e29b-41d4-a716-446655440000'}),/核对/);assert.equal(count,1)
})
await check('native form retains the original command on an unknown publish result',async()=>{
 const form=page('compose');form.scope='account-a';form.storageKey='test:compose';form.data.member=true;Object.assign(form.data,{date:'2030-01-01',time:'18:00',deadlineDate:'2030-01-01',deadlineTime:'16:00'});form.data.values.title='隔离边界案例';form.data.values.location='本机'
 let posted;handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.method==='POST'){posted=o;o.fail({})}else throw Error('Unexpected endpoint')};await form.submit()
 const pending=storage.get('test:compose:pending');assert.equal(form.data.pending,true);assert.equal(pending.body.values.startsAt,'2030-01-01T18:00:00+08:00');assert.equal(pending.body.values.botEnabled,false);assert.equal(pending.key,posted.header['idempotency-key']);assert.equal(pending.scope,'account-a');const before=calls.length;await form.submit();assert.equal(calls.length,before)
})
await check('form validation stops an invalid deadline before any write',async()=>{
 const form=page('compose');form.scope='account-a';form.storageKey='test:invalid';form.data.member=true;Object.assign(form.data,{date:'2030-01-01',time:'18:00',deadlineDate:'2030-01-02',deadlineTime:'16:00'});form.data.values.title='隔离边界案例';form.data.values.location='本机';handler=o=>{assert.equal(o.method,'GET');respond(o,viewer)};await form.submit();assert.match(form.data.error,/截止时间/);assert.equal(storage.has('test:invalid:pending'),false)
})
await check('unloading a page discards its stale list response',async()=>{
 const index=page('index');let delayed;handler=o=>o.url.endsWith('/session')?respond(o,viewer):delayed=o;const job=index.load();await new Promise(resolve=>setTimeout(resolve,0));assert.ok(delayed);index.onUnload();respond(delayed,{events:[{id:'stale'}],page:1,hasMore:false});await job;assert.equal(index.data.events.length,0)
})
await check('page registry, components and native templates are complete',async()=>{
 const app=JSON.parse(readFileSync(resolve(root,'miniprogram/app.json'),'utf8'))
 for(const name of app.pages)for(const ext of ['ts','wxml','wxss','json'])assert.ok(existsSync(resolve(root,'miniprogram',`${name}.${ext}`)),`${name}.${ext}`)
 for(const tab of app.tabBar.list)assert.ok(app.pages.includes(tab.pagePath))
 for(const [name,file] of Object.entries(app.usingComponents))assert.ok(existsSync(resolve(root,'miniprogram',file.slice(1)+'.json')),name)
})
const planning=load('miniprogram/utils/planning.ts')
const fixedNow=Date.parse('2030-01-01T00:00:00+08:00')
await check('poll validation rejects duplicate dates and deadlines on the first candidate day',async()=>{
 const form={...planning.editor(),mode:'poll',title:'隔离日期调查',slots:[{day:'2030-01-03'},{day:'2030-01-04'}]}
 assert.equal(planning.command(form,undefined,fixedNow).round.mode,'poll')
 assert.throws(()=>planning.command({...form,slots:[{day:'2030-01-03'},{day:'2030-01-03'}]},undefined,fixedNow),/重复/)
 assert.throws(()=>planning.command({...form,deadlineDate:'2030-01-03',deadlineTime:'10:00'},undefined,fixedNow),/截止日/)
 assert.throws(()=>planning.command({...form,slots:[{day:'2030-01-01'},{day:'2030-01-04'}]},undefined,fixedNow),/明天/)
 assert.throws(()=>planning.instant('2030-02-31','12:00'),/有效/)
 assert.equal(planning.addSlot({...form,dateOnly:false,day:'2030-01-03',start:'23:00',end:'01:00',nextDay:true}).end,'2030-01-04T01:00:00+08:00')
})
const planFixture={id:'plan-1234567890abcdef',revision:4,ballot:2,round:{title:'隔离候选调查',category:'约K',location:'',description:'',deadline:'',privateNames:true,mode:'poll',slots:[{day:'2030-01-03'},{day:'2030-01-04'}]},organizer:true,published:false,closed:false,owner:{name:'测试',avatar:''},mine:null,totals:[0,0],count:0,unavailable:0,undecided:0,people:[],history:[],recipients:0}
await check('appending poll candidates preserves revision and rejects changing slot format',async()=>{
 const form={...planning.editor(planFixture),slots:[{day:'2030-01-05'}]}
 const append=planning.command(form,planFixture,fixedNow);assert.equal(append.action,'append');assert.equal(append.revision,4);assert.equal(append.notify,false)
 assert.throws(()=>planning.command({...form,dateOnly:false},planFixture,fixedNow),/原调查/)
})
await check('poll response preserves ballot, explicit unavailable and unknown request for an explicit retry',async()=>{
 const current=page('plan');current.scope='account-a';current.storageKey='test:plan';current.data.plan=planFixture;current.data.id=planFixture.id;current.data.choices=[]
 let sent;handler=o=>o.url.endsWith('/session')?respond(o,viewer):(sent=o,o.fail({}));await current.reply({currentTarget:{dataset:{kind:'save'}}})
 const pending=storage.get('test:plan:pending');assert.equal(pending.body.ballot,2);assert.equal(pending.body.slotCount,2);assert.deepEqual([...pending.body.choices],[]);assert.equal(current.data.pending,true)
 const before=calls.length;await current.reply({currentTarget:{dataset:{kind:'save'}}});assert.equal(calls.length,before)
 const key=sent.header['idempotency-key'];handler=o=>o.url.endsWith('/session')?respond(o,viewer):(assert.equal(o.header['idempotency-key'],key),assert.equal(o.data.ballot,2),o.fail({}));await current.retryPending();assert.equal(storage.get('test:plan:pending').key,key)
})
await check('draft save uses the loaded revision and keeps a rate-limited operation for later verification',async()=>{
 const form=page('compose');form.scope='account-a';form.storageKey='test:revision';form.data.id='draft-test';form.data.revision=7;form.data.member=true;Object.assign(form.data,{date:'2030-01-03',time:'18:00',deadlineDate:'2030-01-02',deadlineTime:'16:00'});form.data.values.title='隔离服务端草稿';form.data.values.location='本机'
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else{assert.equal(o.method,'PUT');assert.equal(o.data.revision,7);respond(o,{code:'RATE_LIMITED',message:'稍后核对'},429)}}
 await form.submit();assert.equal(form.data.pending,true);assert.equal(storage.get('test:revision:pending').body.revision,7)
})
await check('saved drafts cannot publish unsaved changes',async()=>{
 const form=page('compose');form.scope='account-a';form.storageKey='test:unsaved';form.data.id='draft-test';form.data.saved={isOwner:true};form.data.dirty=true;form.data.member=true;handler=o=>{assert.ok(o.url.endsWith('/session'));respond(o,viewer)};await form.publishSaved();assert.match(form.data.error,/先保存修改/);assert.equal(storage.has('test:unsaved:pending'),false)
})
const personal=load('miniprogram/utils/personal.ts')
await check('personal commands preserve music epoch, revisions and song source metadata',async()=>{
 const selections=[{entryId:'music-a',level:2}]
 const music=personal.musicCommand({id:'profile-a',revision:7},3,selections)
 assert.equal(music.musicEpoch,3);assert.equal(music.revision,7);assert.equal(music.profileId,'profile-a');selections[0].level=4;assert.equal(music.selections[0].level,2)
 assert.throws(()=>personal.musicCommand(null,-1,selections),/账号/);assert.throws(()=>personal.musicCommand(null,0,[]),/1 至 20/)
 assert.throws(()=>personal.musicCommand(null,0,[...selections,...selections]),/重复/)
 const watch=personal.watchCommand({revision:4},'anime-a',2,3,'12',12);assert.equal(watch.revision,4);assert.equal(watch.status,'watching');assert.equal(watch.progress,12)
 assert.throws(()=>personal.watchCommand(undefined,'anime-a',2,1,'13',12),/作品集数/);assert.throws(()=>personal.watchCommand(undefined,'anime-a',2,1,'1.5',null),/整数/)
 const library={revision:9,limit:500,songs:[{id:'song-a',title:'旧歌名',artist:'歌手',version:'原版',sourceId:'123',durationMs:123000,level:'yes'}]}
 const song=personal.songCommand(library,'song-a',{title:'新歌名',artist:'歌手',version:'原版',levelIndex:1});assert.equal(song.song.sourceId,'123');assert.equal(song.song.durationMs,123000);assert.equal(song.revision,9);assert.equal(song.command,'edit')
 assert.throws(()=>personal.songCommand(library,'missing',{title:'歌名',artist:'',version:'',levelIndex:0}),/不在/)
})
await check('personal editor retains an unknown operation, its draft and original request ID',async()=>{
 const current=page('personal');current.data.kind='songs';current.data.ready=true;current.scope='account-a';current.base=api.apiBase();current.storageKey='test:personal';current.library={revision:5,limit:500,songs:[]};Object.assign(current.data,{songTitle:'隔离歌曲',artist:'歌手',dirty:true})
 let sent;handler=o=>o.url.endsWith('/session')?respond(o,viewer):(sent=o,o.fail({}));await current.save()
 const pending=storage.get('test:personal:pending');assert.equal(pending.body.revision,5);assert.equal(pending.body.command,'add');assert.equal(pending.key,sent.header['idempotency-key']);assert.equal(current.data.pending,true);assert.equal(storage.get('test:personal').fields.songTitle,'隔离歌曲')
 const before=calls.length;await current.save();assert.equal(calls.length,before)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):(assert.equal(o.header['idempotency-key'],pending.key),assert.equal(o.data.revision,5),respond(o,{code:'RATE_LIMITED',message:'稍后核对'},429));await current.retryPending();assert.equal(storage.get('test:personal:pending').key,pending.key)
 current.onUnload();assert.equal(storage.get('test:personal').fields.songTitle,'隔离歌曲')
})
await check('personal editor prevents another account from retrying the preserved operation',async()=>{
 const current=page('personal');current.data.kind='songs';current.data.ready=true;current.data.pending=true;current.scope='account-a';current.base=api.apiBase();current.storageKey='test:personal'
 handler=o=>{assert.ok(o.url.endsWith('/session'));respond(o,{...viewer,scope:'account-b'})};await current.retryPending();assert.match(current.data.error,/账号或接口/);assert.equal(storage.get('test:personal:pending').scope,'account-a')
 handler=o=>respond(o,viewer);await api.session(true)
})
await check('personal editor restores original draft revisions and explicitly reloads current state',async()=>{
 const current=page('personal');current.data.kind='songs';const base=api.apiBase(),key='qgroup:mini:personal:'+encodeURIComponent(base)+':account-a:songs'
 storage.set(key,{fields:{songId:'old-id',songTitle:'本机输入'},library:{revision:3,limit:500,songs:[{id:'old-id',title:'原歌曲',artist:'',version:'',sourceId:null,durationMs:null,level:'yes'}]}})
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:8,limit:500,songs:[]});await current.load();assert.equal(current.library.revision,3);assert.equal(current.data.songTitle,'本机输入');assert.equal(current.data.dirty,true)
 await current.load(true);assert.equal(current.library.revision,8);assert.equal(current.data.songId,'');assert.equal(current.data.songTitle,'');assert.equal(storage.has(key),false)
})
await check('HTTPS staging uses host Origin and keeps production and arbitrary hosts rejected',async()=>{
 const before=api.apiBase();api.setApiBase('https://kanban.danndann.cn/mini-preview');handler=o=>respond(o,viewer);await api.session(true)
 handler=o=>{assert.equal(o.header.Origin,'https://kanban.danndann.cn');assert.ok(o.url.startsWith('https://kanban.danndann.cn/mini-preview/api/v2/'));respond(o,{ok:true})};await api.request({url:'/api/v2/auth/wechat/finish',method:'POST',data:{}})
 page('login').copyLogin();assert.equal(wx.clipboard,'https://kanban.danndann.cn/mini-preview/beta/login')
 for(const url of ['https://kanban.danndann.cn','https://kanban.danndann.cn/mini-preview/evil','https://kanban.danndann.cn.evil/mini-preview'])assert.throws(()=>api.setApiBase(url),/接口/)
 api.setApiBase(before);handler=o=>respond(o,viewer);await api.session(true)
})
await check('WeChat lost start response is queried using the same request ID without another code exchange',async()=>{
 const current=page('login'),guest={...viewer,authenticated:false,scope:'guest-scope'};current.data.accepted=true;let sent
 Object.assign(current.data,{status:'unbound',bindingUrl:'https://old.invalid/bind',pairingCode:'000000'})
 handler=o=>{if(o.url.endsWith('/session'))respond(o,guest);else{sent=o;o.fail({})}};await current.start();assert.ok(sent.url.endsWith('/auth/wechat/start'));assert.equal(sent.data.code,'temporary-wechat-code')
 assert.equal(current.data.status,'exchanging');assert.equal(current.data.bindingUrl,'');assert.equal(current.data.pairingCode,'')
 const key='qgroup:mini:wechat:'+encodeURIComponent(api.apiBase()),pending=storage.get(key);assert.equal(pending.requestId,sent.data.requestId);assert.equal(pending.scope,'guest-scope');assert.equal(pending.code,undefined)
 handler=o=>{if(o.url.endsWith('/session'))respond(o,guest);else{assert.equal(o.method,'GET');assert.ok(o.url.includes(encodeURIComponent(pending.requestId)));respond(o,{status:'unbound',requestId:pending.requestId,pairingCode:'123456',bindingUrl:'https://kanban.danndann.cn/mini-preview/auth/wechat/bind#pair'})}};await current.check();assert.equal(current.data.status,'unbound');assert.equal(current.data.pairingCode,'123456')
 handler=o=>{assert.ok(o.url.endsWith('/session'));respond(o,{...guest,scope:'other-guest'})};await current.finish();assert.match(current.data.error,/账号已变更/);assert.equal(storage.get(key).requestId,pending.requestId)
 storage.delete(key);handler=o=>respond(o,viewer);await api.session(true)
})
await check('standalone WeChat creation validates name and consent before any request',async()=>{
 const current=page('login');let requested=false;handler=()=>{requested=true}
 for(const nickname of ['', '𠮷'.repeat(25), 'x\u0000']){Object.assign(current.data,{nicknameInput:nickname,accepted:true,createConfirmed:true});await current.create();assert.match(current.data.error,/称呼/)}
 Object.assign(current.data,{nicknameInput:'独立账号',accepted:false,createConfirmed:true});await current.create();assert.match(current.data.error,/隐私/)
 Object.assign(current.data,{accepted:true,createConfirmed:false});await current.create();assert.equal(requested,false)
})
await check('standalone WeChat creation finishes in the mini program without opening website binding',async()=>{
 const current=page('login'),guest={...viewer,authenticated:false,scope:'standalone-guest'},member={...viewer,scope:'standalone-member',nickname:'🖤新用戶'}
 const key='qgroup:mini:wechat:'+encodeURIComponent(api.apiBase());storage.set(key,{requestId:'550e8400-e29b-41d4-a716-446655440001',scope:guest.scope})
 Object.assign(current.data,{status:'unbound',nicknameInput:'  🖤新用戶  ',accepted:true,createConfirmed:true});let posted=false
 handler=o=>{if(o.url.endsWith('/session'))respond(o,posted?member:guest);else{assert.ok(o.url.endsWith('/auth/wechat/finish'));assert.equal(o.data.createAccount,true);assert.equal(o.data.nickname,'🖤新用戶');assert.equal(o.data.acceptPrivacy,true);assert.equal(o.data.privacyVersion,guest.privacyVersion);posted=true;respond(o,{ok:true})}}
 await current.create();assert.equal(current.data.member,true);assert.equal(current.data.nickname,'🖤新用戶');assert.equal(current.data.showBinding,false);assert.equal(storage.has(key),false)
 handler=o=>respond(o,viewer);await api.session(true)
})
await check('unknown account creation retains its command, prevents duplicate writes and recovers the original session',async()=>{
 const current=page('login'),guest={...viewer,authenticated:false,scope:'unknown-create-guest'},key='qgroup:mini:wechat:'+encodeURIComponent(api.apiBase()),requestId='550e8400-e29b-41d4-a716-446655440002'
 storage.set(key,{requestId,scope:guest.scope});Object.assign(current.data,{status:'unbound',nicknameInput:'原稱呼',accepted:true,createConfirmed:true});let posted=0
 handler=o=>{if(o.url.endsWith('/session'))respond(o,guest);else{posted++;o.fail({})}};await current.create();assert.equal(current.data.registrationPending,true);assert.equal(storage.get(key).registration.nickname,'原稱呼')
 await current.create();await current.start();assert.equal(posted,1)
 const reopened=page('login');handler=o=>{assert.equal(o.method,'GET');if(o.url.endsWith('/session'))respond(o,guest);else respond(o,{status:'used',requestId,nickname:'原稱呼'})};await reopened.check();assert.equal(reopened.data.status,'used');assert.equal(reopened.data.nicknameInput,'原稱呼');assert.equal(reopened.data.registrationPending,true)
 let finished=false;handler=o=>{if(o.url.endsWith('/session'))respond(o,finished?{...viewer,nickname:'原稱呼'}:guest);else{assert.equal(o.data.requestId,requestId);assert.equal(o.data.createAccount,undefined);finished=true;respond(o,{ok:true})}};await reopened.finish();assert.equal(reopened.data.member,true);assert.equal(storage.has(key),false)
 handler=o=>respond(o,viewer);await api.session(true)
})
await check('explicit status recovery allows retry only after confirmed rollback and permits restarting expired requests',async()=>{
 const guest={...viewer,authenticated:false,scope:'rollback-guest'},key='qgroup:mini:wechat:'+encodeURIComponent(api.apiBase()),requestId='550e8400-e29b-41d4-a716-446655440003'
 for(const status of ['unbound','expired','failed','not_found']){storage.set(key,{requestId,scope:guest.scope,registration:{createAccount:true,nickname:'保留稱呼',acceptPrivacy:true,privacyVersion:guest.privacyVersion}})
  const current=page('login');handler=o=>{assert.equal(o.method,'GET');respond(o,o.url.endsWith('/session')?guest:{status,requestId})};await current.check();assert.equal(current.data.registrationPending,false);assert.equal(current.data.nicknameInput,'保留稱呼');assert.equal(storage.get(key).registration,undefined)}
 storage.delete(key);handler=o=>respond(o,viewer);await api.session(true)
})
await check('website binding remains an explicit alternative and does not submit account creation',async()=>{
 const current=page('login');current.data.status='unbound';current.data.bindingUrl='https://kanban.danndann.cn/mini-preview/auth/wechat/bind#pair';let requested=false;handler=()=>{requested=true}
 current.toggleBinding();assert.equal(current.data.showBinding,true);current.copyBinding();assert.equal(wx.clipboard,current.data.bindingUrl);current.toggleBinding();assert.equal(current.data.showBinding,false);assert.equal(requested,false)
})
const presentation=load('miniprogram/utils/presentation.ts'),todoView=load('miniprogram/utils/todos.ts')
const uiEvent={id:'ui-event',title:'日期边界',category:'约K',location:'本机',startsAt:'2030-01-01T15:30:00Z',timezone:'Asia/Taipei',durationHours:2,phase:'scheduled',registrationOpen:true,estimatedOver:false,archived:false,confirmed:1,waiting:0,capacity:4,card:{ownerName:'发起人',ownerAvatarUrl:'',faces:[{name:'同行',avatarUrl:''}]}}
await check('activity cards preserve zoned dates, overnight duration and registration actions',async()=>{
 const card=presentation.activityVM(uiEvent);assert.equal(card.dayKey,'2030-01-01');assert.equal(card.clockRange,'23:30–次日 01:30');assert.match(card.fullDay,/2030年1月1日/);assert.equal(card.ownerName,'发起人');assert.equal(card.faces.length,1);assert.equal(card.actionText,'报名')
 assert.equal(presentation.activityVM({...uiEvent,myRegistration:'confirmed'}).actionText,'我的安排')
 assert.equal(presentation.activityVM({...uiEvent,myRegistration:'confirmed',myConfirmationState:'pending'}).actionText,'查看变更')
 assert.equal(presentation.activityVM({...uiEvent,confirmed:4}).actionText,'加入候补')
 assert.equal(presentation.activityVM({...uiEvent,phase:'ended'}).actionText,'查看记录')
 assert.equal(presentation.activityVM({...uiEvent,startsAt:'2030-01-01T23:30:00+08:00',timezone:null}).clockRange,'23:30–次日 01:30')
})
await check('personal agenda groups actionable todos while keeping inbox backlog and amounts',async()=>{
 const rows=[{eventId:'old',title:'历史',kind:'finish'},{eventId:'old',title:'历史',kind:'settlement'},{eventId:'recent',title:'活动',kind:'payment',amountCents:1234},{eventId:'recent',title:'活动',kind:'conditions'},{eventId:'other',title:'调查',kind:'planDates'}]
 const summary=todoView.homeTodos(rows,[{id:'recent'}]);assert.equal(rows.length,5);assert.equal(summary.length,2);assert.equal(summary[0].eventId,'recent');assert.equal(summary[0].count,2);assert.match(summary[0].label,/确认变更/);assert.match(todoView.todoLabel(rows[2]),/12.34/)
})
await check('music people include shared anime and promote only API-confirmed upcoming matches',async()=>{
 const current=page('people'),match=(id,upcoming)=>({member:{id,name:id},upcoming,stats:{sharedCount:2,label:'共同喜好'},shared:[{id:'genre',name:'通用曲风',kind:'main',myLevel:4,theirLevel:4,count:20},{id:'artist',name:'歌手别名',kind:'sub',myLevel:2,theirLevel:2,count:3}]})
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.url.includes('/music/matches'))respond(o,{matches:[match('ordinary'),match('upcoming',true)],sparseMatches:[]});else if(o.url.includes('/anime/matches'))respond(o,{shared:true,matches:[{musicProfileId:'ordinary',name:'ordinary',anime:[{title:'共同番剧'}],songs:[]}]});else throw Error('Unexpected endpoint')};await current.load();assert.equal(current.data.error,'');assert.equal(current.data.rows[0].id,'upcoming');assert.equal(current.data.rows[1].count,3);assert.equal(current.data.rows[1].detail,'歌手别名');current.data.q='通用曲风';current.filter();assert.equal(current.data.rows.length,2)
})
await check('event-scoped people exclude absent, restricted and unconfirmed participants and require self',async()=>{
 const current=page('people');current.data.scopeIndex=1
 const ids=['present','absent','restricted','review','waiting'];let self=true
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.url.includes('/music/matches'))respond(o,{matches:ids.map(id=>({member:{id,name:id},stats:{sharedCount:1},shared:[]})),sparseMatches:[]});else if(o.url.includes('/anime/matches'))respond(o,{shared:false,matches:[]});else if(o.url.includes('/me/activities'))respond(o,{events:[{...uiEvent,myRegistration:'confirmed'}],page:1,hasMore:false});else if(o.url.includes('/roster'))respond(o,{participants:[...self?[{isMe:true,status:'confirmed'}]:[],...ids.map(id=>({isMe:false,status:id==='waiting'?'waiting':'confirmed',attendance:id==='absent'?'absent':'',accessState:id==='restricted'?'restricted':undefined,participationNeedsReview:id==='review',connection:{profileId:id}}))]});else throw Error('Unexpected endpoint')}
 await current.load();assert.equal(current.data.error,'');assert.deepEqual([...current.data.rows.map(r=>r.id)],['present']);self=false;await current.load();assert.equal(current.data.rows.length,0)
})
await check('activity overview loads the roster without changing the selected panel',async()=>{
 const current=page('activity');current.data.id='ui-event';current.data.member=true
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.url.includes('/roster')){assert.equal(o.method,'GET');respond(o,{participants:[{id:'self',name:'自己',status:'waiting',isMe:true,waitingPosition:2,accessState:'pending'}]})}else throw Error('Unexpected endpoint')}
 await current.loadPanel();assert.equal(current.data.tab,0);assert.equal(current.data.participants[0].label,'候补');assert.equal(current.data.participants[0].accessLabel,'待审核')
})
await check('shared interest counts keep distinct people with the same nickname',async()=>{
 const current=page('interests')
 handler=o=>{if(o.url.includes('/me/activities'))respond(o,{agenda:[],events:[],page:1,hasMore:false});else if(o.url.includes('/music/matches'))respond(o,{matches:['one','two'].map(id=>({member:{id,name:'同名'},shared:[{id:'artist',name:'同一歌手',kind:'sub'}]})),sparseMatches:[]});else throw Error('Unexpected endpoint')}
 await current.loadConnections(current.version,true);assert.equal(current.data.contextError,'');assert.equal(current.data.shared[0].count,2);assert.equal(current.data.scene,null)
})
await check('original QQ qualification shows a reachable login action and prevents premature root data requests',async()=>{
 for(const state of ['login_required','qq_required','pending','removed','unavailable','conflict']){
  const authenticated=state!=='login_required',restricted={...viewer,authenticated,groupAccess:{mode:'enforce',state,allowed:false}}
  for(const name of ['index','mine']){
   handler=o=>{assert.ok(o.url.endsWith('/session'),'Unqualified roots only read their own session');respond(o,restricted)}
   const current=page(name);await current.load();assert.equal(current.data.error,'');assert.equal(current.data.member,authenticated);assert.ok(current.data.accessMessage)
   const template=readFileSync(resolve(root,`miniprogram/pages/${name}/${name}.wxml`),'utf8');assert.match(template,name==='index'?/bindtap="login"/:/bindtap="goLogin"/)
   let destination='';const previous=wx.navigateTo;wx.navigateTo=o=>{destination=o.url};try{name==='index'?current.login():current.goLogin();assert.equal(destination,'/pages/login/login')}finally{wx.navigateTo=previous}
  }
 }
 handler=o=>o.url.endsWith('/session')?respond(o,{...viewer,groupAccess:{mode:'observe',state:'pending',allowed:false}}):respond(o,o.url.includes('/activity-plans')?{plans:[],enabled:true,page:1,hasMore:false}:{events:[],page:1,hasMore:false})
 const observing=page('index');await observing.load();assert.equal(observing.data.accessMessage,'');assert.equal(observing.data.error,'')
})
await check('original qualification never disables independent WeChat creation or optional website binding',async()=>{
 const current=page('login'),guest={...viewer,authenticated:false,scope:'enforced-guest',groupAccess:{mode:'enforce',state:'login_required',allowed:false}}
 current.data.accepted=true
 handler=o=>{if(o.url.endsWith('/session'))respond(o,guest);else respond(o,{requestId:o.data.requestId,status:'unbound',pairingCode:'123456',bindingUrl:'https://kanban.danndann.cn/auth/wechat/bind#pair'})}
 await current.start();assert.equal(current.data.status,'unbound');assert.equal(current.data.showBinding,false);current.toggleBinding();assert.equal(current.data.showBinding,true);current.copyBinding();assert.equal(wx.clipboard,current.data.bindingUrl);current.toggleBinding()
 current.data.nicknameInput='新账号';current.data.createConfirmed=true;let created=false
 handler=o=>{if(o.url.endsWith('/session'))respond(o,created?{...viewer,scope:'created-wechat'}:guest);else{assert.ok(o.url.endsWith('/wechat/finish'));created=true;respond(o,{ok:true})}}
 await current.create();assert.equal(created,true);assert.equal(current.data.member,true);assert.equal(current.data.registrationPending,false)
})
await check('personal activity shortcuts select the requested native tab and clear stale filters',async()=>{
 const original=wx.switchTab;let path='';wx.switchTab=o=>{path=o.url}
 try{const mine=page('mine');mine.activities({currentTarget:{dataset:{tab:1}}});assert.equal(path,'/pages/index/index');const index=page('index');index.data.q='旧搜索';index.data.statusIndex=2;handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{events:[],page:1,hasMore:false});index.onShow();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(index.data.tab,1);assert.equal(index.data.q,'');assert.equal(index.data.statusIndex,0);assert.equal(storage.has('qgroup:mini:activity-tab'),false)}finally{wx.switchTab=original}
})
await check('name initials preserve emoji code points and activity deadlines use the event zone',async()=>{
 assert.equal(presentation.initial('🖤宇宙脑雾🖤'),'🖤');assert.equal(presentation.initial('  飯糰'),'飯');assert.equal(presentation.activityDateText('2030-01-01T08:00:00Z','Asia/Taipei'),'2030-01-01 16:00')
})
const songLibrary=load('miniprogram/utils/song-library.ts')
const searchSong={title:'夜に駆ける',artist:'YOASOBI',version:'',sourceId:'42',durationMs:123000}
const preview={platform:'netease',name:'公开歌单',total:3,returned:3,complete:false,skipped:0,warnings:['仅返回部分曲目'],songs:[searchSong,{...searchSong,title:' 夜に駆ける '},{...searchSong,title:'群青',sourceId:'43'}]}
await check('song import validates public links, deduplicates normalized fields, and keeps source metadata',async()=>{
 assert.equal(songLibrary.playlistURL(' https://music.163.com/#/playlist?id=42 '),'https://music.163.com/#/playlist?id=42')
 for(const url of ['http://music.163.com/playlist/1','https://music.163.com.evil.invalid/playlist/1','https://user@music.163.com/1','https://music.163.com:443/1','https://music.163.com/has space'])assert.throws(()=>songLibrary.playlistURL(url),/公开歌单/)
 const library={revision:4,limit:500,songs:[]},draft={url:'',preview,selected:[0,1,2],revision:4,levelIndex:1},command=songLibrary.importCommand(library,draft)
 assert.equal(command.songs.length,2);assert.equal(command.level,'partial');assert.equal(command.songs[0].sourceId,'42');assert.equal(command.songs[0].durationMs,123000)
 assert.throws(()=>songLibrary.importCommand({...library,revision:5},draft),/已有更新/)
 assert.throws(()=>songLibrary.importCommand({...library,limit:1},draft),/剩余容量/)
 assert.equal(songLibrary.songKey({title:'ＡＢＣ',artist:'  X  Y ',version:''}),songLibrary.songKey({title:'abc',artist:'x y',version:''}))
 assert.equal(songLibrary.importRows(preview,[searchSong],[0,1,2]).filter(r=>r.selected).length,1)
})
await check('song search discards responses after the query changes',async()=>{
 const current=page('song-picker');handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:1,limit:500,songs:[]});await current.load()
 current.data.term='YOASOBI';let delayed;handler=o=>o.url.endsWith('/session')?respond(o,viewer):delayed=o
 const searching=current.search();await new Promise(resolve=>setTimeout(resolve,0));assert.ok(delayed)
 current.input({currentTarget:{dataset:{field:'term'}},detail:{value:'新查询'}});respond(delayed,{available:true,songs:[searchSong],message:''});await searching
 assert.equal(current.data.results.length,0);assert.equal(current.data.searched,false);assert.equal(current.data.searching,false)
})
await check('public playlist parsing previews without importing and preserves selection until explicit version review',async()=>{
 const current=page('song-picker');handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:7,limit:500,songs:[]});await current.load();current.data.url='https://music.163.com/#/playlist?id=1'
 let posts=0;handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else{posts++;assert.match(o.url,/\/me\/songs\/parse$/);assert.equal(o.timeout,120000);respond(o,preview)}};await current.parse()
 assert.equal(posts,1);assert.equal(current.data.selectedCount,2);assert.equal(current.data.preview.complete,false)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:8,limit:500,songs:[]});await current.load();assert.equal(current.data.revision,7);assert.equal(current.data.currentRevision,8);assert.equal(current.data.selectedCount,2)
 await current.rebase();assert.equal(current.data.revision,8);assert.equal(current.data.selectedCount,2)
})
await check('unknown song imports retain the exact command and request ID across reopening',async()=>{
 const current=page('song-picker');handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:3,limit:500,songs:[]});await current.load();Object.assign(current.data,{preview,selected:[0,2],revision:3,url:'https://music.163.com/#/playlist?id=1'})
 let posted;handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else{posted=o;o.fail({})}};await current.importSongs()
 const key=current.storageKey,pending=storage.get(key+':pending');assert.equal(current.data.pending,true);assert.equal(pending.body.command,'import');assert.equal(pending.body.songs.length,2);assert.equal(pending.key,posted.header['idempotency-key'])
 const before=calls.length;await current.importSongs();assert.equal(calls.length,before)
 current.onUnload();const reopened=page('song-picker');handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:4,limit:500,songs:[]});await reopened.load();assert.equal(reopened.data.pending,true);assert.equal(reopened.data.revision,3)
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.method==='POST'){assert.equal(o.header['idempotency-key'],pending.key);assert.equal(JSON.stringify(o.data),JSON.stringify(pending.body));respond(o,{revision:4,added:2,duplicates:0})}else respond(o,{revision:4,limit:500,songs:[]})};await reopened.send(pending.body,pending)
 assert.equal(storage.has(key+':pending'),false);assert.equal(reopened.data.pending,false);assert.match(reopened.data.message,/已导入 2/);assert.equal(reopened.data.preview,null)
 storage.delete(key)
})
await check('search-song writes strip display metadata and preserve duplicates without overwriting levels',async()=>{
 const current=page('song-picker');handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:6,limit:500,songs:[]});await current.load();current.data.results=[{...searchSong,artworkUrl:'https://is1-ssl.mzstatic.com/image/cover.jpg',duplicate:false}];current.data.levelIndex=1
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.method==='POST'){assert.equal(o.data.song.artworkUrl,undefined);assert.equal(o.data.song.sourceId,'42');assert.equal(o.data.song.durationMs,123000);assert.equal(o.data.level,'partial');respond(o,{revision:6,duplicate:true})}else respond(o,{revision:6,limit:500,songs:[]})};await current.add({currentTarget:{dataset:{index:0}}});assert.match(current.data.message,/保持原设置/);storage.delete(current.storageKey)
})
await check('operation receipts survive transport failures, account changes and refused replays',async()=>{
 const operation=load('miniprogram/utils/operation.ts');for(const status of [408,429]){const key='test:operation:'+status;handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{message:'稍后核对'},status);await assert.rejects(operation.performOperation(key,viewer.scope,api.apiBase(),'/api/v2/me/songs',{command:'add'}));assert.ok(storage.has(key));const pending=storage.get(key);let posts=0;handler=o=>{if(o.method==='POST')posts++;respond(o,{...viewer,scope:'another-account'})};await assert.rejects(operation.performOperation(key,viewer.scope,api.apiBase(),pending.url,pending.body,pending),/账号或接口/);assert.equal(posts,0);assert.ok(storage.has(key));handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{message:'已有更新'},409);await assert.rejects(operation.performOperation(key,viewer.scope,api.apiBase(),pending.url,pending.body,pending));assert.equal(storage.has(key),true);storage.delete(key)}
})
await check('anime singing uses the song revision and preserves an unknown result across reopening',async()=>{
 const current=page('entry');Object.assign(current.data,{kind:'anime',id:'anime-feature'});const detail={entry:{title:'番剧',airDate:'2026',format:'TV',episodes:12,summary:'',posterUrl:null},songs:[{id:'anime-song',...searchSong}]},own={revision:2,shared:true,preferences:[],skills:[{songId:'anime-song',level:'partial',revision:4}]}
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,o.url.endsWith('/me/anime')?own:detail);await current.load();assert.equal(current.data.skillsReady,true);assert.equal(current.data.songs[0].levelIndex,2)
 let posted;handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else{posted=o;assert.equal(o.data.revision,4);assert.equal(o.data.command,'skill');assert.equal(o.data.level,'yes');o.fail({})}};await current.skill({currentTarget:{dataset:{id:'anime-song'}},detail:{value:'1'}});assert.equal(current.data.skillPending,true)
 const pending=storage.get(current.skillKey);assert.equal(pending.key,posted.header['idempotency-key']);const reopened=page('entry');Object.assign(reopened.data,{kind:'anime',id:'anime-feature'});handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,o.url.endsWith('/me/anime')?own:detail);await reopened.load();assert.equal(reopened.data.skillPending,true)
 let posts=0;handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.method==='POST'){posts++;assert.equal(o.header['idempotency-key'],pending.key);respond(o,{revision:5})}else respond(o,o.url.endsWith('/me/anime')?{...own,skills:[{songId:'anime-song',level:'yes',revision:5}]}:detail)};await reopened.saveSkill(pending.body,pending);assert.equal(posts,1);assert.equal(reopened.data.songs[0].levelIndex,1);assert.equal(reopened.data.skillPending,false)
})
await check('anime cannot save an invented zero revision when the personal-skill read failed',async()=>{
 const current=page('entry');Object.assign(current.data,{kind:'anime',id:'anime-read-failure'});handler=o=>o.url.endsWith('/session')?respond(o,viewer):o.url.endsWith('/me/anime')?respond(o,{message:'读取失败'},503):respond(o,{entry:{title:'番剧',summary:'',posterUrl:null},songs:[{id:'song'}]});await current.load();assert.equal(current.data.skillsReady,false);const before=calls.length;await current.skill({currentTarget:{dataset:{id:'song'}},detail:{value:'1'}});assert.equal(calls.length,before)
})
await check('activity playlist replies use only API-authorized people and preserve wants while changing singing level',async()=>{
 const current=page('activity');Object.assign(current.data,{id:'playlist-feature',tab:3,member:true});const list={id:'playlist-feature',revision:1,enabled:true,locked:false,blocker:'',people:[{id:'self',name:'自己',status:'confirmed',canReply:true},{id:'other',name:'他人',status:'confirmed',canReply:false}],songs:[{id:'song',...searchSong,status:'selected',counts:{yes:1},replies:[{attendeeId:'self',level:'partial',wants:true,revision:3}]}]}
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,list);await current.loadPanel();assert.equal(current.data.replyPeople.length,1);assert.equal(current.data.replyAttendeeId,'self')
 let posted;handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else{posted=o;assert.equal(o.data.attendeeId,'self');assert.equal(o.data.revision,3);assert.equal(o.data.wants,true);o.fail({})}};await current.reply('song',{level:'yes'});assert.equal(current.data.playlistPending,true);const pending=storage.get(current.playlistKey);assert.equal(pending.key,posted.header['idempotency-key'])
 const before=calls.length;await current.reply('song',{wants:false});assert.equal(calls.length,before)
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.method==='POST'){assert.equal(o.header['idempotency-key'],pending.key);respond(o,{revision:2})}else respond(o,list)};await current.sendReply(pending.body,pending);assert.equal(current.data.playlistPending,false)
 current.data.replyAttendeeId='other';const noWrite=calls.length;await current.reply('song',{level:'yes'});assert.equal(calls.length,noWrite);assert.match(current.data.playlistError,/只能填写/)
 current.data.replyAttendeeId='self';current.playlistData.locked=true;await current.reply('song',{level:'yes'});assert.equal(calls.length,noWrite);assert.match(current.data.playlistError,/锁定/)
})
await check('a confirmed song save remains confirmed when the following read fails',async()=>{
 const current=page('song-picker');handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:2,limit:500,songs:[]});await current.load();current.data.results=[{...searchSong,duplicate:false}]
 let posts=0;handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.method==='POST'){posts++;respond(o,{revision:3,duplicate:false})}else respond(o,{message:'重新读取失败'},503)};await current.add({currentTarget:{dataset:{index:0}}});assert.equal(current.data.ready,false);assert.equal(current.data.pending,false);assert.match(current.data.message,/已加入/);assert.match(current.data.error,/重新读取失败/);assert.equal(storage.has(current.storageKey+':pending'),false)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:3,limit:500,songs:[searchSong]});await current.load();assert.equal(posts,1);assert.equal(current.data.ready,true);storage.delete(current.storageKey)
})
await check('pending song and anime operations remain reachable when reopening cannot read details',async()=>{
 const picker=page('song-picker');handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:2,limit:500,songs:[]});await picker.load()
 const songPending={key:'9d32acf8-81ce-4d17-bd49-1fa7a7486521',scope:viewer.scope,base:api.apiBase(),url:'/api/v2/me/songs',body:{command:'add',revision:2,song:searchSong,level:'yes'}};storage.set(picker.storageKey+':pending',songPending)
 const entry=page('entry');Object.assign(entry.data,{kind:'anime',id:'unavailable-anime'});handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{message:'暂时读不到内容'},503);await entry.load()
 const animePending={...songPending,key:'ec2f75b8-9988-42f0-8803-49ac7a2e2e31',url:'/api/v2/me/anime',body:{command:'skill',songId:'song',revision:3,level:'partial'}};storage.set(entry.skillKey,animePending)
 const reopenedPicker=page('song-picker'),reopenedEntry=page('entry');Object.assign(reopenedEntry.data,{kind:'anime',id:'unavailable-anime'});const before=calls.filter(o=>o.method==='POST').length;await reopenedPicker.load();await reopenedEntry.load();assert.equal(reopenedPicker.data.pending,true);assert.equal(reopenedPicker.data.ready,false);assert.equal(reopenedEntry.data.skillPending,true);assert.equal(reopenedEntry.data.title,'');assert.equal(calls.filter(o=>o.method==='POST').length,before)
 handler=o=>{if(o.url.endsWith('/session'))respond(o,viewer);else if(o.method==='POST'){const pending=o.url.endsWith('/me/songs')?songPending:animePending;assert.equal(o.header['idempotency-key'],pending.key);assert.equal(JSON.stringify(o.data),JSON.stringify(pending.body));respond(o,{revision:4,duplicate:false})}else respond(o,{message:'暂时读不到内容'},503)};await reopenedPicker.send(songPending.body,songPending);await reopenedEntry.saveSkill(animePending.body,animePending);assert.equal(reopenedPicker.data.pending,false);assert.equal(reopenedEntry.data.skillPending,false);assert.match(reopenedEntry.data.skillMessage,/已保存/);storage.delete(picker.storageKey)
})
await check('playlist reopening preserves the original reply and clears another account from a failed read',async()=>{
 const current=page('activity');Object.assign(current.data,{id:'unavailable-playlist',tab:3,member:true});handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{message:'读取失败'},503);await current.loadPanel()
 const pending={key:'72a2f83b-26a3-4acd-91ea-1fa780b363e2',scope:viewer.scope,base:api.apiBase(),url:current.path('/playlist'),body:{command:'reply',songId:'song',attendeeId:'self',revision:0,level:'yes',wants:true}};storage.set(current.playlistKey,pending)
 const reopened=page('activity');Object.assign(reopened.data,{id:current.data.id,tab:3,member:true});await reopened.loadPanel();assert.equal(reopened.data.playlistPending,true)
 const originalKey=reopened.playlistKey;reopened.data.songs=[searchSong];reopened.data.replyPeople=[{id:'self',canReply:true}];reopened.data.replyAttendeeId='self';handler=o=>o.url.endsWith('/session')?respond(o,{...viewer,scope:'another-account'}):respond(o,{message:'读取失败'},503);await reopened.loadPanel();assert.equal(reopened.data.songs.length,0);assert.equal(reopened.data.replyPeople.length,0);assert.equal(reopened.data.playlistPending,false);assert.equal(storage.get(originalKey).key,pending.key);storage.delete(originalKey)
})
await check('logout clears confirmed session authority and preserves local drafts',async()=>{
 api.forgetSession();handler=o=>respond(o,viewer);const current=page('settings');await current.onLoad();const base=api.apiBase(),key='qgroup:mini:compose:'+base+':'+viewer.scope;storage.set(key,{values:{title:'保留草稿'}});storage.set('qgroup:mini:cookies:'+base,{kanban_session:'private-local-token'});storage.set('qgroup:mini:wechat:'+encodeURIComponent(base),{requestId:'old-login'});app.globalData.token='old';app.globalData.account={id:'old'}
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):(assert.ok(o.url.endsWith('/auth/logout')),assert.equal(o.data.confirm,true),respond(o,{ok:true}));await current.logout()
 assert.equal(current.data.error,'');assert.equal(storage.has('qgroup:mini:cookies:'+base),false);assert.equal(storage.has('qgroup:mini:wechat:'+encodeURIComponent(base)),false);assert.equal(app.globalData.viewer,null);assert.equal(app.globalData.token,'');assert.equal(app.globalData.account,null);assert.equal(storage.get(key).values.title,'保留草稿');assert.equal(wx.lastLaunch,'/pages/login/login');storage.delete(key)
})
await check('unconfirmed logout keeps session authority for recovery',async()=>{
 handler=o=>respond(o,viewer);const current=page('settings');await current.onLoad();const key='qgroup:mini:cookies:'+api.apiBase();storage.set(key,{kanban_session:'retained-token'});handler=o=>o.url.endsWith('/session')?respond(o,viewer):o.fail({});await current.logout();assert.match(current.data.error,/退出结果尚未确认/);assert.equal(storage.get(key).kanban_session,'retained-token');assert.equal(app.globalData.viewer.scope,viewer.scope)
})
await check('nickname change survives reopening and retries the original command exactly once',async()=>{
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{nickname:'原称呼',revision:3});const current=page('settings');await current.onLoad();current.data.nickname='新称呼';let sent;handler=o=>o.url.endsWith('/session')?respond(o,viewer):(sent=o,o.fail({}));await current.saveNickname();assert.equal(current.data.pending,true);const saved=storage.get(current.storageKey);assert.equal(saved.key,sent.header['idempotency-key']);assert.equal(saved.body.revision,3)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{nickname:'新称呼',revision:4});const reopened=page('settings');await reopened.onLoad();assert.equal(reopened.data.pending,true);assert.equal(reopened.data.revision,3);handler=o=>o.url.endsWith('/session')?respond(o,viewer):(assert.equal(o.method,'PUT'),assert.equal(o.header['idempotency-key'],saved.key),assert.deepEqual(o.data,saved.body),respond(o,{nickname:'新称呼',revision:4}));await reopened.saveNickname();assert.equal(reopened.data.revision,4);assert.equal(reopened.data.pending,false);assert.equal(storage.has(current.storageKey),false)
})
const erasure=load('miniprogram/utils/erasure.ts'),eraseSummary={profile:{id:'profile-a',revision:3},activeEvents:0,activePolls:0}
await check('privacy deletion remains queryable after an unknown result, restart and revoked login',async()=>{
 api.forgetSession();handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,eraseSummary);const current=page('erasure');await current.load();current.data.confirmed=true;let sent;handler=o=>o.url.endsWith('/session')?respond(o,viewer):(sent=o,o.fail({}));await current.submit();const key=erasure.erasureKey(),pending=storage.get(key);assert.equal(current.data.pending,true);assert.match(pending.body.secret,/^[a-f0-9]{64}$/);assert.equal(sent.header['idempotency-key'],pending.body.requestId);assert.equal(pending.body.profileRevision,3)
 api.forgetSession();const reopened=page('erasure');await reopened.load();assert.equal(reopened.data.pending,true);const result={requestId:pending.body.requestId,target:'both',status:'shared_review'};handler=o=>o.url.endsWith('/session')?respond(o,{...viewer,authenticated:false,scope:'new-guest'}):(assert.ok(o.url.endsWith('/privacy/receipt')),assert.equal(o.data.secret,pending.body.secret),respond(o,result));await reopened.check();assert.equal(reopened.data.cleaned,true);assert.equal(reopened.data.result.status,'shared_review');assert.equal(storage.get(key).body.requestId,pending.body.requestId);reopened.done();assert.equal(storage.has(key),false)
})
await check('only a missing receipt permits resend and it uses the original deletion body',async()=>{
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,eraseSummary);const current=page('erasure');await current.load();current.data.confirmed=true;handler=o=>o.url.endsWith('/session')?respond(o,viewer):o.fail({});await current.submit();const key=erasure.erasureKey(),saved=storage.get(key);handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{message:'没有这项申请'},404);await current.check();assert.equal(current.data.canRetry,true)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):(assert.ok(o.url.endsWith('/me/privacy/erase')),assert.equal(o.header['idempotency-key'],saved.body.requestId),assert.deepEqual(o.data,saved.body),respond(o,{requestId:saved.body.requestId,target:'both',status:'completed'}));await current.retryOriginal();assert.equal(current.data.cleaned,true);current.done()
})
await check('confirmed deletion clears only its account data and keeps another logged-in account',async()=>{
 const base=api.apiBase(),encoded=encodeURIComponent(base),own='qgroup:mini:personal:'+encoded+':account-a:music',other='qgroup:mini:personal:'+encoded+':account-a-other:music',registration='qgroup:mini:registration:'+base+':event';storage.set(own,{fields:{name:'自己的输入'}});storage.set(other,{fields:{name:'其他账号'}});storage.set(registration,{scope:'account-a',body:{}});storage.set('qgroup:mini:compose:'+base+':account-b',{values:{title:'其他活动'}})
 handler=o=>respond(o,{...viewer,scope:'account-b'});await api.session(true);erasure.clearErasedData(base,'account-a',true,false);assert.equal(storage.has(own),false);assert.equal(storage.has(registration),false);assert.equal(storage.has(other),true);assert.equal(app.globalData.viewer.scope,'account-b');storage.delete(other);storage.delete('qgroup:mini:compose:'+base+':account-b');handler=o=>respond(o,viewer);await api.session(true)
})
await check('leaving the deletion confirmation does not send or save an application',async()=>{
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,eraseSummary);const current=page('erasure');await current.load();current.data.confirmed=true;const original=wx.showModal;let confirm;wx.showModal=o=>{confirm=o};try{const before=calls.length,job=current.submit();current.onUnload();confirm.success({confirm:true});await job;assert.equal(calls.length,before);assert.equal(storage.has(erasure.erasureKey()),false)}finally{wx.showModal=original}
})
await check('text-processing refusal sends no content and acceptance stays bound to server and account',async()=>{
 const original=wx.showModal,member={...viewer,scope:'text-consent-account'};handler=o=>respond(o,member);await api.session(true);let sent=0,asked=0
 try{wx.showModal=o=>{asked++;o.success({confirm:false})};handler=o=>{sent++;respond(o,{ok:true})};await assert.rejects(api.request({url:'/api/v2/me/profile',method:'PUT',data:{nickname:'原输入',revision:0}}),/未同意/);assert.equal(sent,0)
  wx.showModal=o=>{asked++;o.success({confirm:true})};handler=o=>{sent++;assert.equal(o.header['x-wechat-content-privacy-version'],'wechat-text-2027-01-01');respond(o,{ok:true})};await api.request({url:'/api/v2/me/profile',method:'PUT',data:{nickname:'原输入',revision:0}});await api.request({url:'/api/v2/me/songs',method:'POST',data:{command:'add',song:{title:'歌曲'}}});assert.equal(sent,2);assert.equal(asked,2)
  const key='qgroup:mini:content-consent:'+encodeURIComponent(api.apiBase())+':'+member.scope+':wechat-text-2027-01-01';assert.equal(storage.get(key),true);storage.delete(key)
 }finally{wx.showModal=original;handler=o=>respond(o,viewer);await api.session(true)}
})
await check('a definitive deletion rejection can reload its range while an unknown result cannot be discarded',async()=>{
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,eraseSummary);const current=page('erasure');await current.load();current.data.confirmed=true;handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{code:'PROFILE_CHANGED',message:'资料版本已变更'},409);await current.submit();assert.equal(current.data.canReset,true);const key=erasure.erasureKey();assert.equal(storage.get(key).rejected,true)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,eraseSummary);await current.resetRejected();assert.equal(storage.has(key),false);assert.equal(current.data.pending,false);assert.equal(current.data.confirmed,false)
 current.data.confirmed=true;handler=o=>o.url.endsWith('/session')?respond(o,viewer):o.fail({});await current.submit();const original=storage.get(key);await current.resetRejected();assert.equal(storage.get(key).body.requestId,original.body.requestId);assert.equal(current.data.canReset,false);storage.delete(key)
})
const boardA='g_'+'b'.repeat(32),boardB='g_'+'c'.repeat(32),originalBoard='g_'+'a'.repeat(32)
function boardHandler(raw,groups){return o=>{
 if(o.url.endsWith('/api/v2/session'))return respond(o,raw)
 if(o.url.endsWith('/api/v2/boards'))return respond(o,{groups,originalGroupId:originalBoard})
 if(o.url.endsWith('/session')&&o.url.includes('/groups/')){const id=o.url.includes(boardA)?boardA:boardB;return respond(o,{group:groups.find(g=>g.id===id),profile:{nickname:'看板称呼',revision:1},scope:'scope-'+id,musicEpoch:0,musicAccess:{enabled:false,ready:false,revision:1},policy:{policy:{nameRegistrationAllowed:false}}})}
 respond(o,{ok:true})
}}
await check('ordinary WeChat account chooses a board and uses account and group proofs separately',async()=>{
 api.forgetSession();const raw={...viewer,scope:'board-account',navigationMode:'group_isolated',groupAccess:{mode:'enforce',state:'qq_required',allowed:false}},groups=[boardA,boardB].map(id=>({id,name:id,role:'admin',revision:1,membershipRevision:1,status:'active'}));handler=boardHandler(raw,groups)
 assert.equal((await api.session(true)).boardRequired,true);assert.equal((await api.requireMember(true)).accountScope,raw.scope);await assert.rejects(api.requireMember(),/看板/);await api.selectBoard(boardA);assert.equal(app.globalData.viewer.scope,'scope-'+boardA);assert.equal(app.globalData.viewer.accountScope,raw.scope);assert.equal(app.globalData.viewer.groupAccess,undefined)
 handler=o=>{assert.equal(o.url,api.apiBase()+'/api/v2/groups/'+boardA+'/activities');assert.equal(o.header['x-account-scope'],raw.scope);assert.equal(o.header['x-group-scope'],'scope-'+boardA);respond(o,{events:[]})};await api.request({url:'/api/v2/activities'})
 for(const [input,output] of [['/api/v2/me/activity-drafts','/api/v2/me/activity-drafts'],['/api/v2/activities/draft-results/key','/api/v2/activities/operation-results/key'],['/api/v2/activities/registration-results/key','/api/v2/activities/operation-results/key'],['/api/v2/me/create-intents/view','/api/v2/me/create-intents/view']]){handler=o=>{assert.equal(o.url,api.apiBase()+output.replace('/api/v2/','/api/v2/groups/'+boardA+'/'));assert.equal(o.header['x-group-scope'],'scope-'+boardA);respond(o,{ok:true})};await api.request({url:input})}
 handler=o=>{assert.equal(o.url,api.apiBase()+'/api/v2/me/songs');assert.equal(o.header['x-account-scope'],raw.scope);assert.equal(o.header['x-group-scope'],undefined);respond(o,{songs:[]})};await api.request({url:'/api/v2/me/songs'})
 let delayed;handler=o=>{delayed=o};const job=api.request({url:'/api/v2/activities'});handler=boardHandler(raw,groups);await api.selectBoard(boardB);respond(delayed,{events:[{id:'old'}]});await assert.rejects(job,/变更/)
 for(const id of [boardA,boardB])storage.set('qgroup:mini:personal:'+encodeURIComponent(api.apiBase())+':'+encodeURIComponent('scope-'+id)+':music',{fields:{name:'保留输入'}})
 const erasure=load('miniprogram/utils/erasure.ts');erasure.clearErasedData(api.apiBase(),raw.scope,true,false);for(const id of [boardA,boardB])assert.equal(storage.has('qgroup:mini:personal:'+encodeURIComponent(api.apiBase())+':'+encodeURIComponent('scope-'+id)+':music'),false)
 api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('unknown board creation preserves its exact command and explicitly resumes without duplicates',async()=>{
 api.forgetSession();const raw={...viewer,scope:'new-board-account',navigationMode:'group_isolated'},groups=[];handler=boardHandler(raw,groups);const current=page('boards');await current.load();current.data.name='自己的看板';let sent
 handler=o=>{if(o.url.endsWith('/api/v2/boards')&&o.method==='POST'){sent=o;o.fail({})}else boardHandler(raw,groups)(o)};await current.create();assert.equal(current.data.pending,true);const saved=storage.get(current.key);assert.equal(saved.key,sent.header['idempotency-key']);const count=calls.length;await current.create();assert.equal(calls.length,count)
 handler=o=>{if(o.url.endsWith('/api/v2/boards')&&o.method==='POST'){assert.equal(o.header['idempotency-key'],saved.key);assert.deepEqual(o.data,saved.body);groups.push({id:boardA,name:'自己的看板',role:'admin',revision:1,membershipRevision:1,status:'active'});respond(o,{id:boardA,name:'自己的看板'})}else boardHandler(raw,groups)(o)};await current.submit(saved.url,saved.body,saved);assert.equal(current.data.pending,false);assert.equal(storage.has(current.key),false);assert.equal(app.globalData.viewer.boardId,boardA)
 storage.delete('qgroup:mini:board:'+encodeURIComponent(api.apiBase())+':'+raw.scope);storage.delete('qgroup:mini:board-scopes:'+encodeURIComponent(api.apiBase())+':'+raw.scope);api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('independent account closure preserves the original secret and queries after an unknown response',async()=>{
 api.forgetSession();const raw={...viewer,scope:'account-close-user',navigationMode:'group_isolated'},summary={revision:'a'.repeat(64),musicProfiles:[],activeEvents:0,activePolls:0};handler=o=>{if(o.url.endsWith('/api/v2/account/privacy'))respond(o,summary);else boardHandler(raw,[])(o)}
 const current=page('account-erasure');await current.load();current.data.confirmed=true;let posted
 handler=o=>{if(o.url.endsWith('/api/v2/account/privacy/erase')){posted=o;o.fail({})}else boardHandler(raw,[])(o)};await current.submit();assert.equal(current.data.pending,true);const key='qgroup:mini:account-erasure:'+encodeURIComponent(api.apiBase()),saved=storage.get(key);assert.equal(saved.body.secret.length,64);assert.equal(saved.body.requestId,posted.data.requestId);assert.equal(saved.scope,raw.scope)
 const reopened=page('account-erasure');await reopened.load();assert.equal(reopened.data.pending,true);let queryCount=0
 handler=o=>{if(o.url.endsWith('/api/v2/account/privacy/receipt')){queryCount++;assert.equal(o.data.secret,saved.body.secret);respond(o,{requestId:saved.body.requestId,target:saved.body.target,status:'shared_review'})}else boardHandler({...raw,authenticated:false,scope:'visitor-after-close'},[])(o)};await reopened.check();assert.equal(queryCount,1);assert.equal(reopened.data.result.status,'shared_review');assert.equal(storage.get(key).body.requestId,saved.body.requestId);storage.delete(key);api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('new board music entry preserves an uncertain command and keeps its original board scope',async()=>{
 api.forgetSession();const raw={...viewer,scope:'music-term-account',navigationMode:'group_isolated'},groups=[{id:boardA,name:'看板',role:'admin',revision:1,membershipRevision:1,status:'active'}];handler=boardHandler(raw,groups);await api.session(true);await api.selectBoard(boardA)
 const profile={id:'new-profile'};handler=o=>o.url.endsWith('/me/music')?respond(o,profile):boardHandler(raw,groups)(o);const current=page('music-term');await current.load();current.data.name='我的音乐喜好';let sent
 handler=o=>{if(o.method==='POST'){sent=o;o.fail({})}else boardHandler(raw,groups)(o)};await current.save();assert.equal(current.data.pending,true);const saved=storage.get(current.key);assert.equal(saved.body.profileId,profile.id);assert.equal(saved.scope,'scope-'+boardA);assert.equal(sent.header['x-group-scope'],saved.scope)
 handler=o=>{if(o.method==='POST'){assert.deepEqual(o.data,saved.body);assert.equal(o.header['idempotency-key'],saved.key);respond(o,{id:'entry'})}else boardHandler(raw,groups)(o)};await current.save(saved);assert.equal(current.data.saved,true);assert.equal(storage.has(current.key),false)
 api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('cancelled text consent leaves editable board input after reopening and sends no board mutation',async()=>{
 api.forgetSession();const raw={...viewer,scope:'cancelled-board-account',navigationMode:'group_isolated'},groups=[];handler=boardHandler(raw,groups)
 const current=page('boards');await current.load();current.name({detail:{value:'保留的新看板'}});let mutations=0
 handler=o=>{if(o.method==='POST')mutations++;boardHandler(raw,groups)(o)}
 const original=wx.showModal;wx.showModal=o=>o.success({confirm:false})
 try{await current.create();assert.equal(mutations,0);assert.equal(current.data.pending,false);assert.match(current.data.error,/未同意/);assert.equal(storage.has(current.key),false)}finally{wx.showModal=original}
 const reopened=page('boards');await reopened.load();assert.equal(reopened.data.name,'保留的新看板');reopened.name({detail:{value:'可以修改'}});assert.equal(reopened.data.name,'可以修改')
 handler=boardHandler({...raw,scope:'different-board-account'},groups);await reopened.load();assert.equal(reopened.data.name,'');assert.equal(storage.get(current.key+':draft').name,'可以修改')
 api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('confirmed safety unavailability unlocks board editing while transport uncertainty retains the command',async()=>{
 api.forgetSession();const raw={...viewer,scope:'failed-board-account',navigationMode:'group_isolated'},groups=[];handler=boardHandler(raw,groups)
 const current=page('boards');await current.load();current.name({detail:{value:'安全检查未完成'}})
 handler=o=>o.method==='POST'?respond(o,{code:'CONTENT_CHECK_UNAVAILABLE',message:'检查不可用，未发布'},503):boardHandler(raw,groups)(o)
 await current.create();assert.equal(current.data.pending,false);assert.equal(storage.has(current.key),false);const reopened=page('boards');handler=boardHandler(raw,groups);await reopened.load();assert.equal(reopened.data.name,current.data.name)
 for(const status of [408,429,500,503]){
  handler=o=>o.method==='POST'?respond(o,{code:'HTTP_ERROR',message:'未知结果'},status):boardHandler(raw,groups)(o)
  await current.create();assert.equal(current.data.pending,true);assert.ok(storage.get(current.key).key);storage.delete(current.key);current.setData({pending:false})
 }
 api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('accepted board creation survives a later selection refusal and resumes without creating a second board',async()=>{
 api.forgetSession();const raw={...viewer,scope:'accepted-board-account',navigationMode:'group_isolated'},groups=[];handler=boardHandler(raw,groups)
 const current=page('boards');await current.load();current.data.name='已建立的看板';let mutations=0,refuse=true
 handler=o=>{if(o.method==='POST'){mutations++;respond(o,{id:boardA,name:current.data.name})}else if(refuse&&mutations&&o.url.endsWith('/api/v2/boards'))respond(o,{code:'FORBIDDEN',message:'暂不可读取'},403);else boardHandler(raw,groups)(o)}
 await current.create();assert.equal(mutations,1);assert.equal(current.data.pending,true);const saved=storage.get(current.key);assert.equal(saved.result.id,boardA)
 refuse=false;groups.push({id:boardA,name:current.data.name,role:'admin',revision:1,membershipRevision:1,status:'active'});await current.submit(saved.url,saved.body,saved);assert.equal(mutations,1);assert.equal(current.data.pending,false)
 api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('cancelled music-term consent retains its draft and allows changing text on reopening',async()=>{
 api.forgetSession();const raw={...viewer,scope:'cancelled-term-account',navigationMode:'group_isolated'},groups=[{id:boardB,name:'词条看板',role:'admin',revision:1,membershipRevision:1,status:'active'}];handler=boardHandler(raw,groups);await api.session(true);await api.selectBoard(boardB)
 handler=o=>o.url.endsWith('/me/music')?respond(o,null):boardHandler(raw,groups)(o);const current=page('music-term');await current.load();current.input({currentTarget:{dataset:{field:'name'}},detail:{value:'保留词条'}});let mutations=0
 handler=o=>{if(o.method==='POST')mutations++;if(o.url.endsWith('/me/music'))respond(o,null);else boardHandler(raw,groups)(o)}
 const original=wx.showModal;wx.showModal=o=>o.success({confirm:false})
 try{await current.save();assert.equal(mutations,0);assert.equal(current.data.pending,false);assert.equal(storage.has(current.key),false)}finally{wx.showModal=original}
 const reopened=page('music-term');await reopened.load();assert.equal(reopened.data.name,'保留词条');assert.equal(reopened.data.pending,false)
 handler=o=>o.method==='POST'?respond(o,{code:'CONTENT_CHECK_UNAVAILABLE',message:'未发布'},503):o.url.endsWith('/me/music')?respond(o,null):boardHandler(raw,groups)(o)
 await reopened.save();assert.equal(reopened.data.pending,false);assert.equal(storage.has(reopened.key),false);assert.equal(storage.get(reopened.key+':draft').name,'保留词条')
 api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('cancelled account text consent permits editing its nickname and retains the original login attempt',async()=>{
 api.forgetSession();const guest={...viewer,authenticated:false,scope:'cancelled-account-guest'},key='qgroup:mini:wechat:'+encodeURIComponent(api.apiBase()),requestId='550e8400-e29b-41d4-a716-446655440004'
 storage.set(key,{requestId,scope:guest.scope});const current=page('login');Object.assign(current.data,{status:'unbound',nicknameInput:'保留称呼',accepted:true,createConfirmed:true});let mutations=0
 handler=o=>{if(o.method!=='GET')mutations++;respond(o,guest)};const original=wx.showModal;wx.showModal=o=>o.success({confirm:false})
 try{await current.create();assert.equal(mutations,0);assert.equal(current.data.registrationPending,false);assert.equal(current.data.nicknameInput,'保留称呼');assert.equal(storage.get(key).requestId,requestId);assert.equal(storage.get(key).registration,undefined);current.onNickname({detail:{value:'修改称呼'}});assert.equal(current.data.nicknameInput,'修改称呼')}finally{wx.showModal=original}
 storage.delete(key);api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
await check('nickname and personal-song replays retain original uncertain commands after refusal',async()=>{
 for(const status of [409,503]){
  api.forgetSession();handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{nickname:'原称呼',revision:3});const settings=page('settings');await settings.onLoad();settings.data.nickname='原未知称呼'
  handler=o=>o.url.endsWith('/session')?respond(o,viewer):o.fail({});await settings.saveNickname();const nickname=storage.get(settings.storageKey);assert.ok(nickname)
  handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{code:'CONTENT_CHECK_UNAVAILABLE',message:'请核对'},status);await settings.saveNickname();assert.equal(settings.data.pending,true);assert.deepEqual(storage.get(settings.storageKey),nickname);storage.delete(settings.storageKey)
  handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{revision:3,limit:500,songs:[]});const personal=page('personal');await personal.onLoad({kind:'songs'});Object.assign(personal.data,{songTitle:'原未知歌曲',artist:'歌手',songVersion:'版本'});
  handler=o=>o.url.endsWith('/session')?respond(o,viewer):o.fail({});await personal.save();const song=storage.get(personal.storageKey+':pending');assert.ok(song)
  handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{code:'CONTENT_CHECK_UNAVAILABLE',message:'请核对'},status);await personal.retryPending();assert.equal(personal.data.pending,true);assert.deepEqual(storage.get(personal.storageKey+':pending'),song);storage.delete(personal.storageKey+':pending');storage.delete(personal.storageKey)
 }
})
await check('cancelled nickname input survives reopening and uncertain settings stay recoverable without a profile read',async()=>{
 api.forgetSession();handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{nickname:'原称呼',revision:3});const current=page('settings');await current.onLoad();current.onNickname({detail:{value:'保留设置称呼'}})
 const original=wx.showModal;wx.showModal=o=>o.success({confirm:false});for(const key of storage.keys())if(key.includes('content-consent'))storage.delete(key);
 try{await current.saveNickname();assert.equal(current.data.pending,false)}finally{wx.showModal=original}
 const reopened=page('settings');await reopened.onLoad();assert.equal(reopened.data.nickname,'保留设置称呼');assert.equal(reopened.data.revision,3)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):o.fail({});await reopened.saveNickname();const saved=storage.get(reopened.storageKey);assert.ok(saved)
 handler=o=>o.url.endsWith('/session')?respond(o,viewer):respond(o,{message:'读取失败'},503);const failed=page('settings');await failed.onLoad();assert.equal(failed.data.pending,true);assert.equal(failed.data.canEdit,true);assert.equal(failed.data.nickname,saved.body.nickname);storage.delete(reopened.storageKey);storage.delete(reopened.storageKey+':draft')
})
await check('cancelled registration keeps a nickname draft under its original guest identity',async()=>{
 api.forgetSession();const guest={...viewer,authenticated:false,scope:'nickname-draft-guest'},key='qgroup:mini:wechat:'+encodeURIComponent(api.apiBase()),requestId='711b74f3-5a4e-4512-8c78-9418389642a3';storage.set(key,{requestId,scope:guest.scope});handler=o=>o.url.endsWith('/session')?respond(o,guest):respond(o,{requestId,status:'unbound'})
 const current=page('login');Object.assign(current.data,{nicknameInput:'保留注册称呼',accepted:true,createConfirmed:true});const original=wx.showModal;wx.showModal=o=>o.success({confirm:false});
 try{await current.create();assert.equal(current.data.registrationPending,false)}finally{wx.showModal=original}
 const reopened=page('login');await reopened.check();assert.equal(reopened.data.nicknameInput,'保留注册称呼');assert.equal(reopened.data.registrationPending,false);reopened.onNickname({detail:{value:'修改后称呼'}});assert.equal(storage.get(key).nicknameDraft,'修改后称呼');storage.delete(key)
})
await check('a refused replay cannot discard a previously uncertain board command',async()=>{
 api.forgetSession();const raw={...viewer,scope:'uncertain-board-replay',navigationMode:'group_isolated'},groups=[];handler=boardHandler(raw,groups);const current=page('boards');await current.load();current.data.name='原未知操作'
 handler=o=>o.method==='POST'?o.fail({}):boardHandler(raw,groups)(o);await current.create();const saved=storage.get(current.key);assert.equal(current.data.pending,true)
 handler=o=>o.method==='POST'?respond(o,{code:'CONTENT_CHECK_UNAVAILABLE',message:'检查不可用'},503):boardHandler(raw,groups)(o);await current.submit(saved.url,saved.body,saved);assert.equal(current.data.pending,true);assert.equal(storage.get(current.key).key,saved.key);assert.deepEqual(storage.get(current.key).body,saved.body)
 api.forgetSession();handler=o=>respond(o,viewer);await api.session(true)
})
if(process.argv.includes('--isolated-songs')){
 const {isolatedAPI}=await import('./isolated-api.mjs')
 let mediaSongs=[]
 const safetyChecks=[]
 const test=await isolatedAPI('http://localhost:5197',{wechat:{clientId:'wx1234567890abcdef',exchange:async()=>({subject:'isolated-native-openid'}),checkText:async(openid,text,scene)=>{safetyChecks.push({openid,text,scene});return{suggest:'pass',traceId:'isolated'}}}}, {songSearch:async()=>({available:true,songs:mediaSongs,message:''}),playlistParser:async()=>({platform:'netease',name:'隔离公开歌单',total:mediaSongs.length,returned:mediaSongs.length,complete:true,skipped:0,warnings:[],songs:mediaSongs})})
 const originalFetch=globalThis.fetch;globalThis.fetch=test.noExternal
 try{
  await test.app.ready();api.forgetSession();api.setApiBase(test.origin)
  // Use the real start/bind/finish protocol with a simulated provider. A website
  // token without a linked WeChat identity must never be treated as a mini login.
  const browser=async(cookie='')=>{const r=await test.app.inject({url:'/api/v2/session',headers:{cookie}});assert.equal(r.statusCode,200,r.body);return{cookie:String(r.headers['set-cookie']||cookie).split(';')[0],viewer:r.json()}}
  const guest=await browser(),existing=await browser('kanban_session='+test.token),requestId=crypto.randomUUID()
  const auth=async(b,path,payload)=>test.app.inject({method:'POST',url:'/api/v2/auth/wechat/'+path,payload,headers:{cookie:b.cookie,origin:test.origin,'x-account-scope':b.viewer.scope,'x-csrf-token':b.viewer.csrf}})
  const started=await auth(guest,'start',{requestId,code:'isolated-code',confirm:true,acceptPrivacy:true,privacyVersion:guest.viewer.privacyVersion});assert.equal(started.statusCode,200,started.body)
  const pair=Object.fromEntries(new URLSearchParams(new URL(started.json().bindingUrl).hash.slice(1)))
  const bound=await auth(existing,'bind',{...pair,confirm:true,acceptPrivacy:true,privacyVersion:existing.viewer.privacyVersion});assert.equal(bound.statusCode,200,bound.body)
  const logged=await auth(guest,'finish',{requestId,confirm:true});assert.equal(logged.statusCode,200,logged.body)
  test.token=String(logged.headers['set-cookie']).split(';')[0].slice('kanban_session='.length);assert.ok(test.token.startsWith('wx1.'))
  handler=async o=>{try{const url=new URL(o.url),r=await test.app.inject({method:o.method,url:url.pathname+url.search,headers:{...o.header,cookie:'kanban_session='+test.token},...(o.method!=='GET'?{payload:o.data}:{})});respond(o,r.json(),r.statusCode)}catch(e){o.fail({errMsg:e.message})}}
  const sessionResponse=await test.app.inject({url:'/api/v2/session',headers:{cookie:'kanban_session='+test.token}});assert.equal(sessionResponse.statusCode,200);const member=sessionResponse.json()
  const headers={cookie:'kanban_session='+test.token,origin:test.origin,'x-account-scope':member.scope,'x-csrf-token':member.csrf,'x-wechat-content-privacy-version':'wechat-text-2027-01-01'}
  const originalLibrary=await test.app.inject({url:'/api/v2/me/songs',headers});assert.equal(originalLibrary.statusCode,200)
  const baseline=originalLibrary.json(),seen=new Set(baseline.songs.map(songLibrary.songKey))
  const retained=test.db.prepare('SELECT title,artist,version FROM anime_songs ORDER BY id LIMIT 100').all()
  mediaSongs=retained.map(s=>({...s,sourceId:null,durationMs:null})).filter(s=>{const key=songLibrary.songKey(s);if(seen.has(key)||!s.title||s.title.length>160||s.artist.length>160||s.version.length>100)return false;seen.add(key);return true}).slice(0,3)
  assert.equal(mediaSongs.length,3,'latest retained data supplies three distinct songs');assert.ok(baseline.limit-baseline.songs.length>=3)
  await check('latest clean snapshot loads all four native entry pages',async()=>{for(const name of ['index','interests','people','mine']){const current=page(name);await current.load();assert.equal(current.data.error,'',name)}})
  await check('latest clean snapshot supplies actual nickname revisions and native deletion blockers',async()=>{const settings=page('settings');await settings.onLoad();assert.equal(settings.data.error,'');assert.equal(settings.data.canEdit,true);assert.equal(typeof settings.data.revision,'number');const privacy=page('erasure');await privacy.load();assert.equal(privacy.data.error,'');assert.equal(privacy.data.member,true);assert.equal(typeof privacy.data.summary.activeEvents,'number');assert.equal(typeof privacy.data.summary.activePolls,'number')})
  await check('native search adds real retained song metadata to the same personal library',async()=>{
   const current=page('song-picker');await current.load();assert.equal(current.data.error,'');current.data.term=mediaSongs[0].title;await current.search();assert.equal(current.data.searchError,'');assert.equal(current.data.results.length,3)
   await current.add({currentTarget:{dataset:{index:0}}});assert.equal(current.data.error,'');assert.equal(current.data.pending,false);assert.match(current.data.message,/已加入/)
   const read=await test.app.inject({url:'/api/v2/me/songs',headers}),library=read.json();assert.equal(library.songs.length,baseline.songs.length+1);assert.ok(library.songs.some(s=>songLibrary.songKey(s)===songLibrary.songKey(mediaSongs[0])))
   for(const song of baseline.songs)assert.ok(library.songs.some(s=>s.id===song.id&&s.level===song.level))
  })
  await check('native public-playlist preview and explicit import persist only new selected songs',async()=>{
   const current=page('song-picker');await current.load();current.data.url='https://music.163.com/#/playlist?id=1';await current.parse();assert.equal(current.data.error,'');assert.equal(current.data.selectedCount,2);assert.equal(current.data.rows.filter(s=>s.duplicate).length,1)
   await current.importSongs();assert.equal(current.data.error,'');assert.equal(current.data.pending,false);assert.match(current.data.message,/已导入 2/)
   const reopened=page('personal');await reopened.onLoad({kind:'songs'});assert.equal(reopened.data.error,'');assert.equal(reopened.data.songs.length,baseline.songs.length+3)
  })
  await check('native anime singing survives reopening against the actual API and retained song',async()=>{
   const theme=test.db.prepare('SELECT entry_id,song_id FROM anime_themes ORDER BY entry_id LIMIT 1').get();assert.ok(theme)
   const current=page('entry');Object.assign(current.data,{kind:'anime',id:theme.entry_id});await current.load();assert.equal(current.data.error,'');assert.equal(current.data.skillError,'');assert.equal(current.data.skillsReady,true)
   const song=current.data.songs.find(s=>s.id===theme.song_id);assert.ok(song);const level=song.levelIndex===1?'2':'1';await current.skill({currentTarget:{dataset:{id:song.id}},detail:{value:level}});assert.equal(current.data.skillError,'');assert.equal(current.data.skillPending,false)
   const reopened=page('entry');Object.assign(reopened.data,{kind:'anime',id:theme.entry_id});await reopened.load();assert.equal(reopened.data.songs.find(s=>s.id===song.id).levelIndex,Number(level))
  })
  const call=async(method,url,payload)=>{const r=await test.app.inject({method,url,headers:{...headers,'idempotency-key':crypto.randomUUID()},...(payload?{payload}:{})});assert.equal(r.statusCode,200,method+' '+url+': '+r.body);return r.json()}
  await check('native activity singing and wants obey the actual participant, revision, and lock rules',async()=>{
   const values={title:'小程序歌单隔离验证',category:'约K',location:'隔离本机',startsAt:'2030-01-03T18:00:00+08:00',deadline:'2030-01-02T18:00:00+08:00',capacity:12,description:'',durationHours:3,minimumParticipants:0,withdrawalDeadline:null,visibility:'public',timezone:'Asia/Shanghai',feePolicy:'',botEnabled:false,joinOwner:true}
   const draft=await call('POST','/api/v2/activities/drafts',{values,clientIntent:crypto.randomUUID()});await call('POST','/api/v2/activities/'+draft.id+'/draft/publish',{revision:draft.revision,confirm:true,acceptConditions:true})
   const path='/api/v2/activities/'+draft.id+'/playlist',configured=await call('POST',path,{command:'settings',revision:0,enabled:true,locked:false});await call('POST',path,{command:'add',revision:configured.revision,song:mediaSongs[0]})
   const current=page('activity');Object.assign(current.data,{id:draft.id,tab:3,member:true});await current.loadPanel();assert.equal(current.data.panelError,'');assert.equal(current.data.replyPeople.length,1);const song=current.data.songs[0]
   await current.reply(song.id,{level:'yes'});assert.equal(current.data.playlistError,'');await current.reply(song.id,{wants:true});assert.equal(current.data.playlistError,'');assert.equal(current.data.playlistPending,false)
   const reopened=page('activity');Object.assign(reopened.data,{id:draft.id,tab:3,member:true});await reopened.loadPanel();assert.equal(reopened.data.songs[0].replyLevelIndex,1);assert.equal(reopened.data.songs[0].replyWants,true)
   await call('POST',path,{command:'settings',revision:reopened.playlistData.revision,enabled:true,locked:true});await reopened.loadPanel();const before=calls.length;await reopened.reply(song.id,{wants:false});assert.equal(calls.length,before);assert.match(reopened.data.playlistError,/锁定/)
  })
  assert.ok(safetyChecks.length>0);assert.ok(safetyChecks.every(p=>p.openid==='isolated-native-openid'));assert.equal(test.db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0);assert.deepEqual(test.db.pragma('foreign_key_check'),[])
  const report={passed:true,dataCapturedAt:test.status.capturedAt,sourceCommit:process.env.QGROUP_API_COMMIT,apiEntrypoint:test.apiEntrypoint,storage:'in-memory latest cleaned production snapshot',searchAndParser:'mock providers return actual songs from retained data',productionWrites:false,externalDelivery:false,checks:checks.filter(s=>s.startsWith('native ')||s.startsWith('latest '))}
  if(process.env.QGROUP_STAGE_DIR)writeFileSync(resolve(process.env.QGROUP_STAGE_DIR,'native-song-api.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600})
 }finally{globalThis.fetch=originalFetch;await test.app.close();test.db.close()}
}
if(process.argv.includes('--local')){
 api.forgetSession();api.setApiBase(process.env.QGROUP_LOCAL_API||'http://localhost:5101')
 handler=async o=>{
  assert.equal(o.method,'GET','Local data verification is read-only')
  try{const r=await fetch(o.url,{headers:o.header,signal:AbortSignal.timeout(15000)});const data=await r.json();respond(o,data,r.status,r.headers.getSetCookie())}catch(e){o.fail({errMsg:e.message})}
 }
 await check('existing isolated Beta API session and all four native root pages',async()=>{
  await api.session(true)
  for(const name of ['index','interests','people','mine']){const current=page(name);await current.load();assert.equal(current.data.error,'',`${name}: ${current.data.error}`)}
 })
 await check('existing isolated catalog, personal libraries and activity panels',async()=>{
  const interests=page('interests');await interests.load();if(interests.data.rows.length){const entry=page('entry');entry.data.id=interests.data.rows[0].id;await entry.load();assert.equal(entry.data.error,'',`music detail: ${entry.data.error}`)}
  interests.data.tab=1;await interests.load();assert.equal(interests.data.error,'');if(interests.data.rows.length){const entry=page('entry');entry.data.id=interests.data.rows[0].id;entry.data.kind='anime';await entry.load();assert.equal(entry.data.error,'',`anime detail: ${entry.data.error}`)}
  for(const kind of ['music','anime','songs','devices','history']){const library=page('library');library.data.kind=kind;await library.load();assert.equal(library.data.error,'',`${kind}: ${library.data.error}`)}
  for(const kind of ['music','anime','songs']){const editor=page('personal');await editor.onLoad({kind});assert.equal(editor.data.error,'',`${kind} editor: ${editor.data.error}`);assert.equal(editor.data.ready,true)}
  const list=page('index');await list.load();assert.ok(list.data.events.length>0,'The retained data contains activities');const detail=page('activity');detail.data.id=list.data.events[0].id;await detail.load();assert.equal(detail.data.error,'');for(let tab=1;tab<=5;tab++){detail.data.tab=tab;await detail.loadPanel();assert.equal(detail.data.panelError,'',`panel ${tab}: ${detail.data.panelError}`)}
  const inbox=page('inbox');await inbox.load();assert.equal(inbox.data.error,'')
  const drafts=page('drafts');await drafts.load();assert.equal(drafts.data.error,'');if(drafts.data.drafts.length){const form=page('compose');await form.onLoad({id:drafts.data.drafts[0].id});assert.equal(form.data.error,'');assert.equal(form.data.saved.id,drafts.data.drafts[0].id)}
  const plans=page('plan');await plans.onLoad({});assert.equal(plans.data.error,'');assert.equal(plans.data.member,true)
 })
}
console.log(JSON.stringify({passed:checks.length,checks,localReadOnly:process.argv.includes('--local')},null,2))
