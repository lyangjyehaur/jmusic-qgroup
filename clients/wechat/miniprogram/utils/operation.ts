import {apiBase,ApiError,request,requireMember} from './request'
import {uuid} from './presentation'
export interface PendingOperation {key:string;scope:string;base:string;url:string;body:object}
export async function performOperation<T>(storageKey:string,scope:string,base:string,url:string,body:object,existing?:PendingOperation,active:()=>boolean=()=>true):Promise<T>{
 const viewer=await requireMember(url==='/api/v2/me/songs')
 if(!active())throw Error('页面已离开，本次没有提交')
 if(viewer.scope!==scope||apiBase()!==base)throw Error('账号或接口已变更，请重新读取')
 const saved=wx.getStorageSync(storageKey) as PendingOperation|undefined
 if(saved&&!existing)throw Error('原操作尚未确认，请先核对原操作')
 if(existing&&(existing.scope!==scope||existing.base!==base||existing.url!==url||!saved||saved.key!==existing.key||JSON.stringify(saved.body)!==JSON.stringify(existing.body)))throw Error('原操作与当前账号、接口或记录不一致，请切回原页面核对')
 const pending=existing||{key:uuid(),scope,base,url,body}
 wx.setStorageSync(storageKey,pending)
 try{
  const result=await request<T>({url,method:'POST',data:pending.body,requestId:pending.key})
  wx.removeStorageSync(storageKey)
  return result
 }catch(e){
  if(e instanceof ApiError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429)wx.removeStorageSync(storageKey)
  throw e
 }
}
