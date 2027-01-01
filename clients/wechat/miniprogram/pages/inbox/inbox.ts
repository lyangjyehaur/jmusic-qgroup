import { request, requireMember } from '../../utils/request'
import { Notifications, Notification, Todo } from '../../utils/models'
import { dateText, errorText } from '../../utils/presentation'
import { todoLabel } from '../../utils/todos'
Page({
 data:{eventId:'',tabs:['全部','未读','待办'],tab:0,loading:false,error:'',notices:[] as (Notification&{time:string})[],todos:[] as (Todo&{label:string})[],unread:0,nextBefore:null as string|null,busy:false},version:0,
 onLoad(options:Record<string,string>){this.setData({tab:options.tab==='2'?2:0,eventId:options.eventId||''});void this.load()},onUnload(){this.version++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 async load(more=false){const version=++this.version;this.setData({loading:true,error:''});try{await requireMember();const data=await request<Notifications>({url:'/api/v2/me/notifications',query:{before:more?this.data.nextBefore||undefined:undefined}});const todos=more?null:await request<{todos:Todo[]}>({url:'/api/v2/me/todos'});if(version!==this.version)return;this.setData({notices:[...more?this.data.notices:[],...data.notifications.filter(n=>this.data.tab!==1||!n.readAt).map(n=>({...n,time:dateText(n.createdAt)}))],unread:data.unreadCount,nextBefore:data.nextBefore,...todos?{todos:todos.todos.filter(t=>!this.data.eventId||t.eventId===this.data.eventId).map(t=>({...t,label:todoLabel(t)}))}:{}})}catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}},
 selectTab(e:WechatMiniprogram.TouchEvent){this.setData({tab:Number(e.currentTarget.dataset.index),notices:[],todos:[],eventId:''});void this.load()},
 more(){if(!this.data.loading&&this.data.nextBefore)void this.load(true)},
 open(e:WechatMiniprogram.TouchEvent){const id=e.currentTarget.dataset.id as string;wx.navigateTo({url:(id.startsWith('plan-')?'/pages/plan/plan':'/pages/activity/activity')+'?id='+encodeURIComponent(id)})},
 async markRead(){if(this.data.busy)return;this.setData({busy:true,error:''});try{await requireMember();const ids=this.data.notices.filter(n=>!n.readAt).map(n=>n.id).slice(0,100);if(ids.length)await request({url:'/api/v2/me/notifications/read',method:'POST',data:{ids}});await this.load()}catch(e){this.setData({error:errorText(e)})}finally{this.setData({busy:false})}},
})
