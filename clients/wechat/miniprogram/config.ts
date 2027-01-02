import { SERVICE_BUILD } from './config-build'
// 运行配置
// 正式环境 API 域名需在 mp 后台「开发管理 → 开发设置 → 服务器域名」加入 request 合法域名
export const WEBSITE_BASE = 'https://kanban.danndann.cn'
// 隔离副本经本机服务和 SSH 隧道提供；本机与隧道停止后入口不可用。
export const WECHAT_TEST_API = WEBSITE_BASE + '/mini-preview'
const environment = wx.getAccountInfoSync().miniProgram.envVersion
if (['develop', 'trial', 'release'].indexOf(environment) < 0) throw new Error('无法确认小程序运行环境')
export const DEVELOPMENT_SETTINGS = !SERVICE_BUILD && environment === 'develop'
// Trial/release and submitted service packages use the persistent website API.
export const API_BASE = DEVELOPMENT_SETTINGS ? WECHAT_TEST_API : WEBSITE_BASE

// qq-wxmini-plugin 审批通过、并在 mp 后台添加插件后再开启
export const ENABLE_QQ_PLUGIN = false

export const APP_NAME = '群聚看板'
export const APP_VERSION = '1.0.5'
