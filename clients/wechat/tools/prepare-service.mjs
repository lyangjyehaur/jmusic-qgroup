import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Produce a reviewable disposable package; never upload or modify the developer project.
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const stage=process.env.QGROUP_STAGE_DIR,source=process.env.QGROUP_API_SOURCE,commit=process.env.QGROUP_API_COMMIT
if(!stage||!source||!commit||!/^[a-f0-9]{40}$/.test(commit))throw Error('需要 bounded stage、后端来源和完整提交 SHA')
function git(args){const r=spawnSync('git',['-C',source,...args],{encoding:'utf8'});if(r.status!==0)throw Error('无法核对后端来源');return r.stdout.trim()}
if(git(['rev-parse','HEAD'])!==commit||git(['status','--porcelain']))throw Error('后端来源须为指定提交的干净工作目录')
const output=join(resolve(stage),'mini-service-package');mkdirSync(output,{mode:0o700})
const files=[]
function copy(path){
 const input=join(root,path),info=lstatSync(input)
 if(info.isSymbolicLink())throw Error('服务包不接受来源链接')
 if(info.isDirectory()){mkdirSync(join(output,path),{recursive:true,mode:0o700});for(const name of readdirSync(input).sort())copy(join(path,name));return}
 if(!info.isFile()||!/^.*\.(?:ts|json|wxml|wxss|png|svg)$/.test(path))throw Error('服务包含有未经选择的文件')
 let raw=readFileSync(input)
 if(path==='miniprogram/config-build.ts')raw=Buffer.from('export const SERVICE_BUILD = true\n')
 writeFileSync(join(output,path),raw,{mode:0o600,flag:'wx'})
 files.push({path:relative(output,join(output,path)),bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex')})
}
for(const path of ['miniprogram','typings','project.config.json','tsconfig.json'])copy(path)
const record={version:1,backendCommit:commit,api:'https://kanban.danndann.cn',serviceBuild:true,uploaded:false,releaseApproval:false,files}
writeFileSync(join(output,'source-manifest.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600,flag:'wx'})
console.log(JSON.stringify({package:output,backendCommit:commit,files:files.length,bytes:files.reduce((n,x)=>n+x.bytes,0),uploaded:false}))
