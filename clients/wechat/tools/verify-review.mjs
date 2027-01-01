import {spawnSync} from 'node:child_process'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {writeFileSync} from 'node:fs'
const tools=dirname(fileURLToPath(import.meta.url)),source=resolve(tools,'../../..')
if(process.env.QGROUP_API_SOURCE!==source||!process.env.QGROUP_PREVIEW_SNAPSHOT||!process.env.QGROUP_STAGE_DIR)throw Error('需要明确候选来源、清理资料副本及 bounded runner')
const checks=[]
for(const [name,args] of [['validate.mjs',[]],['check.mjs',['--isolated-songs']],['check-wechat-api.mjs',[]]]){
 const result=spawnSync(process.execPath,['--import','tsx',resolve(tools,name),...args],{cwd:source,env:process.env,stdio:'inherit'})
 checks.push({tool:name,args,passed:result.status===0})
 if(result.status!==0){writeFileSync(resolve(process.env.QGROUP_STAGE_DIR,'review-validation.json'),JSON.stringify({passed:false,checks,uploaded:false,productionWrites:false},null,2)+'\n',{mode:0o600});process.exit(result.status||1)}
}
writeFileSync(resolve(process.env.QGROUP_STAGE_DIR,'review-validation.json'),JSON.stringify({passed:true,checks,uploaded:false,productionWrites:false,provider:'simulated; real retained data in isolated memory'},null,2)+'\n',{mode:0o600})
