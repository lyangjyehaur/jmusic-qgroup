import {request,session} from '../../utils/request'
import {Activity,ActivityVM} from '../../utils/models'
import {activityVM,errorText} from '../../utils/presentation'
Page({
 data:{tabs:['近期','已报名','我发起','往期'],tab:0,q:'',events:[] as (ActivityVM&{groupId:string})[],page:0,hasMore:false,loading:false,error:'',member:false},version:0,
 onShow(){this.getTabBar()?.setData({selected:0});void this.load()},onUnload(){this.version++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},
 onReachBottom(){if(this.data.hasMore&&!this.data.loading)void this.load(true)},retry(){void this.load()},
 async load(more=false){const version=++this.version;this.setData({loading:true,error:''});try{
  const viewer=await session(true);if(version!==this.version)return;this.setData({member:viewer.authenticated});if(!viewer.authenticated){this.setData({events:[],hasMore:false});return}
  const result=await request<{events:(Activity&{groupId:string})[];page:number;hasMore:boolean}>({url:'/api/v2/reservations/activities',query:{page:more?this.data.page+1:1,q:this.data.q,filter:['upcoming','registered','organizing','past'][this.data.tab]}})
  if(version!==this.version)return;const map=new Map((more?this.data.events:[]).map(e=>[e.groupId+':'+e.id,e]));result.events.forEach(e=>map.set(e.groupId+':'+e.id,{...activityVM(e),groupId:e.groupId}));this.setData({events:Array.from(map.values()),page:result.page,hasMore:result.hasMore})
 }catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}},
 onSearch(e:WechatMiniprogram.Input){this.setData({q:e.detail.value})},search(){void this.load()},selectTab(e:WechatMiniprogram.TouchEvent){this.setData({tab:Number(e.currentTarget.dataset.index)});void this.load()},
 openActivity(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/activity/activity?id='+encodeURIComponent(e.currentTarget.dataset.id)+'&groupId='+encodeURIComponent(e.currentTarget.dataset.group)})},
 create(){wx.navigateTo({url:this.data.member?'/pages/compose/compose':'/pages/login/login'})},drafts(){wx.navigateTo({url:'/pages/drafts/drafts'})},login(){wx.navigateTo({url:'/pages/login/login'})}
})
