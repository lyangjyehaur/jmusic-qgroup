import {isolatedAPI} from './isolated-api.mjs'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
const port=5138,origin='http://localhost:'+port
const {app,db,status,token,noExternal,apiEntrypoint}=await isolatedAPI(origin)
const originalFetch=globalThis.fetch;globalThis.fetch=noExternal
// Only the disposable in-memory copy is changed. No bot worker is attached.
const disabled=db.prepare('UPDATE events SET bot_enabled=0 WHERE bot_enabled!=0').run().changes
app.addHook('onRequest',async(request,reply)=>{
 if(request.headers.host!=='localhost:'+port&&request.headers.host!=='127.0.0.1:'+port)return reply.code(403).send({code:'LOCAL_PREVIEW_ONLY'})
 request.headers.cookie='kanban_session='+token
 request.cookies={...request.cookies,kanban_session:token}
 if(!request.url.startsWith('/api/v2/'))return reply.code(404).send({code:'NOT_FOUND'})
 if(['GET','HEAD','OPTIONS'].includes(request.method))return
 const path=request.url.split('?')[0]
 const allowed=request.method==='POST'&&(path==='/api/v2/activity-plans'||path==='/api/v2/activities/drafts'||path==='/api/v2/me/notifications/read'||path==='/api/v2/me/anime'||path==='/api/v2/me/songs'||/^\/api\/v2\/activities\/[^/]+\/(?:registration(?:\/preview)?|draft\/(?:publish|remove))$/.test(path))||request.method==='PUT'&&(path==='/api/v2/me/profile'||path==='/api/v2/me/music'||/^\/api\/v2\/activities\/[^/]+\/draft$/.test(path))
 if(!allowed)return reply.code(403).send({code:'PREVIEW_ONLY',message:'此隔离预览只开放小程序已迁移的写入操作。'})
})
let stopping=false
async function stop(){if(stopping)return;stopping=true;await app.close();db.close();globalThis.fetch=originalFetch;if(process.env.QGROUP_STAGE_DIR)writeFileSync(join(process.env.QGROUP_STAGE_DIR,'preview-stopped.json'),JSON.stringify({state:'stopped',origin,stoppedAt:new Date().toISOString(),memoryDiscarded:true})+'\n')}
process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop())
await app.listen({host:'127.0.0.1',port})
const record={state:'running',origin,pid:process.pid,capturedAt:status.capturedAt,sourceDatabase:status.database,referencePreviewCommit:status.sourceCommit,referencePreviewManifest:status.sourceManifest,apiEntrypoint,storage:'memory only; source read-only',credentialsReplaced:true,externalDelivery:false,originalPreviewChanged:false,disabledBotEvents:disabled,stopCommand:'kill -TERM '+process.pid,purpose:'Native mini program development; stop after the review, memory edits are disposable'}
if(process.env.QGROUP_STAGE_DIR)writeFileSync(join(process.env.QGROUP_STAGE_DIR,'preview.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600})
console.log(JSON.stringify({...record,sourceDatabase:undefined,sourceManifest:undefined},null,2))
