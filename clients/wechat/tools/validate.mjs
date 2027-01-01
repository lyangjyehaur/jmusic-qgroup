import {createRequire} from 'node:module'
import {existsSync,readdirSync} from 'node:fs'
import {dirname,resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),require=createRequire(import.meta.url)
export function typescriptPath(){
 for(const candidate of [process.env.TYPESCRIPT_PATH,'typescript','/Users/danersaka/Projects/qgroup/node_modules/typescript'].filter(Boolean)){
  try{return dirname(require.resolve(candidate+'/package.json'))}catch{}
 }
 throw Error('找不到 TypeScript；请安装工程依赖或指定 TYPESCRIPT_PATH')
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const compiler=typescriptPath();const result=spawnSync(process.execPath,[join(compiler,'bin/tsc'),'--noEmit','-p',join(root,'tsconfig.json')],{cwd:root,encoding:'utf8'});if(result.status!==0){process.stderr.write(result.stdout+result.stderr);process.exit(result.status||1)}
 const mini=join(root,'miniprogram'),official=process.env.WECHAT_COMPILER_DIR||'/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec'
 const files=[];function walk(path){for(const entry of readdirSync(join(mini,path),{withFileTypes:true})){const name=join(path,entry.name);if(entry.isDirectory())walk(name);else files.push(name)}}walk('')
 const checks=[{compiler:'TypeScript',passed:true}]
 const javascript=spawnSync('/Applications/wechatwebdevtools.app/Contents/MacOS/Electron',[join(root,'tools/validate-js.cjs'),root,compiler],{cwd:root,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},encoding:'utf8',maxBuffer:4*1024*1024});if(javascript.status!==0){process.stderr.write(javascript.stdout+javascript.stderr);process.exit(javascript.status||1)}checks.push(JSON.parse(javascript.stdout.trim()))
 for(const [name,ext] of [['wcc','.wxml'],['wcsc','.wxss']]){if(!existsSync(join(official,name)))throw Error('找不到微信官方编译器；请安装开发者工具或指定 WECHAT_COMPILER_DIR');const inputs=files.filter(f=>f.endsWith(ext)).sort(),run=spawnSync(join(official,name),inputs,{cwd:mini,encoding:'utf8',maxBuffer:4*1024*1024});const check={compiler:name,files:inputs.length,passed:run.status===0,stderr:run.stderr};checks.push(check);if(!check.passed){process.stderr.write(JSON.stringify(check)+'\n');process.exit(1)}}
 console.log(JSON.stringify({passed:true,checks},null,2))
}
