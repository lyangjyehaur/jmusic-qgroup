// app.ts
import { STORAGE_ACCOUNT, STORAGE_TOKEN } from './utils/auth'

App<IAppOption>({
  globalData: {
    token: '',
    account: null,
    viewer: null,
  },
  onLaunch() {
    this.globalData.token = (wx.getStorageSync(STORAGE_TOKEN) as string) || ''
    this.globalData.account = (wx.getStorageSync(STORAGE_ACCOUNT) as IAccountSummary) || null
    // 微信环境下的静默登录：只在需要拿身份时调用 wx.login（见 utils/auth.ts），这里不自动换 token
  },
})
