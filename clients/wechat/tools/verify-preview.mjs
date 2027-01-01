import {spawnSync} from 'node:child_process'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const mini=resolve(dirname(fileURLToPath(import.meta.url)),'..'),api=process.env.QGROUP_API_SOURCE
if(!api||!process.env.QGROUP_PREVIEW_SNAPSHOT)throw Error('Set the candidate and fresh private snapshot explicitly')
const tsx='/Users/danersaka/Projects/qgroup/node_modules/tsx/dist/loader.mjs'
const run=(cwd,args,exe=process.execPath)=>{console.log(JSON.stringify({cwd,args}));const r=spawnSync(exe,args,{cwd,stdio:'inherit',env:process.env});if(r.status!==0)process.exit(r.status||1)}
run(api,['tools/rebuild/test_preview_sanitizer.py'],'python3')
run(api,['./node_modules/typescript/bin/tsc','-p','tsconfig.rebuild.json'])
run(api,['--import',tsx,'tools/rebuild/build-http-contracts.ts','--check'])
run(api,['--import',tsx,'tools/rebuild/build-browser-http.ts','--check'])
run(api,['./node_modules/vitest/vitest.mjs','run','--config','vitest.rebuild.config.ts','apps/api/src/wechat-auth.test.ts','apps/api/src/auth.test.ts','apps/api/src/group-original-auth.test.ts','apps/api/src/group-admission.test.ts','apps/api/src/group-current-admission.test.ts','apps/api/src/account-devices.test.ts','apps/api/testsupport/http-contracts.test.ts','apps/api/testsupport/http-access.test.ts','apps/api/testsupport/http-openapi.test.ts','packages/contracts/src/http/responses.test.ts'])
run(mini,['tools/validate.mjs'])
run(mini,['tools/check.mjs'])
for(const name of ['check-api','check-wechat-api','check-wechat-preview'])run(mini,['--import',tsx,'tools/'+name+'.mjs'])
