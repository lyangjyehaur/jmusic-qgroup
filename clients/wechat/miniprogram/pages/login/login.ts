import { apiBase, isDefiniteRejection, request, session } from '../../utils/request'
import { getWechatCode } from '../../utils/auth'
import { errorText, uuid } from '../../utils/presentation'
import { groupAccessMessage } from '../../utils/group-access'

interface LoginStatus { requestId:string;status:string;nickname?:string;bindingUrl?:string;pairingCode?:string }
interface Registration { createAccount:true;nickname:string;acceptPrivacy:true;privacyVersion:string }
interface Pending { requestId:string;scope:string;registration?:Registration;nicknameDraft?:string }
function storageKey():string{return 'qgroup:mini:wechat:'+encodeURIComponent(apiBase())}
Page({
 data:{groupRequired:false,accessMessage:'',member:false,nickname:'',loading:false,error:'',accepted:false,status:'',bindingUrl:'',pairingCode:'',nicknameInput:'',createConfirmed:false,showBinding:false,registrationPending:false},
 scope:'',
 onLoad(){void this.check()},
 onPrivacy(e:WechatMiniprogram.CheckboxGroupChange){this.setData({accepted:e.detail.value.includes('privacy')})},
 onNickname(e:WechatMiniprogram.Input){if(this.data.loading||this.data.registrationPending)return;this.setData({nicknameInput:e.detail.value});const pending=wx.getStorageSync(storageKey()) as Pending|undefined;if(pending?.scope===this.scope)wx.setStorageSync(storageKey(),{...pending,nicknameDraft:e.detail.value})},
 onCreateConfirm(e:WechatMiniprogram.CheckboxGroupChange){if(!this.data.loading&&!this.data.registrationPending)this.setData({createConfirmed:e.detail.value.includes('create')})},
 toggleBinding(){if(!this.data.loading&&!this.data.registrationPending)this.setData({showBinding:!this.data.showBinding,error:''})},
 async check(){
  if(this.data.loading)return
  this.setData({loading:true,error:''})
  try{const viewer=await session(true);this.showViewer(viewer)
   const pending=wx.getStorageSync(storageKey()) as Pending|undefined
   if(viewer.authenticated){wx.removeStorageSync(storageKey());this.setData({status:'',bindingUrl:'',pairingCode:'',registrationPending:false});return}
   if(pending?.scope===viewer.scope){if(typeof pending.nicknameDraft==='string')this.setData({nicknameInput:pending.nicknameDraft});if(pending.registration)this.setData({nicknameInput:pending.registration.nickname,createConfirmed:true,accepted:true,registrationPending:true})
    const value=await request<LoginStatus>({url:'/api/v2/auth/wechat/status',query:{requestId:pending.requestId}});this.showStatus(value)
    if(pending.registration&&['unbound','expired','failed','not_found'].includes(value.status)){wx.setStorageSync(storageKey(),{requestId:pending.requestId,scope:pending.scope,nicknameDraft:pending.registration.nickname} as Pending);this.setData({registrationPending:false})}}
   else if(pending){this.setData({error:'账号已变更，请重新微信登录',status:'',bindingUrl:'',pairingCode:'',registrationPending:false})}
  }catch(e){this.setData({error:errorText(e)})}finally{this.setData({loading:false})}
 },
 showViewer(viewer:Awaited<ReturnType<typeof session>>){if(this.scope&&this.scope!==viewer.scope)this.setData({nicknameInput:'',accepted:false,createConfirmed:false,registrationPending:false});this.scope=viewer.scope;const accessMessage=viewer.boardRequired?'':groupAccessMessage(viewer);this.setData({member:viewer.authenticated,nickname:viewer.nickname||'',groupRequired:!!accessMessage,accessMessage})},
 showStatus(value:LoginStatus){this.setData({status:value.status,nickname:value.nickname||'',bindingUrl:value.bindingUrl||'',pairingCode:value.pairingCode||''})},
 async start(){
  if(this.data.loading)return
  if(this.data.registrationPending){this.setData({error:'请先查询原登录结果，再重新登录'});return}
  if(!this.data.accepted){this.setData({error:'请先阅读并同意隐私政策'});return}
  this.setData({loading:true,error:''})
  const base=apiBase()
  try{const viewer=await session(true);this.showViewer(viewer);if(viewer.authenticated)return
   const code=await getWechatCode();if(apiBase()!==base)throw Error('接口已变更，请重新登录')
   const requestId=uuid();wx.setStorageSync(storageKey(),{requestId,scope:viewer.scope} as Pending)
   this.setData({status:'exchanging',nickname:'',bindingUrl:'',pairingCode:'',showBinding:false,registrationPending:false})
   const value=await request<LoginStatus>({url:'/api/v2/auth/wechat/start',method:'POST',data:{requestId,code,confirm:true,acceptPrivacy:true,privacyVersion:viewer.privacyVersion}});this.showStatus(value)
  }catch(e){this.setData({error:errorText(e)})}finally{this.setData({loading:false})}
 },
 async create(){
  if(this.data.loading||this.data.registrationPending)return
  const nickname=this.data.nicknameInput.trim()
  if(Array.from(nickname).length<1||Array.from(nickname).length>24||/[\x00-\x1f\x7f]/.test(nickname)){this.setData({error:'称呼须为 1–24 字'});return}
  if(!this.data.accepted||!this.data.createConfirmed){this.setData({error:'请同意隐私政策，并确认建立独立账号'});return}
  this.setData({loading:true,error:''})
  const key=storageKey();let issued:Pending|undefined
  try{const viewer=await session(true);this.scope=viewer.scope;const pending=wx.getStorageSync(storageKey()) as Pending|undefined
   if(viewer.authenticated){this.showViewer(viewer);return}
   if(!pending||pending.scope!==viewer.scope)throw Error('账号已变更，请重新微信登录')
   const registration:Registration={createAccount:true,nickname,acceptPrivacy:true,privacyVersion:viewer.privacyVersion}
   issued={...pending,registration};wx.setStorageSync(key,issued);this.setData({registrationPending:true})
   await request({url:'/api/v2/auth/wechat/finish',method:'POST',data:{requestId:pending.requestId,confirm:true,...registration}})
   const current=await session(true);if(!current.authenticated)throw Error('尚未确认登入结果，请查询原结果')
   wx.removeStorageSync(storageKey());this.showViewer(current);this.setData({member:true,nickname:current.nickname||'',status:'',bindingUrl:'',pairingCode:'',registrationPending:false})
  }catch(e){
   if(issued&&isDefiniteRejection(e)){const saved=wx.getStorageSync(key) as Pending|undefined;if(saved?.requestId===issued.requestId&&saved.scope===issued.scope){wx.setStorageSync(key,{requestId:saved.requestId,scope:saved.scope,nicknameDraft:issued.registration?.nickname});this.setData({registrationPending:false})}}
   this.setData({error:errorText(e)+(this.data.registrationPending?'；请查询原结果，不要重复建立账号':'')})
  }finally{this.setData({loading:false})}
 },
 async finish(){
  if(this.data.loading)return
  this.setData({loading:true,error:''})
  try{const viewer=await session(true);this.scope=viewer.scope;const pending=wx.getStorageSync(storageKey()) as Pending|undefined
   if(viewer.authenticated){this.showViewer(viewer);return}
   if(!pending||pending.scope!==viewer.scope)throw Error('账号已变更，请重新微信登录')
   await request({url:'/api/v2/auth/wechat/finish',method:'POST',data:{requestId:pending.requestId,confirm:true}})
   const current=await session(true);if(!current.authenticated)throw Error('尚未确认登入结果，请刷新核对')
   wx.removeStorageSync(storageKey());this.showViewer(current);this.setData({member:true,nickname:current.nickname||'',status:'',bindingUrl:'',pairingCode:'',registrationPending:false})
  }catch(e){this.setData({error:errorText(e)})}finally{this.setData({loading:false})}
 },
 copyBinding(){if(this.data.bindingUrl)wx.setClipboardData({data:this.data.bindingUrl})},
 copyLogin(){wx.setClipboardData({data:apiBase()+'/beta/login'})},
 copyPrivacy(){wx.navigateTo({url:'/pages/privacy/privacy'})},
 settings(){wx.navigateTo({url:'/pages/settings/settings'})},
 boards(){wx.navigateTo({url:'/pages/boards/boards'})},
 goMine(){wx.switchTab({url:'/pages/mine/mine'})},
})
