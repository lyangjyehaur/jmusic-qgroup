import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createWechatPreview,previewServer} from './wechat-preview.mjs'
const origin='https://kanban.danndann.cn',base='/mini-preview'
let current=new Date(),exchanges=0
const s=await createWechatPreview({origin,base,now:()=>current,provider:{clientId:'wx1234567890abcdef',exchange:async()=>{exchanges++;return {subject:'isolated-device-subject'}}}})
let server
try{
 const read=async(cookie='')=>{const r=await s.app.inject({url:'/api/v2/session',headers:{cookie}});assert.equal(r.statusCode,200,r.body);return {cookie:String(r.headers['set-cookie']??cookie).split(';')[0],viewer:r.json()}}
 const write=async(browser,path,payload,headers={})=>s.app.inject({remoteAddress:browser.ip||'127.0.0.1',method:'POST',url:'/api/v2/auth/'+path,payload,headers:{cookie:browser.cookie,origin,'x-account-scope':browser.viewer.scope,'x-csrf-token':browser.viewer.csrf,...headers}})
 const guest=await read(),other=await read()
 other.ip='192.0.2.2'
 assert.equal((await read('kanban_session=production-cookie')).viewer.authenticated,false)
 assert.match(guest.cookie,/^kanban_mini_preview=/)
 const account=s.db.prepare(`SELECT u.id FROM users u JOIN group_memberships m ON m.user_id=u.id WHERE m.status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=u.id) ORDER BY u.id LIMIT 1`).get()
 const grant=s.login.issue(account.id),payload={requestId:randomUUID(),code:grant.code,confirm:true,acceptPrivacy:true,privacyVersion:guest.viewer.privacyVersion}
 const beforeUsers=s.db.prepare('SELECT count(*) n FROM users').get().n
 const denied=await write(guest,'preview/login',payload,{origin:'https://evil.invalid'});assert.equal(denied.statusCode,403,denied.body)
 const deniedCSRF=await write(guest,'preview/login',payload,{'x-csrf-token':'0'.repeat(64)});assert.equal(deniedCSRF.statusCode,403,deniedCSRF.body)
 const login=await write(guest,'preview/login',payload);assert.equal(login.statusCode,200,login.body);assert.match(String(login.headers['set-cookie']),/Path=\/mini-preview\//);assert.match(String(login.headers['set-cookie']),/HttpOnly/);assert.match(String(login.headers['set-cookie']),/Secure/)
 const member=await read(String(login.headers['set-cookie']).split(';')[0]);assert.equal(member.viewer.authenticated,true)
 const repeat=await write(guest,'preview/login',payload);assert.equal(repeat.statusCode,200,repeat.body);assert.equal(repeat.headers['set-cookie'],login.headers['set-cookie'])
 assert.equal((await write(other,'preview/login',payload)).statusCode,409)
 const music=async(browser)=>{const r=await s.app.inject({url:'/api/v2/me/music',headers:{cookie:browser.cookie,'x-account-scope':browser.viewer.scope}});assert.equal(r.statusCode,200,r.body);return r.json()}
 const before=await music(member),miniGuest=await read(),requestId=randomUUID()
 const start=await write(miniGuest,'wechat/start',{requestId,code:'mock-one-device',confirm:true,acceptPrivacy:true,privacyVersion:miniGuest.viewer.privacyVersion});assert.equal(start.statusCode,200,start.body);assert.equal(start.json().status,'unbound')
 const status=await s.app.inject({url:'/api/v2/auth/wechat/status?requestId='+requestId,headers:{cookie:miniGuest.cookie,'x-account-scope':miniGuest.viewer.scope}});assert.equal(status.statusCode,200,status.body);assert.equal(exchanges,1)
 const pairing=Object.fromEntries(new URLSearchParams(new URL(status.json().bindingUrl).hash.slice(1)))
 const bind=await write(member,'wechat/bind',{...pairing,confirm:true,acceptPrivacy:true,privacyVersion:member.viewer.privacyVersion});assert.equal(bind.statusCode,200,bind.body)
 const finish=await write(miniGuest,'wechat/finish',{requestId,confirm:true});assert.equal(finish.statusCode,200,finish.body)
 const mini=await read(String(finish.headers['set-cookie']).split(';')[0]);assert.equal(mini.viewer.scope,member.viewer.scope);assert.deepEqual(await music(mini),before);assert.deepEqual(await music(member),before)
 const retryFinish=await write(miniGuest,'wechat/finish',{requestId,confirm:true});assert.equal(retryFinish.statusCode,200,retryFinish.body)
 assert.equal(s.db.prepare('SELECT count(*) n FROM users').get().n,beforeUsers);assert.equal(s.db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0)
 const loginHTML=await s.app.inject({url:'/beta/login'});assert.equal(loginHTML.statusCode,200);assert.ok(loginHTML.body.includes(base+'/auth/preview/login.js'));assert.ok(!loginHTML.body.includes(grant.code))
 let transportError
 server=previewServer(s,{origin,base,port:0,onError:e=>transportError=e});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const address='http://127.0.0.1:'+server.address().port
 const get=async(path)=>fetch(address+path,{headers:{host:new URL(origin).host},redirect:'manual'})
 assert.equal((await get(base+'/api/v2/health')).status,200,transportError?.message);assert.equal((await get('/api/v2/health')).status,404);assert.equal((await get(base+'/api/v2/admin/users')).status,403)
 assert.equal((await get(base+'/beta/login')).status,200);assert.equal((await get(base+'/auth/wechat/bind')).status,200)
 const deniedPost=await fetch(address+base+'/api/v2/auth/register-name',{method:'POST',headers:{host:new URL(origin).host,'content-type':'application/json'},body:'{}'});assert.equal(deniedPost.status,403)
 const logout=await write(member,'logout',{confirm:true});assert.equal(logout.statusCode,200,logout.body)
 const revoked=await write(guest,'preview/login',payload);assert.equal(revoked.statusCode,409,revoked.body)
 const expired=s.login.issue(account.id);current=new Date(current.getTime()+600001);assert.equal((await write(other,'preview/login',{...payload,requestId:randomUUID(),code:expired.code})).statusCode,409)
 console.log(JSON.stringify({passed:true,snapshotCapturedAt:s.status.capturedAt,apiCommit:s.status.apiCommit,provider:'simulated; no real WeChat authorization',checks:['schema22 fresh sanitized data','independent Secure/HttpOnly cookie','test login Origin/CSRF and one device only','lost login and finish response recovery','grant expiry and revoked session protection','existing-account WeChat binding preserves music and browser account','exact prefixed transport and denied production/admin operations','no new user or bot delivery'],deviceAcceptance:false},null,2))
}finally{if(server)await new Promise(resolve=>server.close(resolve));await s.app.close();s.db.close()}
