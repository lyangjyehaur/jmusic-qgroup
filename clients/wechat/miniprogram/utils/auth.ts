// 登录相关的本地存储键与基础方法
export const STORAGE_TOKEN = 'qgroup_token'
export const STORAGE_ACCOUNT = 'qgroup_account'

/** 调 wx.login 换取临时 code（静默，无弹窗）；code 需由后端 code2session 换 openid */
export function getWechatCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.login({
      success(res) {
        if (res.code) {
          resolve(res.code)
          return
        }
        reject(new Error('wx.login 未返回 code'))
      },
      fail(err) {
        reject(new Error(err.errMsg || 'wx.login 失败'))
      },
    })
  })
}

export function saveSession(token: string, account: IAccountSummary): void {
  wx.setStorageSync(STORAGE_TOKEN, token)
  wx.setStorageSync(STORAGE_ACCOUNT, account)
  const app = getApp<IAppOption>()
  app.globalData.token = token
  app.globalData.account = account
}

export function clearSession(): void {
  wx.removeStorageSync(STORAGE_TOKEN)
  wx.removeStorageSync(STORAGE_ACCOUNT)
  const app = getApp<IAppOption>()
  app.globalData.token = ''
  app.globalData.account = null
}
