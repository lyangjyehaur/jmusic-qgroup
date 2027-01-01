import { apiBase, setApiBase, request, requireMember } from '../../utils/request'
import { errorText } from '../../utils/presentation'
import { APP_VERSION, WEBSITE_BASE, DEVELOPMENT_SETTINGS } from '../../config'
Page({
 data:{api:apiBase(),development:DEVELOPMENT_SETTINGS,nickname:'',revision:0,busy:false,error:'',member:false,version:APP_VERSION},
 async onLoad(){try{await requireMember();const profile=await request<{nickname:string;revision:number}>({url:'/api/v2/me/profile'});this.setData({...profile,member:true})}catch(e){this.setData({error:errorText(e)})}},
 onApi(e:WechatMiniprogram.Input){this.setData({api:e.detail.value})},onNickname(e:WechatMiniprogram.Input){this.setData({nickname:e.detail.value})},
 saveApi(){try{setApiBase(this.data.api);wx.reLaunch({url:'/pages/index/index'})}catch(e){this.setData({error:errorText(e)})}},
 async saveNickname(){if(this.data.busy)return;this.setData({busy:true,error:''});try{await requireMember();await request({url:'/api/v2/me/profile',method:'PUT',data:{nickname:this.data.nickname,revision:this.data.revision}});const profile=await request<{nickname:string;revision:number}>({url:'/api/v2/me/profile'});this.setData(profile);wx.showToast({title:'称呼已保存',icon:'success'})}catch(e){this.setData({error:errorText(e)})}finally{this.setData({busy:false})}},
 copyGuide(){wx.setClipboardData({data:WEBSITE_BASE+'/guide.html'})},copyPrivacy(){wx.setClipboardData({data:WEBSITE_BASE+'/privacy'})},
})
