import {isolatedAPI} from './isolated-api.mjs'
import {registerPreviewLogin} from './preview-login.mjs'
import {randomBytes} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {readFileSync,writeFileSync} from 'node:fs'

export async function createWechatPreview({origin,base='',provider,now=()=>new Date()}={}){
 if(!process.env.QGROUP_API_SOURCE)throw Error('Set QGROUP_API_SOURCE to the verified WeChat candidate')
 if(!process.env.QGROUP_PREVIEW_SNAPSHOT)throw Error('Set QGROUP_PREVIEW_SNAPSHOT to a verified fresh sanitized snapshot')
 if(!/^https?:\/\/[^/]+$/.test(origin)||!['','/mini-preview'].includes(base))throw Error('Invalid isolated preview origin/path')
 const cookie={name:'kanban_mini_preview',path:base+'/'},csrfSecret=randomBytes(32).toString('hex')
 const s=await isolatedAPI(origin,{wechat:provider,wechatPublicPath:base,sessionCookie:cookie,csrfSecret,previewNow:now})
 s.db.prepare('DELETE FROM browser_sessions').run()
 s.db.prepare('UPDATE events SET bot_enabled=0').run()
 s.db.prepare('UPDATE time_polls SET bot_enabled=0').run()
 const source=process.env.QGROUP_API_SOURCE
 const {createSecurity,hash}=await import(pathToFileURL(join(source,'apps/api/src/security.ts')).href)
 const {PRIVACY_VERSION}=await import(pathToFileURL(join(source,'packages/contracts/src/index.ts')).href)
 const {recordConsent}=await import(pathToFileURL(join(source,'apps/api/src/privacy-consent.ts')).href)
 const security=createSecurity(s.db,origin,now,csrfSecret,undefined,undefined,cookie)
 const login=registerPreviewLogin({app:s.app,db:s.db,security,hash,now,privacyVersion:PRIVACY_VERSION,recordConsent,base})
 s.app.get('/privacy',async(request,reply)=>reply.redirect('https://kanban.danndann.cn/privacy',303))
 await s.app.ready()
 return {...s,login,cookie}
}

export function previewServer(s,{origin,base='',port,onError=()=>{}}){
 const originHost=new URL(origin).host
 return createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  const fail=(code,message)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify({message}))}
  if(![originHost,'localhost:'+req.socket.localPort,'127.0.0.1:'+req.socket.localPort].includes(req.headers.host))return fail(403,'找不到此预览')
  const raw=req.url||'/',path=raw.split('?')[0]
  if(base&&(!path.startsWith(base+'/')||/%|\.\.|\\/.test(path)))return fail(404,'找不到此预览入口')
  const url=base?raw.slice(base.length):raw,inner=url.split('?')[0],method=req.method||'GET'
  const read=['GET','HEAD'].includes(method)&&((/^\/api\/v2\/(?:health|version|session|activities(?:\/|$)|music\/|anime\/|people(?:\/|$)|me\/|activity-plans(?:\/|$)|auth\/wechat\/)/.test(inner)&&!/\/(?:admin|backups|export)(?:\/|$)/.test(inner))||['/beta/login','/auth/preview/login.js','/auth/wechat/bind','/auth/wechat/bind.js','/privacy'].includes(inner))
  const write=method==='POST'&&(/^\/api\/v2\/auth\/(?:wechat\/(?:start|finish|bind)|preview\/login)$/.test(inner)||['/api/v2/activity-plans','/api/v2/activities/drafts','/api/v2/me/notifications/read','/api/v2/me/anime','/api/v2/me/songs'].includes(inner)||/^\/api\/v2\/activities\/[^/]+\/(?:registration(?:\/preview)?|draft\/(?:publish|remove))$/.test(inner))||method==='PUT'&&(['/api/v2/me/profile','/api/v2/me/music'].includes(inner)||/^\/api\/v2\/activities\/[^/]+\/draft$/.test(inner))
  if(!read&&!write)return fail(403,'此操作未在隔离小程序预览中开放')
  let size=0;const chunks=[]
  try{
   for await(const chunk of req){size+=chunk.length;if(size>32768)return fail(413,'请求过大');chunks.push(chunk)}
   const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('kanban_mini_preview=')).join('; ')
   const headers={...req.headers,cookie};delete headers['content-length']
   const result=await s.app.inject({url,method,headers,...(size?{payload:Buffer.concat(chunks)}:{})})
   for(const [name,value] of Object.entries(result.headers))if(value!==undefined&&!['connection','transfer-encoding','content-length'].includes(name))res.setHeader(name,value)
   res.writeHead(result.statusCode);res.end(method==='HEAD'?undefined:result.rawPayload)
  }catch(e){onError(e);return fail(500,'预览未完成，请核对结果')}
 })
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=5139,origin=process.env.QGROUP_PREVIEW_ORIGIN||'http://localhost:'+port,base=process.env.QGROUP_PREVIEW_BASE||''
 const {wechatProvider}=await import(pathToFileURL(join(process.env.QGROUP_API_SOURCE,'apps/api/src/wechat-provider.ts')).href)
 const s=await createWechatPreview({origin,base,provider:wechatProvider()})
 const server=previewServer(s,{origin,base,port})
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
 const stage=process.env.QGROUP_STAGE_DIR
 const issue=()=>{if(process.env.QGROUP_PREVIEW_ACCOUNT){const grant=s.login.issue(process.env.QGROUP_PREVIEW_ACCOUNT);if(!stage)throw Error('A private bounded stage is required for test login grants');writeFileSync(join(stage,'login-grant.json'),JSON.stringify(grant,null,2)+'\n',{mode:0o600})}}
 issue();process.on('SIGUSR1',issue)
 const record={state:'running',origin,base,port,pid:process.pid,cookie:s.cookie,source:process.env.QGROUP_API_SOURCE,snapshot:process.env.QGROUP_PREVIEW_SNAPSHOT,capturedAt:s.status.capturedAt,storage:'sanitized read-only snapshot loaded in disposable memory',wechatConfigured:!!process.env.REBUILD_WECHAT_APP_SECRET_FILE,deliveryEnabled:false,stopCommand:'kill -TERM '+process.pid,purpose:'Isolated mini program login and HTTP API; no production service changes',retireWhen:'Device/login review completes or a new snapshot replaces this service'}
 if(stage)writeFileSync(join(stage,'preview.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600})
 console.log(JSON.stringify(record))
 let closing=false
 const stop=async()=>{if(closing)return;closing=true;await new Promise(resolve=>server.close(resolve));await s.app.close();s.db.close();if(stage)writeFileSync(join(stage,'preview-stopped.json'),JSON.stringify({state:'stopped',stoppedAt:new Date().toISOString(),memoryDiscarded:true})+'\n',{mode:0o600})}
 process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop())
}
