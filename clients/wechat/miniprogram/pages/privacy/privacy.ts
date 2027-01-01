import {session} from '../../utils/request'
import { WEBSITE_BASE } from '../../config'
Page({
 contact(){wx.navigateTo({url:'/pages/contact/contact'})},
 async erase(){const viewer=await session();wx.navigateTo({url:viewer.navigationMode==='group_isolated'||viewer.boardId&&!viewer.originalBoard?'/pages/account-erasure/account-erasure':'/pages/erasure/erasure'})},
 copyWebsite(){wx.setClipboardData({data:WEBSITE_BASE+'/privacy'})},
})
