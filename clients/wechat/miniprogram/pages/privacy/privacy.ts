import { WEBSITE_BASE } from '../../config'
Page({
 contact(){wx.navigateTo({url:'/pages/contact/contact'})},
 erase(){wx.navigateTo({url:'/pages/account-erasure/account-erasure'})},
 copyWebsite(){wx.setClipboardData({data:WEBSITE_BASE+'/privacy'})},
})
