/// <reference path="./types/index.d.ts" />

/** 站内账号摘要（与后端登录接口返回对齐后再扩展） */
interface IAccountSummary {
  id: string
  nickname: string
}

interface IAppOption {
  globalData: {
    token: string
    account: IAccountSummary | null
    viewer: import('../miniprogram/utils/models').Viewer | null
  }
}
