import { API_BASE, WECHAT_TEST_API, DEVELOPMENT_SETTINGS, WEBSITE_BASE } from '../config'
import { Viewer } from './models'
import {contentConsent,hasEditableText} from './content-consent'

const ENV_KEY = 'qgroup:mini:api-base'
let viewer: Viewer | null = null
let sessionJob: Promise<Viewer> | null = null
let generation = 0
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); this.name = 'ApiError' }
}
export function apiBase(): string { return DEVELOPMENT_SETTINGS ? (wx.getStorageSync(ENV_KEY) as string) || API_BASE : API_BASE }
function allowedBase(base: string): boolean { return DEVELOPMENT_SETTINGS ? /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(base) || base === WECHAT_TEST_API : base === WEBSITE_BASE }
function apiOrigin(base: string): string { return base.replace(/^(https?:\/\/[^/]+).*$/, '$1') }
export function setApiBase(value: string): void {
  if (!DEVELOPMENT_SETTINGS) throw new Error('仅开发版本可切换接口')
  const base = value.trim().replace(/\/$/, '')
  if (!allowedBase(base)) throw new Error('接口只能使用本机地址或已指定的 HTTPS 隔离测试入口')
  generation++; viewer = null; sessionJob = null
  wx.setStorageSync(ENV_KEY, base)
  getApp<IAppOption>().globalData.viewer = null
}
function cookieKey(base: string): string { return 'qgroup:mini:cookies:' + base }
export interface RequestOptions { url: string; method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; data?: object; query?: Record<string, string | number | undefined>; requestId?: string; auth?: boolean; timeout?: number }
export async function request<T>(options: RequestOptions): Promise<T> {
  if (!/^\/api\/v2\//.test(options.url) || options.url.indexOf('..') >= 0) return Promise.reject(new Error('无效的接口路径'))
  const base = apiBase(), version = generation, authority = viewer?.scope
  if (!allowedBase(base)) return Promise.reject(new Error('接口地址不在允许范围，请重新设置'))
  const cookies = (wx.getStorageSync(cookieKey(base)) || {}) as Record<string, string>
  const header: Record<string, string> = { Accept: 'application/json', 'content-type': 'application/json', 'x-qgroup-client': 'wechat' }
  const method = options.method || 'GET'
  if (method !== 'GET') header.Origin = apiOrigin(base)
  if (Object.keys(cookies).length) header.Cookie = Object.keys(cookies).map(k => k + '=' + cookies[k]).join('; ')
  if (options.auth !== false && viewer) { header['x-account-scope'] = viewer.scope; header['x-csrf-token'] = viewer.csrf }
  if (options.requestId) header['idempotency-key'] = options.requestId
  if (method !== 'GET' && (!viewer || options.auth === false)) return Promise.reject(new Error('请先重新确认账号'))
  if(method!=='GET'&&hasEditableText(options.url,options.data))header['x-wechat-content-privacy-version']=await contentConsent(base,authority!,()=>generation===version&&apiBase()===base&&viewer?.scope===authority)
  const query = options.query ? Object.keys(options.query).filter(k => options.query![k] !== undefined).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(String(options.query![k]))).join('&') : ''
  return new Promise<T>((resolve, reject) => wx.request({
    url: base + options.url + (query ? '?' + query : ''), method, data: options.data, header, timeout: options.timeout || 15000,
    success(res) {
      if (generation !== version || apiBase() !== base || (options.auth !== false && authority !== viewer?.scope)) { reject(new Error('账号或接口已变更，请重新读取')); return }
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
export function session(refresh = false): Promise<Viewer> {
  if (!refresh && viewer) return Promise.resolve(viewer)
  if (sessionJob) return sessionJob
  const version = generation
  const job = request<Viewer>({ url: '/api/v2/session', auth: false }).then(value => {
    if (!value || typeof value.authenticated !== 'boolean' || typeof value.scope !== 'string' || typeof value.csrf !== 'string') throw new Error('账号接口返回格式有误')
    if (generation !== version) throw new Error('接口已变更，请重试')
    viewer = value
    getApp<IAppOption>().globalData.viewer = value
    return value
  })
  sessionJob = job
  void job.then(() => { if (sessionJob === job) sessionJob = null }, () => { if (sessionJob === job) sessionJob = null })
  return job
}
export function forgetSession(): void {
  generation++; viewer = null; sessionJob = null
  wx.removeStorageSync(cookieKey(apiBase()))
  wx.removeStorageSync('qgroup:mini:wechat:' + encodeURIComponent(apiBase()))
  wx.removeStorageSync('qgroup_token'); wx.removeStorageSync('qgroup_account')
  const app = getApp<IAppOption>(); app.globalData.viewer = null; app.globalData.token = ''; app.globalData.account = null
}
export async function requireMember(): Promise<Viewer> {
  const value = await session(true)
  if (!value.authenticated) throw new Error('请先登录')
  if (value.groupAccess && !value.groupAccess.allowed) throw new Error('当前账号没有群访问资格')
  return value
}
