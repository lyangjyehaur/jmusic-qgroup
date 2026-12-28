import type { DisplayLanguage } from '@qgroup/contracts/language';
export function offlinePage(language: DisplayLanguage) {
  const title = language === 'zh-Hans' ? '暂时无法连线' : '暫時無法連線';
  const instruction = language === 'zh-Hans' ? '请恢复网络后重新载入。此页不提供离线账号或活动资料。' : '請恢復網路後重新載入。此頁不提供離線帳號或活動資料。';
  const action = language === 'zh-Hans' ? '重新开启活动' : '重新開啟活動';
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · 群聚</title><main><h1>${title}</h1><p>${instruction}</p><a href="/activities">${action}</a></main></html>`;
}

// Resolve the empty link against the requested document. Never interpolate a
// return URL, query, account name or activity title into the offline response.
export function betaOfflinePage(language:DisplayLanguage, group:string, nonce:string){
  const hans=language==='zh-Hans';
  const title=hans?'暂时无法连线':'暫時無法連線';
  const hint=hans?'请检查网络后重试，离线时无法查看或提交数据。':'請檢查網路後重試，離線時無法查看或提交資料。';
  const retry=hans?'重试当前页面':'重試目前頁面';
  const list=hans?'活动列表':'活動列表';
  const home=/^\/g\/g_[a-f0-9]{32}$/.test(group)?group:'';
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · 群聚</title>
<style nonce="${nonce}">
:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif}
body{display:grid;place-content:center;margin:0;min-height:100svh;background:light-dark(#f8f9fb,#151519)}
main{padding:24px;max-width:22rem}h1{font-size:1.45rem;margin:0}p{opacity:.75;margin:8px 0 24px}
a{display:block;text-align:center;padding:12px;border-radius:14px;text-decoration:none;color:CanvasText}
a:first-of-type{color:Canvas;background:CanvasText;font-weight:600;margin-bottom:8px}
</style><main><h1>${title}</h1><p>${hint}</p><a href="">${retry}</a><a href="${home}/beta/activities">${list}</a></main></html>`;
}
