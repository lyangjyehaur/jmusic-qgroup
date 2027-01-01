export const WECHAT_CONTENT_PRIVACY_VERSION='wechat-text-2027-01-01'
export function hasEditableText(url:string,data:object|undefined):boolean {
 url=url.replace(/^\/api\/v2\/groups\/g_[a-f0-9]{32}\//,'/api/v2/');
 if(!data)return false
 if(/^\/api\/v2\/activities\/[^/]+\/draft\/publish$/.test(url))return true
 if(!/^\/api\/v2\/(?:boards$|me\/(?:profile|music(?:\/(?:fields|entries))?|songs)$|activities(?:\/|$)|activity-plans$|auth\/wechat\/finish$)/.test(url))return false
 const keys=['nickname','name','note','message','reason','title','artist','version','location','description','range','feePolicy']
 const walk=(value:unknown):boolean=>{
  if(Array.isArray(value))return value.some(walk)
  if(!value||typeof value!=='object')return false
  return Object.keys(value).some(key=>keys.includes(key)&&typeof (value as Record<string,unknown>)[key]==='string'&&!!String((value as Record<string,unknown>)[key]).trim()||walk((value as Record<string,unknown>)[key]))
 }
 return walk(data)
}
export async function contentConsent(base:string,scope:string,active:()=>boolean):Promise<string>{
 const key='qgroup:mini:content-consent:'+encodeURIComponent(base)+':'+encodeURIComponent(scope)+':'+WECHAT_CONTENT_PRIVACY_VERSION
 if(wx.getStorageSync(key)===true)return WECHAT_CONTENT_PRIVACY_VERSION
 const accepted=await new Promise<boolean>(resolve=>wx.showModal({title:'文字内容安全检查',content:'发布或修改文字时，服务器会向微信提供相关文字和你的微信 OpenID 进行安全检查。详情见设置中的隐私政策。是否同意继续？',confirmText:'同意继续',cancelText:'取消',success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
 if(!active())throw Error('账号或接口已变更，本次未发送')
 if(!accepted)throw Error('未同意内容安全检查，本次未发送；输入已保留')
 wx.setStorageSync(key,true)
 return WECHAT_CONTENT_PRIVACY_VERSION
}
