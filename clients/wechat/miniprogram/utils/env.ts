import { ENABLE_QQ_PLUGIN } from '../config'

export type RuntimeEnv = 'wechat' | 'qq'

/**
 * 运行时环境判断。
 * 目前只有微信环境；等 qq-wxmini-plugin 审批通过后：
 *   1) mp 后台已添加插件，app.json 增加 plugins 声明；
 *   2) 这里改为 requirePlugin('qq-wxmini-plugin') → initPlugin(wx) → isQQEnv()；
 *      为 true 时在登录流程走 plugin.login() 拿 QQ code。
 * 个人主体能否使用该插件尚未验证，失败时保持降级 wx.login。
 */
export function detectRuntimeEnv(): RuntimeEnv {
  if (!ENABLE_QQ_PLUGIN) return 'wechat'
  return 'wechat'
}
