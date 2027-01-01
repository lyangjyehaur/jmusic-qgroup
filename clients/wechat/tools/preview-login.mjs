import {randomBytes} from 'node:crypto'

// Only mounted by the isolated preview tool. No production credential or QQ provider.
export function registerPreviewLogin({app,db,security,hash,now,privacyVersion,recordConsent,base=''}){
 const grants=new Map()
 function eligible(userId){return db.prepare(`SELECT u.id,u.nickname FROM users u JOIN group_memberships m ON m.user_id=u.id JOIN groups g ON g.id=m.group_id WHERE u.id=? AND m.status='active' AND g.status='active' AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=u.id) LIMIT 1`).get(userId)}
 function issue(userId){const user=eligible(userId);if(!user)throw Error('Choose an active account from the private snapshot');const code=randomBytes(32).toString('base64url'),expiresAt=new Date(now().getTime()+600000).toISOString();grants.set(hash(code),{userId,expiresAt});return {code,expiresAt,nickname:user.nickname,loginURL:security.origin+base+'/beta/login',purpose:'Single-use login for this isolated snapshot only'}}
 app.post('/api/v2/auth/preview/login',{config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(request,reply)=>{
  const body=request.body
  if(!body||Object.keys(body).sort().join(',')!=='acceptPrivacy,code,confirm,privacyVersion,requestId'||typeof body.code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(body.code)||typeof body.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(body.requestId)||body.confirm!==true||body.acceptPrivacy!==true||body.privacyVersion!==privacyVersion)return reply.code(400).send({message:'请核对测试码并同意当前隐私政策'})
  let device
  try{device=security.write(request)}catch(e){return reply.code(e.status||403).send({message:e.message})}
  const key=hash(body.code),grant=grants.get(key)
  if(!grant||grant.expiresAt<=now().toISOString())return reply.code(409).send({message:'测试码已失效，请重新取得'})
  const user=eligible(grant.userId);if(!user)return reply.code(403).send({message:'测试账号已停用'})
  try{security.assertAllowed(user.id,request)}catch(e){return reply.code(e.status||403).send({message:e.message})}
  if(grant.owner){
   const live=db.prepare('SELECT user_id FROM browser_sessions WHERE token_hash=?').get(hash(grant.token))
   if(grant.requestId!==body.requestId||(device.tokenHash!==grant.owner&&device.tokenHash!==hash(grant.token))||live?.user_id!==user.id)return reply.code(409).send({message:'测试码已使用，请先核对当前账号'})
   security.setCookie(reply,grant.token);return {ok:true,nickname:user.nickname}
  }
  if(device.kind!=='visitor')return reply.code(409).send({message:'当前已登录，请先核对账号'})
  const token=randomBytes(32).toString('base64url')
  db.transaction(()=>{
   db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(token),user.id,now().toISOString())
   db.prepare('INSERT OR IGNORE INTO browser_accounts VALUES(?,?,?)').run(hash(token),user.id,now().toISOString())
   recordConsent(db,user.id,now().toISOString(),'explicit')
   db.prepare('INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,?,?,?)').run(user.id,'preview_login','{}',now().toISOString())
   db.prepare('UPDATE visitor_sessions SET expires_at=? WHERE token_hash=?').run(grant.expiresAt,device.tokenHash)
  }).immediate()
  Object.assign(grant,{owner:device.tokenHash,requestId:body.requestId,token})
  security.setCookie(reply,token);return {ok:true,nickname:user.nickname}
 })
 app.get('/beta/login',async(request,reply)=>reply.header('Cache-Control','no-store').header('Referrer-Policy','no-referrer').type('text/html').send(`<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>测试登录</title><style>body{font:16px system-ui;max-width:480px;margin:32px auto;padding:0 20px;line-height:1.6}input[type=text]{width:100%;box-sizing:border-box;padding:10px}label{display:block;margin:16px 0}button{font:inherit;padding:10px 20px}#error{color:#a21}</style><h1>测试登录</h1><p>仅操作隔离资料副本，停止预览后服务端修改会丢弃。</p><p id="status">正在读取账号</p><form hidden><label>测试码<input id="code" type="text" autocomplete="off" spellcheck="false" required maxlength="43"></label><label><input id="privacy" type="checkbox" required>已阅读并同意<a href="${base}/privacy" target="_blank" rel="noreferrer">隐私政策</a></label><button>确认登录</button></form><p id="error" role="alert"></p><script defer src="${base}/auth/preview/login.js"></script></html>`))
 app.get('/auth/preview/login.js',async(request,reply)=>reply.header('Cache-Control','no-store').type('application/javascript').send(`(()=>{
 const base=${JSON.stringify(base)},form=document.querySelector('form'),el=id=>document.getElementById(id);let viewer;
 const api=async(path,body)=>{const r=await fetch(base+'/api/v2/'+path,{method:body?'POST':'GET',credentials:'same-origin',headers:{'Content-Type':'application/json',...(body?{'x-account-scope':viewer.scope,'x-csrf-token':viewer.csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});const value=await r.json();if(!r.ok)throw Error(value.message||value.error?.message||'操作未完成，请核对账号');return value;};
 const check=async()=>{viewer=await api('session');el('status').textContent=viewer.authenticated?'当前账号：'+viewer.nickname+'。请重新打开小程序的绑定连结。':'请输入此隔离预览的测试码';form.hidden=viewer.authenticated;};
 check().catch(e=>el('error').textContent=e.message);
 form.addEventListener('submit',async e=>{e.preventDefault();if(!el('privacy').checked)return;const button=form.querySelector('button');button.disabled=true;el('error').textContent='';try{const requestId=sessionStorage.getItem('mini-preview:login-request')||crypto.randomUUID();sessionStorage.setItem('mini-preview:login-request',requestId);await api('auth/preview/login',{requestId,code:el('code').value.trim(),confirm:true,acceptPrivacy:true,privacyVersion:viewer.privacyVersion});await check();sessionStorage.removeItem('mini-preview:login-request');el('code').value='';}catch(e){el('error').textContent=e.message+'；刷新页面可核对登录结果';button.disabled=false;}});
})();`))
 return {issue}
}
