import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { typescriptPath } from './validate.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const stage=process.env.QGROUP_STAGE_DIR,source=process.env.QGROUP_API_SOURCE,commit=process.env.QGROUP_API_COMMIT
assert.ok(stage&&source&&commit&&process.env.QGROUP_PREVIEW_SNAPSHOT,'需要 bounded runner、后端完整 SHA 和清理副本')
const tsx=join(source,'node_modules/tsx/dist/loader.mjs'),steps=[]
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const report={passed:false,backendCommit:commit,steps,uploaded:false,productionDeployed:false}
const record=()=>writeFileSync(join(stage,'service-verification.json'),JSON.stringify(report)+'\n',{mode:0o600})
function run(cwd,args,executable=process.execPath,extra={}){
 const result=spawnSync(executable,args,{cwd,env:{...process.env,...extra},encoding:'utf8',maxBuffer:8*1024*1024})
 const step={args,exitCode:result.status,stdoutBytes:Buffer.byteLength(result.stdout||''),stdoutSha256:hash(result.stdout||''),stderr:result.stderr||'',error:result.error?.message}
 steps.push(step);record();console.log(JSON.stringify(step))
 assert.equal(result.status,0,result.stderr||result.stdout||result.error?.message)
 return result.stdout
}
let packagePath
try{
 run(source,['node_modules/vitest/vitest.mjs','run','--config','vitest.rebuild.config.ts','--maxWorkers','1','apps/api/src/wechat-runtime.test.ts','apps/api/src/wechat-reservations.test.ts','apps/api/src/boards.test.ts','apps/api/src/group-original-backup-receipts.test.ts'])
 report.backup=JSON.parse(run(root,['--import',tsx,'tools/check-wechat-backup.mjs']))
 report.persistence=JSON.parse(run(root,['--import',tsx,'tools/check-wechat-persistence.mjs']))
 report.registration=JSON.parse(run(root,['--import',tsx,'tools/check-registration.mjs']))
 const prepared=JSON.parse(run(root,['tools/prepare-service.mjs']))
 packagePath=prepared.package
 const manifestBytes=readFileSync(join(packagePath,'source-manifest.json')),manifest=JSON.parse(manifestBytes)
 assert.equal(manifest.backendCommit,commit);assert.equal(manifest.serviceBuild,true)
 const files=[]
 function walk(directory,prefix=''){
  for(const item of readdirSync(directory,{withFileTypes:true})){
   const path=join(prefix,item.name)
   assert.ok(!item.isSymbolicLink(),'服务包不得含有链接')
   if(item.isDirectory())walk(join(directory,item.name),path)
   else {assert.ok(item.isFile());files.push(path)}
  }
 }
 walk(packagePath)
 assert.deepEqual(files.filter(path=>path!=='source-manifest.json').sort(),manifest.files.map(item=>item.path).sort())
 for(const file of manifest.files){const bytes=readFileSync(join(packagePath,file.path));assert.equal(bytes.length,file.bytes);assert.equal(hash(bytes),file.sha256)}
 assert.ok(!files.some(path=>/(?:private|secret|textClipping|node_modules)/i.test(path)))
 const compiler=typescriptPath()
 run(root,[join(compiler,'bin/tsc'),'--noEmit','-p',join(packagePath,'tsconfig.json')])
 run(root,[join(root,'tools/validate-js.cjs'),packagePath,compiler],'/Applications/wechatwebdevtools.app/Contents/MacOS/Electron',{ELECTRON_RUN_AS_NODE:'1'})
 const official=process.env.WECHAT_COMPILER_DIR||'/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec'
 for(const [name,extension] of [['wcc','.wxml'],['wcsc','.wxss']])run(join(packagePath,'miniprogram'),files.filter(path=>path.startsWith('miniprogram/')&&path.endsWith(extension)).map(path=>path.slice('miniprogram/'.length)).sort(),join(official,name))
 const require=createRequire(import.meta.url),ts=require(compiler)
 for(const environment of ['develop','trial','release']){
  const cache=new Map(),storage=new Map([['qgroup:mini:api-base','https://kanban.danndann.cn/mini-preview']])
  const wx={getAccountInfoSync:()=>({miniProgram:{envVersion:environment}}),getStorageSync:key=>storage.get(key)}
  function load(file){
   file=resolve(packagePath,file);if(!file.endsWith('.ts'))file+='.ts'
   if(cache.has(file))return cache.get(file).exports
   const module={exports:{}};cache.set(file,module)
   const javascript=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
   vm.runInNewContext(javascript,{module,exports:module.exports,require:id=>load(resolve(dirname(file),id)),wx,Error,Map,Object,Promise})
   return module.exports
  }
  assert.equal(load('miniprogram/config.ts').DEVELOPMENT_SETTINGS,false)
  const api=load('miniprogram/utils/request.ts')
  assert.equal(api.apiBase(),'https://kanban.danndann.cn')
  assert.throws(()=>api.setApiBase('https://kanban.danndann.cn/mini-preview'),/仅开发版本/)
 }
 assert.match(readFileSync(join(root,'miniprogram/config-build.ts'),'utf8'),/SERVICE_BUILD = false/)
 // Retain the exact selected source manifest; the disposable copy is rebuildable.
 writeFileSync(join(stage,'service-source-manifest.json'),manifestBytes,{mode:0o600,flag:'wx'})
 report.package={files:prepared.files,bytes:prepared.bytes,manifestSha256:hash(manifestBytes),environments:['develop','trial','release'],developmentOverrideIgnored:true,sourceProjectPreserved:true}
 rmSync(packagePath,{recursive:true});report.package.disposableCopyRetired=true
 rmSync(join(stage,'wechat-persistence'),{recursive:true});report.persistence.disposableFixtureRetired=true
 report.passed=true;record();console.log(JSON.stringify(report))
}catch(error){report.error=String(error);report.expandedPackageRetained=packagePath;record();throw error}
