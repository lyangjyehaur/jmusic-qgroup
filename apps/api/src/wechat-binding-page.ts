export function wechatBindingHTML(base: string) {
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>綁定微信</title><style>body{font:16px system-ui;margin:32px auto;padding:0 20px;max-width:480px;line-height:1.6}button{font:inherit;padding:10px 20px;margin-top:16px}label{display:block;margin-top:20px}#code{font:32px monospace}#error{color:#a21}</style><h1>綁定微信</h1><p id="status">正在讀取帳號</p><p id="name"></p><p id="code"></p><form hidden><label><input type="checkbox" id="match" required>配對碼與小程序相同，並同意<a href="${base}/privacy" target="_blank" rel="noreferrer">隱私政策</a></label><p>此微信將綁定上方帳號。請確認帳號與配對碼後再繼續。</p><button>確認綁定</button></form><p id="error" role="alert"></p><a hidden id="login" href="${base}/beta/login">前往網站登入</a><script src="${base}/auth/wechat/bind.js" defer></script></html>`;
}
export function wechatBindingScript(base: string) {
  return `(() => {
 const base=${JSON.stringify(base)}, params=new URLSearchParams(location.hash.slice(1));
 const data={attemptId:params.get('attemptId'),key:params.get('key'),pairingCode:params.get('pairingCode')};
 history.replaceState(null,'',location.pathname);
 const el=id=>document.getElementById(id), form=document.querySelector('form'); let viewer;
 const api=async(path,body)=>{const r=await fetch(base+'/api/v2/'+path,{method:body?'POST':'GET',credentials:'same-origin',headers:{'Content-Type':'application/json',...(viewer?{'x-account-scope':viewer.scope,'x-csrf-token':viewer.csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});const value=await r.json();if(!r.ok)throw Error(value.message||value.error?.message||'操作未完成，請重新確認');return value;};
 (async()=>{viewer=await api('session');if(!viewer.authenticated){el('status').textContent='請先在本站登入，再重新開啟小程序提供的綁定連結。';el('login').hidden=false;return;}const result=await api('auth/wechat/binding?'+new URLSearchParams(data));el('status').textContent='請核對目前帳號與小程序配對碼';el('name').textContent='帳號：'+result.nickname;el('code').textContent=result.pairingCode;form.hidden=false;})().catch(e=>{el('status').textContent='無法開啟綁定';el('error').textContent=e.message;});
 form.addEventListener('submit',async e=>{e.preventDefault();if(!el('match').checked)return;const button=form.querySelector('button');button.disabled=true;el('error').textContent='';try{await api('auth/wechat/bind',{...data,confirm:true,acceptPrivacy:true,privacyVersion:viewer.privacyVersion});form.hidden=true;el('status').textContent='綁定已完成，請返回小程序核對帳號並確認登入。';}catch(e){el('error').textContent=e.message;button.disabled=false;}});
})();`;
}
