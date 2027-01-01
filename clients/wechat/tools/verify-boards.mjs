import {spawnSync} from 'node:child_process'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {writeFileSync} from 'node:fs'
const tools=dirname(fileURLToPath(import.meta.url)),source=resolve(tools,'../../..')
if(process.env.QGROUP_API_SOURCE!==source||!process.env.QGROUP_PREVIEW_SNAPSHOT||!process.env.QGROUP_STAGE_DIR)throw Error('需要明确候选来源、清理资料副本及 bounded runner')
const results=[]
const tests=['boards','wechat-auth','wechat-content-safety','wechat-runtime','group-admission','group-admission-parity','group-current-admission','account-devices','group-account-erasure','group-original-account-profile','group-original-http','http-responses','activity-plans','group-activity-drafts','group-music-catalog']
const jobs=[
 ['backend',['node_modules/vitest/vitest.mjs','run','--root',source,'--config',resolve(source,'vitest.rebuild.config.ts'),...tests.map(test=>'apps/api/src/'+test+'.test.ts'),'apps/api/testsupport/http-paths.test.ts']],
 ['types',['node_modules/typescript/bin/tsc','-p','tsconfig.rebuild.json']],
 ['http',['--import','tsx','tools/rebuild/build-http-contracts.ts','--check']],
 ['browser-http',['--import','tsx','tools/rebuild/build-browser-http.ts','--check']],
 ['native-compile',[resolve(tools,'validate.mjs')]],
 ['native-flows',['--import','tsx',resolve(tools,'check.mjs'),'--isolated-songs']],
 ['snapshot-wechat',['--import','tsx',resolve(tools,'check-wechat-api.mjs')]],
]
for(const [name,args] of jobs){
 const result=spawnSync(process.execPath,args,{cwd:source,env:process.env,stdio:'inherit'})
 results.push({name,passed:result.status===0})
 writeFileSync(resolve(process.env.QGROUP_STAGE_DIR,'boards-validation.json'),JSON.stringify({passed:results.every(result=>result.passed),results,productionWrites:false,uploaded:false,provider:'simulated; retained production data in isolated memory'},null,2)+'\n',{mode:0o600})
 if(result.error)throw result.error
}

if(results.some(result=>!result.passed))process.exit(1)
