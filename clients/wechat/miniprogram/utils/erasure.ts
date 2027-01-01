import {apiBase,forgetSession} from './request'
export function erasureKey(base=apiBase()):string { return 'qgroup:mini:erasure:'+encodeURIComponent(base) }
export function erasureSecret():Promise<string> {
 return new Promise((resolve,reject)=>wx.getRandomValues({length:32,success:r=>resolve(Array.from(new Uint8Array(r.randomValues),value=>value.toString(16).padStart(2,'0')).join('')),fail:()=>reject(Error('无法生成安全的申请凭证，请更新微信后重试'))}))
}
/** Delete only data owned by this server/account after a confirmed erasure. */
export function clearErasedData(base:string,scope:string,account:boolean,clearSession=true):void {
 const registry='qgroup:mini:board-scopes:'+encodeURIComponent(base)+':'+encodeURIComponent(scope)
 const scopes=account?[scope,...((wx.getStorageSync(registry)||[]) as string[])]:[scope]
 for(const key of wx.getStorageInfoSync().keys){
  if(key===erasureKey(base)||!key.startsWith('qgroup:mini:'))continue
  const own=scopes.some(scope=>key.includes(base+':'+scope+':')||key.endsWith(base+':'+scope)||key.includes(encodeURIComponent(base)+':'+encodeURIComponent(scope)+':')||key.endsWith(encodeURIComponent(base)+':'+encodeURIComponent(scope)))
  const record=wx.getStorageSync(key) as {scope?:string}|undefined
  const registration=key.startsWith('qgroup:mini:registration:'+base+':')&&scopes.includes(record?.scope||'')
  if(account&&(own||registration)||!account&&own&&key.startsWith('qgroup:mini:personal:')&&key.includes(':music'))wx.removeStorageSync(key)
 }
 if(account&&clearSession&&apiBase()===base)forgetSession()
}
