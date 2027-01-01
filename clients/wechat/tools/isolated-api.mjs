import assert from 'node:assert/strict'
import {readFileSync,realpathSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomBytes,createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
export async function isolatedAPI(origin='http://localhost:5197',wechatOptions={},mediaOptions={}){
const project='/Users/danersaka/Projects/qgroup',source=process.env.QGROUP_API_SOURCE||join(project,'.rebuild-data/beta-personal-20261220')
assert.ok(realpathSync(source).startsWith(project+'/.rebuild-data/'))
const snapshot=process.env.QGROUP_PREVIEW_SNAPSHOT
const manifest=snapshot?JSON.parse(readFileSync(join(snapshot,'preview-snapshot.json'),'utf8')):undefined
const status=manifest?{...manifest,database:join(snapshot,'state.sqlite3.gz'),sourceCommit:manifest.apiCommit}:JSON.parse(readFileSync(join(project,'artifacts/private/beta-activity-rooms-playlist-20261221/preview-status.json'),'utf8'))
assert.ok(status.credentialsReplaced&&status.deliveryDisabled)
assert.ok(realpathSync(status.database).startsWith(project+'/artifacts/private/'))
const require=createRequire(join(source,'package.json')),Database=require('better-sqlite3')
const {createGroupApplication}=await import(pathToFileURL(join(source,'apps/api/src/group-application.ts')).href)
const apiEntrypoint={path:join(source,'apps/api/src/group-application.ts'),sha256:createHash('sha256').update(readFileSync(join(source,'apps/api/src/group-application.ts'))).digest('hex')}
let db
if(manifest){const record=manifest.files.find(x=>x.path==='state.sqlite3.gz'),compressed=readFileSync(status.database);assert.ok(record&&record.sha256===createHash('sha256').update(compressed).digest('hex'));const bytes=gunzipSync(compressed,{maxOutputLength:32*1024*1024});assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.databaseSha256);bytes[18]=1;bytes[19]=1;db=new Database(bytes)}
else{const original=new Database(status.database,{readonly:true,fileMustExist:true});try{const bytes=original.pragma('page_count',{simple:true})*original.pragma('page_size',{simple:true});assert.ok(bytes<32*1024*1024,'Snapshot must remain bounded');const snapshot=original.serialize();snapshot[18]=1;snapshot[19]=1;db=new Database(snapshot)}finally{original.close()}}
db.pragma('foreign_keys=ON');assert.equal(db.pragma('integrity_check',{simple:true}),'ok')
assert.equal(db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0)
const account=manifest?db.prepare(`SELECT m.user_id FROM group_memberships m JOIN groups g ON g.id=m.group_id JOIN users u ON u.id=m.user_id WHERE m.status='active' AND g.status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=u.id) ORDER BY u.id LIMIT 1`).get():db.prepare('SELECT user_id FROM browser_sessions WHERE user_id IS NOT NULL LIMIT 1').get();assert.ok(account)
db.prepare('DELETE FROM browser_sessions').run()
const token=randomBytes(32).toString('base64url'),previewNow=wechatOptions.previewNow||new Date(status.capturedAt),now=typeof previewNow==='function'?previewNow:()=>previewNow
db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),account.user_id,now().toISOString())
const noExternal=()=>{throw Error('External I/O disabled in isolated miniprogram API verification')}
const {app}=createGroupApplication({db,origin,now,logger:false,pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false,activityBot:{enabled:false},qq:{clientId:'isolated',authorize:noExternal,exchange:async()=>noExternal()},...wechatOptions,songSearch:mediaOptions.songSearch||noExternal,playlistParser:mediaOptions.playlistParser||noExternal,songArtwork:noExternal,animePosterFetcher:noExternal})


 return {app,db,status,token,origin,noExternal,apiEntrypoint}
}
