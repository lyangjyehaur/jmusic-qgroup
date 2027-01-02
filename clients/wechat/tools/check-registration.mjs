import assert from 'node:assert/strict'
import {readFileSync,existsSync,readdirSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve,dirname,join} from 'node:path'
import {createHash,randomUUID,randomBytes} from 'node:crypto'
import vm from 'node:vm'
import {typescriptPath} from './validate.mjs'
import {isolatedAPI} from './isolated-api.mjs'

const root=resolve(dirname(new URL(import.meta.url).pathname),'..'),require=createRequire(import.meta.url),ts=require(typescriptPath())
assert.ok(process.env.QGROUP_PREVIEW_SNAPSHOT&&process.env.QGROUP_STAGE_DIR,'Use a bounded stage and a fresh sanitized production snapshot')
const checks=[],check=async(name,run)=>{await run();checks.push(name)},origin='https://kanban.danndann.cn'
const loginSubjects=new Map()
const server=await isolatedAPI(origin,{wechat:{clientId:'wx1234567890abcdef',exchange:async code=>({subject:loginSubjects.get(code)}),checkText:async()=>({suggest:'pass',traceId:'isolated'})}})
await server.app.ready()
const originalGroup=server.db.prepare('SELECT group_id FROM group_memberships ORDER BY group_id LIMIT 1').get()?.group_id
const originalMembership=server.db.prepare('SELECT * FROM group_memberships ORDER BY group_id,user_id').all()
let loginSubject='',lostPath='',lastPage,environment='develop',serviceBuild=false
const storage=new Map(),cache=new Map(),calls=[],app={globalData:{viewer:null,token:'',account:null}}
const wx={
 getAccountInfoSync:()=>({miniProgram:{envVersion:environment}}),getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),removeStorageSync:k=>storage.delete(k),getStorageInfoSync:()=>({keys:[...storage.keys()]}),
 getRandomValues:o=>o.success({randomValues:new Uint8Array(randomBytes(o.length)).buffer}),login:o=>{const code=randomUUID();loginSubjects.set(code,loginSubject);o.success({code})},showModal:o=>o.success({confirm:true}),showToast(){},stopPullDownRefresh(){},setNavigationBarTitle(){},navigateTo:o=>{wx.navigation=o.url},redirectTo:o=>{wx.navigation=o.url},switchTab:o=>{wx.navigation=o.url},reLaunch:o=>{wx.navigation=o.url},setClipboardData:o=>{wx.clipboard=o.data},
 request(o){calls.push(o.url);const url=new URL(o.url);const headers={...o.header};if(headers.Origin){headers.origin=headers.Origin;delete headers.Origin}if(headers.Cookie){headers.cookie=headers.Cookie;delete headers.Cookie}
  void server.app.inject({url:url.pathname+url.search,method:o.method,headers,payload:o.method==='GET'?undefined:o.data}).then(r=>{
   if(lostPath&&o.method!=='GET'&&url.pathname.endsWith(lostPath)){console.error(JSON.stringify({simulatedLostResponse:{path:url.pathname,status:r.statusCode}}));lostPath='';o.fail({});return}
   const cookies=r.headers['set-cookie'];o.success({statusCode:r.statusCode,data:r.json(),cookies:cookies?Array.isArray(cookies)?cookies:[cookies]:[]})
  }).catch(e=>{console.error(JSON.stringify({transportFailure:{path:url.pathname,method:o.method,name:e.name,code:e.code,message:e.message}}));o.fail(e)})
 }
}
function load(file){file=resolve(root,file);if(!existsSync(file))file+='.ts';if(cache.has(file))return cache.get(file).exports
 const module={exports:{}};cache.set(file,module);let source=readFileSync(file,'utf8');if(file.endsWith('/config-build.ts')&&serviceBuild)source='export const SERVICE_BUILD=true'
 const javascript=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
 vm.runInNewContext(javascript,{module,exports:module.exports,require:id=>load(resolve(dirname(file),id)),wx,getApp:()=>app,Page:def=>{lastPage=def},Component(){},App(){},Promise,Map,Set,Date,Intl,Math,Number,String,Error,Object,Array,JSON,Uint8Array});return module.exports
}
function page(name){const file=`miniprogram/pages/${name}/${name}.ts`;cache.delete(resolve(root,file));load(file);const result={...lastPage,data:structuredClone(lastPage.data),getTabBar:()=>({setData(){}})}
 result.setData=values=>{for(const [key,value] of Object.entries(values)){let target=result.data;const parts=key.split('.');for(const part of parts.slice(0,-1))target=target[part];target[parts.at(-1)]=value}};return result
}
const api=load('miniprogram/utils/request.ts');api.setApiBase('http://127.0.0.1:5197')
// The transport uses inject, while the production origin proof is exact.
const rawRequest=wx.request;wx.request=o=>{if(o.header.Origin)o.header.Origin=origin;rawRequest(o)}
async function login(name){loginSubject='registration-check-'+name.replace(/[^A-Za-z0-9_-]/g,'-');const form=page('login');await form.check();form.data.accepted=true;await form.start();if(form.data.status==='unbound'){form.data.nicknameInput=name;form.data.createConfirmed=true;await form.create()}else{assert.equal(form.data.status,'ready',form.data.error);await form.finish()}assert.equal(form.data.member,true,form.data.error);return api.session(true)}
try{
 await check('the uploaded client contains only activity booking and account rights pages',async()=>{
  const registry=JSON.parse(readFileSync(join(root,'miniprogram/app.json')));assert.deepEqual(registry.tabBar.list.map(x=>x.text),['活动','我的'])
  const keep=['index','mine','activity','drafts','compose','settings','login','privacy','contact','account-erasure'];assert.deepEqual(readdirSync(join(root,'miniprogram/pages')).sort(),keep.sort())
  for(const name of keep)for(const extension of ['ts','json','wxml','wxss'])assert.ok(existsSync(join(root,`miniprogram/pages/${name}/${name}.${extension}`)))
  const forbidden=/\/pages\/(?:boards|interests|people|library|personal|song-picker|entry|plan|music-term|erasure)\//
  for(const name of keep)for(const extension of ['ts','wxml'])assert.doesNotMatch(readFileSync(join(root,`miniprogram/pages/${name}/${name}.${extension}`),'utf8'),forbidden)
 })
 await check('a new WeChat account creates a private activity without board selection or QQ qualification',async()=>{
  await login('Activity host');const form=page('compose');await form.initialize();if(!form.data.member)console.error(JSON.stringify({initializationFailure:{error:form.data.error,calls}}));assert.equal(form.data.member,true,form.data.error)
  Object.assign(form.data,{date:'2030-01-02',time:'18:00',deadlineDate:'2030-01-01',deadlineTime:'18:00'});form.data.values.title='Reservation integration';form.data.values.location='Isolated venue';form.data.values.joinOwner=false
  const confirm=form.confirm;form.confirm=async()=>{api.forgetSession();return true};await form.submit();assert.equal(form.data.pending,false);assert.match(form.data.error,/账号或活动范围已变更/);form.confirm=confirm;await login('Activity host');await form.initialize();
  await form.submit();assert.equal(form.data.pending,false,form.data.error);assert.match(wx.navigation,/groupId=g_[a-f0-9]{32}/)
  const options=Object.fromEntries(new URL('https://mini.test'+wx.navigation).searchParams),event=page('activity');event.onLoad(options);await event.load();assert.ok(event.data.event,event.data.error);assert.ok(event.data.sharePath,'Owner must have a specific activity invitation')
  wx.invitation=event.data.sharePath;wx.hostOptions=options
  const index=page('index');await index.load();assert.equal(index.data.events.length,1,index.data.error)
  assert.ok(!calls.some(url=>/\/api\/v2\/(?:boards|music|anime|activity-plans|time-polls)/.test(url)))
 })
 await check('an invited new account obtains only event access and recovers a lost invitation response',async()=>{
  await api.session(true);await api.request({url:'/api/v2/auth/logout',method:'POST',data:{confirm:true}});api.forgetSession();await login('Activity participant')
  const options=Object.fromEntries(new URL('https://mini.test'+wx.invitation).searchParams),event=page('activity');event.onLoad(options);await event.load();assert.ok(event.data.access,event.data.error);assert.equal(event.data.event,null)
  lostPath='/accept';await event.acceptAccess();assert.equal(event.data.accessPending,true);assert.ok(storage.get(event.accessKey()))
  await event.acceptAccess();assert.equal(event.data.accessPending,false,event.data.error);assert.ok(event.data.event,event.data.error);assert.equal(event.data.sharePath,'')
  wx.event=event;wx.participantCookie=structuredClone(storage.get('qgroup:mini:cookies:'+api.apiBase()))
 })
 await check('a committed registration survives a lost response and resource scope changes',async()=>{
  const event=wx.event;lostPath='/registration';await event.signup();assert.equal(event.data.pending,true,event.data.error);const saved=storage.get(event.pendingKey());assert.ok(saved)
  await event.load();assert.equal(event.data.pending,true,event.data.error);assert.equal(event.data.registration.selfRegistered,true)
  await event.checkPending();assert.equal(event.data.pending,false,event.data.error);assert.equal(storage.has(event.pendingKey()),false)
  const index=page('index');index.data.tab=1;await index.load();assert.equal(index.data.events.length,1,index.data.error)
  const before=calls.length;await event.signup();assert.ok(calls.slice(before).every(url=>!url.endsWith('/registration/preview')))
 })
 await check('withdrawal works without a workspace membership and account rights stay reachable',async()=>{
  const event=wx.event;await event.withdraw();assert.equal(event.data.pending,false,event.data.error);assert.equal(event.data.registration.selfRegistered,false)
  const index=page('index');index.data.tab=1;await index.load();assert.equal(index.data.events.length,0,index.data.error)
  const erasure=page('account-erasure');await erasure.load();assert.ok(erasure.data.summary,erasure.data.error);assert.equal(erasure.data.summary.activeEvents,0)
  page('contact').erase();assert.equal(wx.navigation,'/pages/account-erasure/account-erasure')
 })
 await check('switching accounts and revoked invitation access clear previous activity data',async()=>{
  api.forgetSession();await login('Activity host')
  const event=page('activity');event.onLoad(wx.hostOptions);await event.load();assert.ok(event.data.sharePath,event.data.error)
  api.forgetSession();storage.set('qgroup:mini:cookies:'+api.apiBase(),wx.participantCookie)
  server.db.prepare('DELETE FROM event_access WHERE group_id=? AND event_id=?').run(wx.hostOptions.groupId,wx.hostOptions.id)
  await event.load();assert.equal(event.data.event,null);assert.equal(event.data.sharePath,'');assert.equal(event.data.participants.length,0)
  const index=page('index');await index.load();assert.equal(index.data.events.length,0,index.data.error)
 })
 await check('account erasure recovers the original receipt after a committed response is lost',async()=>{
  const erasure=page('account-erasure');await erasure.load();assert.ok(erasure.data.summary,erasure.data.error);erasure.data.confirmed=true
  lostPath='/privacy/erase';await erasure.submit();assert.equal(erasure.data.pending,true,erasure.data.error);assert.equal(erasure.data.result,null)
  await erasure.check();assert.ok(erasure.data.result,erasure.data.error);assert.equal(erasure.data.pending,false);assert.ok(['completed','shared_review'].includes(erasure.data.result.status))
  erasure.done();assert.equal(wx.navigation,'/pages/login/login')
 })
 await check('the organizer cancels an activity and recovers a lost lifecycle response',async()=>{
  api.forgetSession();await login('Activity host')
  const event=page('activity');event.onLoad(wx.hostOptions);await event.load();event.data.cancelReason='Venue unavailable'
  lostPath='/lifecycle';await event.cancelActivity();assert.equal(event.data.pending,true,event.data.error)
  await event.checkPending();assert.equal(event.data.pending,false,event.data.error);assert.equal(event.data.event.phase,'cancelled')
  const index=page('index');index.data.tab=3;await index.load();assert.equal(index.data.events.length,1,index.data.error)
 })
 await check('trial and release builds retain the fixed production API',async()=>{
  for(const value of ['develop','trial','release']){environment=value;serviceBuild=true;cache.clear();storage.set('qgroup:mini:api-base','http://127.0.0.1:5197');const release=load('miniprogram/utils/request.ts');assert.equal(release.apiBase(),origin);assert.throws(()=>release.setApiBase('http://127.0.0.1:5197'))}
 })
 assert.deepEqual(server.db.prepare('SELECT * FROM group_memberships WHERE group_id IN ('+originalMembership.map(()=>'?').join(',')+') ORDER BY group_id,user_id').all(...originalMembership.map(x=>x.group_id)),originalMembership)
 assert.equal(server.db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0)
 assert.equal(server.db.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(server.db.pragma('foreign_key_check'),[])
 const report={passed:true,checks,snapshotCapturedAt:server.status.capturedAt,sourceDatabaseSha256:server.status.databaseSha256,originalGroup,provider:'simulated; no external I/O',productionWrites:false,originalMembershipsPreserved:true,botDelivery:false}
 writeFileSync(join(process.env.QGROUP_STAGE_DIR,'registration-client.json'),JSON.stringify(report)+'\n',{mode:0o600});console.log(JSON.stringify(report))
}finally{await server.app.close();server.db.close()}
