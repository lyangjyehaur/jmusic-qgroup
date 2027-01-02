import { API_BASE, WECHAT_TEST_API, DEVELOPMENT_SETTINGS, WEBSITE_BASE } from '../config'
import { Viewer } from './models'
import {contentConsent,hasEditableText} from './content-consent'

const ENV_KEY = 'qgroup:mini:api-base'
let viewer: Viewer | null = null
let accountViewer: Viewer | null = null
let board: {id:string;name:string;scope:string;original:boolean} | null = null
let activity: {groupId:string;id:string} | null = null
let sessionJob: Promise<Viewer> | null = null
let generation = 0
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); this.name = 'ApiError' }
}
export class RequestNotSentError extends Error {
  constructor(message: string) { super(message); this.name = 'RequestNotSentError' }
}
/** A transport timeout or an arbitrary server failure can still mean committed.
 * Text-check failures occur before writes; explicit preflight cancellation never sends. */
export function isDefiniteRejection(error: unknown): boolean {
  return error instanceof RequestNotSentError || error instanceof ApiError &&
    (error.status >= 400 && error.status < 500 && ![408,429].includes(error.status) ||
     error.status === 503 && error.code === 'CONTENT_CHECK_UNAVAILABLE')
}
export function apiBase(): string { return DEVELOPMENT_SETTINGS ? (wx.getStorageSync(ENV_KEY) as string) || API_BASE : API_BASE }
function allowedBase(base: string): boolean { return DEVELOPMENT_SETTINGS ? /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(base) || base === WECHAT_TEST_API : base === WEBSITE_BASE }
function apiOrigin(base: string): string { return base.replace(/^(https?:\/\/[^/]+).*$/, '$1') }
export function setApiBase(value: string): void {
  if (!DEVELOPMENT_SETTINGS) throw new Error('仅开发版本可切换接口')
  const base = value.trim().replace(/\/$/, '')
  if (!allowedBase(base)) throw new Error('接口只能使用本机地址或已指定的 HTTPS 隔离测试入口')
  generation++; viewer = null; accountViewer = null; board = null; activity=null; sessionJob = null
  wx.setStorageSync(ENV_KEY, base)
  getApp<IAppOption>().globalData.viewer = null
}
function cookieKey(base: string): string { return 'qgroup:mini:cookies:' + base }
export interface RequestOptions { url: string; method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; data?: object; query?: Record<string, string | number | undefined>; requestId?: string; auth?: boolean; timeout?: number; groupScope?:string }
export async function request<T>(options: RequestOptions): Promise<T> {
  if (!/^\/api\/v2\//.test(options.url) || options.url.indexOf('..') >= 0) throw new RequestNotSentError('无效的接口路径')
  const base = apiBase(), version = generation, authority = viewer?.scope, accountAuthority = accountViewer?.scope
  const grouped = isBoardPath(options.url)
  if (grouped && !board) throw new RequestNotSentError('请先发起活动或打开活动邀请')
  const mapped = board && !board.original ? options.url.replace(/^\/api\/v2\/activities\/(?:draft-results|registration-results)\//, '/api/v2/activities/operation-results/') : options.url
  const url = grouped && board && !board.original ? mapped.replace('/api/v2/', '/api/v2/groups/' + board.id + '/') : options.url
  if (!allowedBase(base)) throw new RequestNotSentError('接口地址不在允许范围，请重新设置')
  const cookies = (wx.getStorageSync(cookieKey(base)) || {}) as Record<string, string>
  const header: Record<string, string> = { Accept: 'application/json', 'content-type': 'application/json', 'x-qgroup-client': 'wechat' }
  const method = options.method || 'GET'
  if (method !== 'GET') header.Origin = apiOrigin(base)
  if (Object.keys(cookies).length) header.Cookie = Object.keys(cookies).map(k => k + '=' + cookies[k]).join('; ')
  if (options.auth !== false && viewer) { header['x-account-scope'] = accountViewer?.scope || viewer.scope; header['x-csrf-token'] = accountViewer?.csrf || viewer.csrf }
  if (board && !board.original && (grouped || url.startsWith('/api/v2/groups/' + board.id + '/'))) header['x-group-scope'] = board.scope
  if(options.groupScope)header['x-group-scope']=options.groupScope
  if (options.requestId) header['idempotency-key'] = options.requestId
  if (method !== 'GET' && (!viewer || options.auth === false)) throw new RequestNotSentError('请先重新确认账号')
  if(method!=='GET'&&hasEditableText(options.url,options.data)){
    try { header['x-wechat-content-privacy-version']=await contentConsent(base,authority!,()=>generation===version&&apiBase()===base&&viewer?.scope===authority) }
    catch(error) { throw new RequestNotSentError(error instanceof Error ? error.message : '文字内容安全检查尚未同意，本次未发送；输入已保留') }
  }
  if(generation!==version||apiBase()!==base||(options.auth!==false&&(authority!==viewer?.scope||accountAuthority!==accountViewer?.scope)))throw new RequestNotSentError('账号、接口或活动已变更，本次未发送')
  const query = options.query ? Object.keys(options.query).filter(k => options.query![k] !== undefined).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(String(options.query![k]))).join('&') : ''
  return new Promise<T>((resolve, reject) => wx.request({
    url: base + url + (query ? '?' + query : ''), method, data: options.data, header, timeout: options.timeout || 15000,
    success(res) {
      if (generation !== version || apiBase() !== base || (options.auth !== false && (authority !== viewer?.scope || accountAuthority !== accountViewer?.scope))) { reject(new Error('账号或接口已变更，请重新读取')); return }
      const updated = { ...cookies, ...(wx.getStorageSync(cookieKey(base)) || {}) } as Record<string, string>
      ;(res.cookies || []).forEach(cookie => {
        const pair = cookie.split(';')[0], at = pair.indexOf('=')
        if (at < 1) return
        const name = pair.slice(0, at), value = pair.slice(at + 1)
        if (!value || /max-age=0(?:;|$)/i.test(cookie)) delete updated[name]; else updated[name] = value
      })
      if (res.cookies?.length) wx.setStorageSync(cookieKey(base), updated)
      if (res.statusCode >= 200 && res.statusCode < 300) { resolve(res.data as T); return }
      const body = res.data as { code?: string; message?: string; error?: { code?: string; message?: string } }
      const failure = body?.error || body
      reject(new ApiError(res.statusCode, failure?.code || 'HTTP_ERROR', failure?.message || `请求失败（${res.statusCode}）`))
    },
    fail() { reject(new Error(method === 'GET' ? '连接失败，请确认接口已启动，再重试' : '未收到服务器结果，请先核对操作记录，勿重复提交')) },
  }))
}
interface Workspace {id:string;scope:string;nickname?:string}
export function isBoardPath(url:string):boolean {
 return /^\/api\/v2\/(?:activities(?:\/|$)|me\/(?:activity-drafts|profile)(?:\/|$))/.test(url)
}
export function selectedBoardId():string{return board?.id||''}
export function isCurrentViewer(value:Viewer):boolean{return viewer?.scope===value.scope&&accountViewer?.scope===(value.accountScope||value.scope)}
export async function useWorkspace():Promise<Viewer>{
 activity=null;board=null;viewer=null;generation++;sessionJob=null
 let current=await session(true)
 if(!current.authenticated)throw Error('请先微信登录')
 if(!board){await request({url:'/api/v2/reservations/workspace',method:'POST',data:{confirm:true}});current=await session(true)}
 return current
}
export async function selectActivity(groupId:string,id:string):Promise<Viewer>{
 if(!/^g_[a-f0-9]{32}$/.test(groupId)||!id)throw Error('活动邀请格式有误')
 activity={groupId,id};board=null;viewer=null;generation++;sessionJob=null
 try{return await session(true)}catch(error){activity=null;board=null;viewer=null;sessionJob=null;throw error}
}
export function session(refresh=false):Promise<Viewer>{
 if(!refresh&&viewer)return Promise.resolve(viewer)
 if(sessionJob)return sessionJob
 const version=generation,base=apiBase()
 const job=request<Viewer>({url:'/api/v2/session',auth:false}).then(async value=>{
  if(!value||typeof value.authenticated!=='boolean'||typeof value.scope!=='string'||typeof value.csrf!=='string')throw Error('账号接口返回格式有误')
  if(generation!==version)throw Error('接口已变更，请重试')
  if(accountViewer&&accountViewer.scope!==value.scope){activity=null;board=null}
  accountViewer=value;viewer=value
  let context:Workspace|null=null
  if(value.authenticated){
   if(activity){const detail=await request<Workspace>({url:'/api/v2/groups/'+activity.groupId+'/activities/'+encodeURIComponent(activity.id)+'/session'});context={id:activity.groupId,scope:detail.scope}}
   else {const detail=await request<{workspace:Workspace|null}>({url:'/api/v2/reservations/session'});context=detail.workspace}
  }
  board=context?{...context,name:'活动预约',original:false}:null
  if(context){const registry='qgroup:mini:board-scopes:'+encodeURIComponent(base)+':'+encodeURIComponent(value.scope),scopes=(wx.getStorageSync(registry)||[]) as string[];if(!scopes.includes(context.scope))wx.setStorageSync(registry,[...scopes,context.scope])}
  const next={...value,nickname:context?.nickname||value.nickname,accountScope:value.scope,scope:context?.scope||value.scope,boardId:context?.id,boardRequired:false,groupAccess:undefined}
  if(generation!==version||apiBase()!==base)throw Error('账号、接口或活动已变更，请重新读取')
  viewer=next;getApp<IAppOption>().globalData.viewer=next;return next
 }).catch(error=>{if(version===generation){activity=null;board=null;viewer=null}throw error})
 sessionJob=job
 void job.then(()=>{if(sessionJob===job)sessionJob=null},()=>{if(sessionJob===job)sessionJob=null})
 return job
}
export function forgetSession(): void {
  generation++; viewer = null; accountViewer = null; board = null; activity=null; sessionJob = null
  wx.removeStorageSync(cookieKey(apiBase()))
  wx.removeStorageSync('qgroup:mini:wechat:' + encodeURIComponent(apiBase()))
  wx.removeStorageSync('qgroup_token'); wx.removeStorageSync('qgroup_account')
  const app = getApp<IAppOption>(); app.globalData.viewer = null; app.globalData.token = ''; app.globalData.account = null
}
export async function requireMember(_accountOnly=false): Promise<Viewer> {
  const value = await session(true)
  if (!value.authenticated) throw new Error('请先登录')
  if (value.groupAccess && value.groupAccess.mode === 'enforce' && !value.groupAccess.allowed) throw new Error('当前账号没有群访问资格')
  return value
}
