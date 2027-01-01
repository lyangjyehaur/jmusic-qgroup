import { request, session } from '../../utils/request'
import { ActivityPage, ActivityVM } from '../../utils/models'
import { activityVM, errorText } from '../../utils/presentation'
import { groupAccessMessage } from '../../utils/group-access'
import {PlanningPage,planVM} from '../../utils/planning'
const tabs = ['近期','已报名','我发起的','往期']
const statuses = ['all','open','full','paused','ongoing','ended','unformed','cancelled','archived']
Page({
 data:{ tabs,tab:0,q:'',showSearch:false,showFilter:false,statusIndex:0,statusNames:['全部状态','报名中','已满额','未开放报名','进行中','已结束','未成团','已取消','已归档'],events:[] as ActivityVM[],plans:[] as ReturnType<typeof planVM>[],planPage:0,planMore:false,planLoading:false,planError:'',loading:false,error:'',hasMore:false,page:0,member:false,accessMessage:'',boardName:'',boardRequired:false },
 version:0,
 onShow(){const tab=wx.getStorageSync('qgroup:mini:activity-tab');if(typeof tab==='number'&&tab>=0&&tab<tabs.length){this.setData({tab,q:'',statusIndex:0});wx.removeStorageSync('qgroup:mini:activity-tab')}if(typeof this.getTabBar==='function')this.getTabBar()?.setData({selected:0});void this.load()},
 onUnload(){this.version++},
 onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},
 onReachBottom(){if(this.data.hasMore&&!this.data.loading)void this.load(true)},
 async load(more=false){
  if(more&&this.data.loading)return
  const version=++this.version,tab=this.data.tab,q=this.data.q.trim(),page=more?this.data.page+1:1
  this.setData({loading:true,error:''})
  try{
   const viewer=await session(true)
   if(version!==this.version)return
   const accessMessage=groupAccessMessage(viewer)
   this.setData({member:viewer.authenticated,accessMessage,boardName:viewer.boardName||'',boardRequired:!!viewer.boardRequired})
   if(accessMessage){this.setData({events:[],plans:[],hasMore:false,planMore:false,planLoading:false,planError:''});return}
   if(!more)void this.loadPlans(version,viewer.authenticated)
   if(tab===1||tab===2){if(!viewer.authenticated)throw new Error('请先登录后查看个人活动')}
   const data=await request<ActivityPage>({url:tab===1||tab===2?'/api/v2/me/activities':'/api/v2/activities',query:{page,q,cards:'1',status:statuses[this.data.statusIndex],period:tab===1||tab===2?undefined:tab===3?'history':'upcoming'}})
   if(!Array.isArray(data.events))throw new Error('活动列表返回格式有误')
   if(version!==this.version)return
   const raw=tab===2?data.events.filter(e=>e.isOrganizer&&e.phase!=='draft'):tab===1?data.events.filter(e=>!!e.myRegistration&&!e.archived&&!e.estimatedOver&&e.phase!=='draft'&&e.phase!=='ended'&&e.phase!=='cancelled'):data.events
   const map=new Map((more?this.data.events:[]).map(e=>[e.id,e]));raw.forEach(e=>map.set(e.id,activityVM(e)))
   this.setData({events:Array.from(map.values()),page:data.page,hasMore:data.hasMore,member:viewer.authenticated})
  }catch(e){if(version===this.version)this.setData({error:errorText(e),...more?{}:{events:[]}})}
  finally{if(version===this.version)this.setData({loading:false})}
 },
 async loadPlans(version?:number,member?:boolean,more=false){
  version=version??this.version;member=member??this.data.member
  const tab=this.data.tab
  if(!member||tab===1||this.data.statusIndex!==0){this.setData({plans:[],planMore:false,planError:'',planLoading:false});return}
  this.setData({planLoading:true,planError:''})
  try{const result=await request<PlanningPage>({url:'/api/v2/activity-plans',query:{page:more?this.data.planPage+1:1,filter:tab===2?'hosted':tab===3?'past':'active',q:this.data.q.trim()}});if(version!==this.version)return;const map=new Map((more?this.data.plans:[]).map(p=>[p.id,p]));result.plans.forEach(p=>map.set(p.id,planVM(p)));this.setData({plans:result.enabled?Array.from(map.values()):[],planMore:result.enabled&&result.hasMore,planPage:result.page})}catch(e){if(version===this.version)this.setData({planError:errorText(e),...more?{}:{plans:[]}})}finally{if(version===this.version)this.setData({planLoading:false})}
 },
 morePlans(){if(this.data.planMore&&!this.data.planLoading)void this.loadPlans(this.version,this.data.member,true)},
 retryPlans(){void this.loadPlans()},
 openPlan(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/plan/plan?id='+encodeURIComponent(e.currentTarget.dataset.id)})},
 survey(){wx.navigateTo({url:'/pages/plan/plan'})},
 drafts(){wx.navigateTo({url:'/pages/drafts/drafts'})},
 selectTab(e:WechatMiniprogram.TouchEvent){this.setData({tab:Number(e.currentTarget.dataset.index)});void this.load()},
 onSearch(e:WechatMiniprogram.Input){this.setData({q:e.detail.value})},
 search(){void this.load()},
 retry(){void this.load()},
 toggleSearch(){this.setData({showSearch:!this.data.showSearch})},
 toggleFilter(){this.setData({showFilter:!this.data.showFilter})},
 tools(){wx.showActionSheet({itemList:['发起活动','发起调查','活动草稿'],success:r=>{if(r.tapIndex===0)this.create();if(r.tapIndex===1)this.survey();if(r.tapIndex===2)this.drafts()}})},
 selectStatus(e:WechatMiniprogram.PickerChange){this.setData({statusIndex:Number(e.detail.value)});void this.load()},
 openActivity(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/activity/activity?id='+encodeURIComponent(e.currentTarget.dataset.id)})},
 create(){wx.navigateTo({url:'/pages/compose/compose'})},
 login(){wx.navigateTo({url:this.data.boardRequired?'/pages/boards/boards':'/pages/login/login'})},
 boards(){wx.navigateTo({url:'/pages/boards/boards'})},
 onShareAppMessage(){return{title:'群聚 · 活动',path:'/pages/index/index'}},
})
