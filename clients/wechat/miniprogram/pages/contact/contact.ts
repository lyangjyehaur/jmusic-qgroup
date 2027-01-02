const CONTACT_EMAIL = '203008876@qq.com'
Page({
 data:{email:CONTACT_EMAIL},
 copyEmail(){wx.setClipboardData({data:CONTACT_EMAIL})},
 privacy(){wx.navigateTo({url:'/pages/privacy/privacy'})},
 erase(){wx.navigateTo({url:'/pages/account-erasure/account-erasure'})},
})
