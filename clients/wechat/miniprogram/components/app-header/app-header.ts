Component({
 properties:{action:{type:String,value:''}},
 data:{top:24,height:48,right:104},
 lifetimes:{attached(){
  const windowAPI=wx as WechatMiniprogram.Wx & {getWindowInfo?:()=>{statusBarHeight:number;windowWidth:number}}
  const info=windowAPI.getWindowInfo?windowAPI.getWindowInfo():wx.getSystemInfoSync(),capsule=wx.getMenuButtonBoundingClientRect()
  const top=info.statusBarHeight||24,height=capsule.height?Math.max(44,(capsule.top-top)*2+capsule.height):48
  this.setData({top,height,right:capsule.left?info.windowWidth-capsule.left+12:104})
 }},
 methods:{activate(){this.triggerEvent('action')},mine(){wx.switchTab({url:'/pages/mine/mine'})}},
})
