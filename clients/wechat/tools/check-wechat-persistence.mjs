import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isolatedAPI } from './isolated-api.mjs'
import { linkSnapshotMedia } from './snapshot-media.mjs'

const stage=process.env.QGROUP_STAGE_DIR,source=process.env.QGROUP_API_SOURCE
assert.ok(stage&&source&&process.env.QGROUP_PREVIEW_SNAPSHOT,'需要 bounded stage 和最新清理副本')
const root=join(stage,'wechat-persistence');mkdirSync(root,{mode:0o700})
const origin='https://kanban.danndann.cn',key=join(root,'session-secret'),path=join(root,'state.sqlite3'),backup=join(root,'restored.sqlite3')
writeFileSync(key,randomBytes(32).toString('hex')+'\n',{mode:0o600,flag:'wx'})
const captured=await isolatedAPI(origin)
const entry=captured.db.prepare('SELECT entry_id FROM music_selections LIMIT 1').get()
assert.ok(entry,'实际副本须有音乐成分供验证')
const snapshot=captured.status.capturedAt
const media=linkSnapshotMedia(captured.db,root)
captured.db.prepare('DELETE FROM browser_sessions').run()
writeFileSync(path,captured.db.serialize(),{mode:0o600,flag:'wx'})
await captured.app.close();captured.db.close()
const load=async file=>import(pathToFileURL(join(source,file)).href)
const {openRuntimeStorage}=await load('packages/database/src/index.ts')
const {createGroupApplication}=await load('apps/api/src/group-application.ts')
const {wechatRuntime}=await load('apps/api/src/wechat-runtime.ts')
const {createGroupPairedBackups,openGroupPairedBackup,openPairedBackup}=await load('apps/api/src/paired-backups.ts')
const {groupErasureJournal}=await load('apps/api/src/group-erasure-journal.ts')
const {originalGroupSource}=await load('apps/api/src/group-original-source.ts')
let exchanges=0
const runtime=()=>wechatRuntime({NODE_ENV:'production',REBUILD_WECHAT_APP_ID:'wx1234567890abcdef',REBUILD_WECHAT_APP_SECRET:'b'.repeat(32),REBUILD_WECHAT_SESSION_SECRET_FILE:key},async()=>{exchanges++;return new Response(JSON.stringify({openid:'isolated-durable-subject',session_key:'mock-provider-key'}))})
const noExternal=()=>{throw Error('验证禁止外部 I/O')}
const boot=async file=>{
 const {db,kind}=openRuntimeStorage(file);assert.equal(kind,'group')
 const {app}=createGroupApplication({db,origin,...runtime(),pairedBackupScheduling:false,musicTrendSampling:false,activityFormationScheduling:false,botEnabledDefault:false,activityBot:{enabled:false},songSearch:noExternal,songArtwork:noExternal,animePosterFetcher:noExternal})
 await app.ready();return {db,app,close:async()=>{await app.close();db.close()}}
}
let running=await boot(path)
try{
 const read=async(cookie='')=>{const r=await running.app.inject({url:'/api/v2/session',headers:{cookie}});assert.equal(r.statusCode,200,r.body);return {cookie:String(r.headers['set-cookie']??cookie).split(';')[0],viewer:r.json()}}
 const write=async(browser,url,payload,method='POST')=>running.app.inject({url:'/api/v2'+url,method,payload,headers:{cookie:browser.cookie,origin,'x-account-scope':browser.viewer.scope,'x-csrf-token':browser.viewer.csrf,'idempotency-key':randomUUID()}})
 const get=async(browser,url)=>{const r=await running.app.inject({url:'/api/v2'+url,headers:{cookie:browser.cookie,'x-account-scope':browser.viewer.scope}});assert.equal(r.statusCode,200,r.body);return r.json()}
 let guest=await read();const id=randomUUID(),start=await write(guest,'/auth/wechat/start',{requestId:id,code:'simulated-durable-login',confirm:true,acceptPrivacy:true,privacyVersion:guest.viewer.privacyVersion})
 assert.equal(start.statusCode,200,start.body);assert.ok(start.json().bindingUrl.startsWith(origin+'/auth/wechat/bind#'))
 await running.close();running=await boot(path);guest=await read(guest.cookie)
 const status=await get(guest,'/auth/wechat/status?requestId='+id);assert.equal(status.bindingUrl,start.json().bindingUrl);assert.equal(exchanges,1)
 const body={requestId:id,confirm:true,createAccount:true,nickname:'持久化隔离验证',acceptPrivacy:true,privacyVersion:guest.viewer.privacyVersion},created=await write(guest,'/auth/wechat/finish',body)
 assert.equal(created.statusCode,200,created.body)
 const member=await read(String(created.headers['set-cookie']).split(';')[0]),profile=await get(member,'/me/music')
 const saved=await write(member,'/me/music',{profileId:profile?.id||null,musicEpoch:member.viewer.musicEpoch,revision:profile?.revision||0,selections:[{entryId:entry.entry_id,level:2}]},'PUT');assert.equal(saved.statusCode,200,saved.body)
 const music=await get(member,'/me/music')
 const plan=await write(member,'/activity-plans',{action:'create',round:{title:'持久化隔离验证',category:'约K',location:'',description:'',deadline:'',privateNames:true,mode:'interest',range:'2030 年'}});assert.equal(plan.statusCode,200,plan.body)
 // Exercise the real paired adapter as well as SQLite's online backup. Retain
 // both group data and the native original-group receipt projection.
 const beforePaired=running.db.serialize()
 const paired=createGroupPairedBackups(running.db,groupErasureJournal(running.db),()=>new Date())
 assert.ok(paired)
 const capturedBackup=paired.capture(),pairedPath=join(root,'paired-backups',capturedBackup.id)
 const grouped=openGroupPairedBackup(pairedPath)
 try{
  for(const table of ['users','browser_sessions','group_request_results','music_profile_receipts'])assert.deepEqual(grouped.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all(),running.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())
  assert.equal(grouped.db.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(grouped.db.pragma('foreign_key_check'),[])
  grouped.assertUnchanged()
 }finally{grouped.db.close()}
 const native=openPairedBackup(join(pairedPath,'original',capturedBackup.id)),group=originalGroupSource(running.db).groupId
 try{
  const columns='user_id,request_key,signature,response_json,response_status,created_at'
  const parents=running.db.prepare('SELECT r.'+columns.split(',').join(',r.')+' FROM music_profile_receipts p JOIN group_request_results r ON r.group_id=p.group_id AND r.user_id=p.user_id AND r.request_key=p.request_key WHERE p.group_id=?').all(group)
  assert.ok(parents.length)
  for(const parent of parents)assert.deepEqual(native.db.prepare('SELECT '+columns+' FROM request_results WHERE user_id=? AND request_key=?').get(parent.user_id,parent.request_key),parent)
  assert.equal(native.db.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(native.db.pragma('foreign_key_check'),[])
 }finally{native.db.close()}
 assert.deepEqual(running.db.serialize(),beforePaired)
 await running.db.backup(backup)
 await running.close();running=await boot(backup);guest=await read(guest.cookie)
 const restored=await read(member.cookie);assert.equal(restored.viewer.authenticated,true);assert.equal(restored.viewer.scope,member.viewer.scope)
 assert.deepEqual(await get(restored,'/me/music'),music)
 assert.equal((await get(restored,'/activity-plans?id='+plan.json().id)).plans[0].id,plan.json().id)
 const replay=await write(guest,'/auth/wechat/finish',body);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.headers['set-cookie'],created.headers['set-cookie'])
 const next=await read(),nextId=randomUUID(),again=await write(next,'/auth/wechat/start',{requestId:nextId,code:'simulated-another-device',confirm:true,acceptPrivacy:true,privacyVersion:next.viewer.privacyVersion});assert.equal(again.statusCode,200,again.body);assert.equal(again.json().status,'ready')
 const finished=await write(next,'/auth/wechat/finish',{requestId:nextId,confirm:true});assert.equal(finished.statusCode,200,finished.body);assert.equal(finished.json().scope,member.viewer.scope)
 const logout=await write(restored,'/auth/logout',{confirm:true});assert.equal(logout.statusCode,200,logout.body)
 await running.close();running=await boot(backup);guest=await read(guest.cookie)
 assert.equal((await write(guest,'/auth/wechat/finish',body)).statusCode,409)
 assert.equal(running.db.prepare("SELECT count(*) n FROM account_audit WHERE action='wechat_registered'").get().n,1)
 assert.equal(running.db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0)
 assert.equal(running.db.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(running.db.pragma('foreign_key_check'),[])
 console.log(JSON.stringify({passed:true,snapshotCapturedAt:snapshot,provider:'simulated; no external I/O',productionDeployed:false,media,checks:['normal website API and session cookie','pending binding survives restart','independent account, music and activity plan survive backup and restore','complete paired backup retains group accounts, sessions and exact native music receipt parents','paired adapter leaves live database unchanged','confirmed login replay retains original session','another device returns to the same account','logout remains revoked after restart','one account creation and no bot delivery']}))
}finally{await running.close()}
