import {apiBase,request,requireMember} from '../../utils/request'
import {errorText} from '../../utils/presentation'
interface Draft {id:string;title:string;startsAt:string;ownerName:string;isOwner:boolean;canEdit:boolean;revision:number}
Page({
 data:{drafts:[] as Draft[],localTitle:'',localPending:false,hasMore:false,page:0,loading:false,error:''},version:0,
 onShow(){void this.load()},onUnload(){this.version++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},onReachBottom(){if(this.data.hasMore&&!this.data.loading)void this.load(true)},retry(){void this.load()},
 async load(more=false){const version=++this.version;this.setData({loading:true,error:''});try{const viewer=await requireMember(),key='qgroup:mini:compose:'+apiBase()+':'+viewer.scope;const local=wx.getStorageSync(key) as {values?:{title?:string}}|undefined;const pending=!!wx.getStorageSync(key+':pending');const result=await request<{drafts:Draft[];page:number;hasMore:boolean}>({url:'/api/v2/me/activity-drafts',query:{page:more?this.data.page+1:1}});if(version!==this.version)return;const map=new Map((more?this.data.drafts:[]).map(d=>[d.id,d]));result.drafts.forEach(d=>map.set(d.id,d));this.setData({drafts:Array.from(map.values()),page:result.page,hasMore:result.hasMore,localTitle:local?.values?.title|| (local||pending?'未命名活动':''),localPending:pending})}catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}},
 open(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/compose/compose?id='+encodeURIComponent(e.currentTarget.dataset.id)})},create(){wx.navigateTo({url:'/pages/compose/compose'})},
})
