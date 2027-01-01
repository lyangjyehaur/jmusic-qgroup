import {spawnSync} from 'node:child_process'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const jobs=[['tools/validate.mjs'],['tools/check.mjs','--local'],['--import','/Users/danersaka/Projects/qgroup/node_modules/tsx/dist/loader.mjs','tools/check-api.mjs'],['--import','/Users/danersaka/Projects/qgroup/node_modules/tsx/dist/loader.mjs','tools/check-wechat-api.mjs'],['--import','/Users/danersaka/Projects/qgroup/node_modules/tsx/dist/loader.mjs','tools/check-wechat-persistence.mjs']]
for(const args of jobs){const run=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit',env:process.env});if(run.status!==0)process.exit(run.status||1)}
