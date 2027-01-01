import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'

// Reuse verified immutable private fixture media; never modify or fetch images.
export function linkSnapshotMedia(db,output){
 const privateRoot='/Users/danersaka/Projects/qgroup/artifacts/private'
 const roots=JSON.parse(process.env.QGROUP_MEDIA_SOURCES||'[]')
 assert.ok(Array.isArray(roots)&&roots.length,'完整配对备份需要 QGROUP_MEDIA_SOURCES 指定已保全的实际图片副本')
 for(const root of roots)assert.ok(isAbsolute(root)&&realpathSync(root).startsWith(privateRoot+sep),'图片来源必须在已计量的私人目录')
 const records=[]
 for(const [table,folder] of [['image_assets','images'],['anime_poster_assets','anime-posters']]){
  for(const asset of db.prepare('SELECT digest,size,mime FROM '+table+' ORDER BY digest').all()){
   assert.match(asset.digest,/^[a-f0-9]{64}$/)
   const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[asset.mime]
   assert.ok(extension)
   const path=join(folder,asset.digest.slice(0,2),asset.digest+'.'+extension)
   const source=roots.map(root=>join(root,path)).find(existsSync)
   assert.ok(source,'图片副本缺少 '+asset.digest)
   assert.equal(realpathSync(source),resolve(source),'图片来源不能经过链接')
   const info=lstatSync(source),bytes=readFileSync(source)
   assert.ok(info.isFile()&&!info.isSymbolicLink());assert.equal(bytes.length,asset.size)
   assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.digest)
   records.push({path,source,sha256:asset.digest,bytes:asset.size,mode:info.mode,device:info.dev,inode:info.ino})
  }
 }
 if(records.length){
  const opened=spawnSync('lsof',['-t','--',...records.map(item=>item.source)],{encoding:'utf8',timeout:20000})
  assert.equal(opened.status,1,'图片副本仍被使用或无法核对');assert.equal(opened.stdout,'');assert.equal(opened.stderr,'')
 }
 for(const item of records){
  const current=lstatSync(item.source)
  assert.equal(current.dev,item.device);assert.equal(current.ino,item.inode);assert.equal(current.mode,item.mode)
  const target=join(output,item.path);mkdirSync(dirname(target),{mode:0o700,recursive:true});linkSync(item.source,target)
  const linked=lstatSync(target)
  assert.equal(linked.dev,item.device);assert.equal(linked.ino,item.inode);assert.equal(linked.mode,item.mode)
 }
 writeFileSync(join(process.env.QGROUP_STAGE_DIR,'snapshot-media-links.json'),JSON.stringify({version:1,roots,records,newPayloadBytes:0,usage:'read-only paired backup verification',retirement:'remove successful-stage fixture links after verification'})+'\n',{mode:0o600,flag:'wx'})
 return {files:records.length,bytes:records.reduce((total,item)=>total+item.bytes,0),newPayloadBytes:0}
}
