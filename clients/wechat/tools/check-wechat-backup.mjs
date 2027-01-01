import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { isolatedAPI } from './isolated-api.mjs'

const stage=process.env.QGROUP_STAGE_DIR,source=process.env.QGROUP_API_SOURCE
assert.ok(stage&&source&&process.env.QGROUP_PREVIEW_SNAPSHOT,'需要 bounded stage 和最新清理副本')
const baselineCommit='2727280beaf848019f30f2cb959e18983ea8d586'
const original=spawnSync('git',['-C',source,'show',baselineCommit+':apps/api/src/group-original-backup-image.ts'],{encoding:'utf8'});assert.equal(original.status,0)
const require=createRequire(join(source,'package.json')),{build}=require('esbuild'),Database=require('better-sqlite3')
const entry=join(process.env.TMPDIR||stage,'baseline-original-backup.mjs')
await build({absWorkingDir:source,stdin:{contents:original.stdout,sourcefile:'group-original-backup-image.ts',resolveDir:join(source,'apps/api/src'),loader:'ts'},outfile:entry,bundle:true,platform:'node',format:'esm',plugins:[{name:'shared-source-dependencies',setup(build){build.onResolve({filter:/^(better-sqlite3|zod)$/},args=>({path:require.resolve(args.path),external:true}))}}],tsconfig:'tsconfig.rebuild.json',logLevel:'silent'})
const {createOriginalBackupImage:baseline}=await import(pathToFileURL(entry).href)
const {createOriginalBackupImage:candidate}=await import(pathToFileURL(join(source,'apps/api/src/group-original-backup-image.ts')).href)
const {originalGroupSource}=await import(pathToFileURL(join(source,'apps/api/src/group-original-source.ts')).href)
const s=await isolatedAPI('https://kanban.danndann.cn')
try{
 await s.app.ready()
 // Sanitization removes request credentials. Save through the genuine API to
 // exercise a current receipt, without changing the retained snapshot itself.
 const cookie='kanban_session='+s.token
 const session=await s.app.inject({url:'/api/v2/session',headers:{cookie}})
 assert.equal(session.statusCode,200,session.body)
 const viewer=session.json();assert.equal(viewer.authenticated,true)
 const headers={cookie,origin:s.origin,'x-account-scope':viewer.scope,'x-csrf-token':viewer.csrf}
 const read=await s.app.inject({url:'/api/v2/me/music',headers})
 assert.equal(read.statusCode,200,read.body)
 const profile=read.json(),requestId=randomUUID()
 const selections=profile?.selections?.map(({entryId,level})=>({entryId,level}))||[]
 assert.ok(selections.length,'实际副本账号须有成分可通过正常接口保存')
 const saved=await s.app.inject({url:'/api/v2/me/music',method:'PUT',headers:{...headers,'idempotency-key':requestId},payload:{profileId:profile.id,musicEpoch:viewer.musicEpoch,revision:profile.revision,selections}})
 assert.equal(saved.statusCode,200,saved.body)
 const group=originalGroupSource(s.db).groupId,before=s.db.serialize()
 const missing=s.db.prepare(`SELECT count(*) n FROM music_profile_receipts p WHERE p.group_id=? AND NOT EXISTS(SELECT 1 FROM request_results r WHERE r.user_id=p.user_id AND r.request_key=p.request_key)`).get(group).n
 assert.ok(missing>0,'正常 API 保存须重现原群新版 receipt 父数据缺失')
 assert.ok(s.db.prepare('SELECT 1 FROM music_profile_receipts WHERE group_id=? AND request_key=?').get(group,requestId))
 assert.throws(()=>baseline(s.db,[]),/Original backup projection integrity failure/)
 const projected=candidate(s.db,[]);assert.ok(projected)
 const native=new Database(projected.image)
 try{
  assert.equal(native.pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(native.pragma('foreign_key_check'),[])
  const columns=['user_id','request_key','signature','response_json','response_status','created_at']
  const parents=s.db.prepare(`SELECT r.user_id,r.request_key,r.signature,r.response_json,r.response_status,r.created_at FROM music_profile_receipts p JOIN group_request_results r ON r.group_id=p.group_id AND r.user_id=p.user_id AND r.request_key=p.request_key WHERE p.group_id=?`).all(group)
  for(const row of parents)assert.deepEqual(native.prepare('SELECT '+columns.join(',')+' FROM request_results WHERE user_id=? AND request_key=?').get(row.user_id,row.request_key),row)
  const expected=s.db.prepare('SELECT user_id,request_key,profile_id FROM music_profile_receipts WHERE group_id=? ORDER BY user_id,request_key').all(group)
  assert.deepEqual(native.prepare('SELECT * FROM music_profile_receipts ORDER BY user_id,request_key').all(),expected)
  assert.deepEqual(s.db.serialize(),before)
  const result={passed:true,snapshotCapturedAt:s.status.capturedAt,baselineCommit,baseline:'original projection integrity failure reproduced after a normal API write on the sanitized snapshot',missingParentRows:missing,receiptRows:parents.length,candidate:'exact original receipt parents and foreign keys verified',projectionLeavesSourceUnchanged:true,imagesVerified:false,productionDeployed:false}
  writeFileSync(join(stage,'backup-projection-check.json'),JSON.stringify(result)+'\n',{mode:0o600});console.log(JSON.stringify(result))
 }finally{native.close()}
}finally{await s.app.close();s.db.close()}
