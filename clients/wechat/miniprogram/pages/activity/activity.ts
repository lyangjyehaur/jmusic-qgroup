import {request,session,requireMember,apiBase,isDefiniteRejection,isCurrentViewer,selectActivity} from '../../utils/request'
import {Activity,ActivityVM,Roster,RegistrationContext} from '../../utils/models'
import {activityVM,errorText,activityDateText,initial,statusLabels,uuid} from '../../utils/presentation'
interface Pending {key:string;scope:string;url:string;body:object}
interface AccessPending extends Pending {groupScope:string}
interface AccessPreview {title:string;revision:number;scope:string|null}
Page({
 data:{id:'',groupId:'',token:'',event:null as ActivityVM|null,access:null as AccessPreview|null,accessPending:false,descriptionOpen:false,tabs:['详情','名册'],tab:0,loading:false,error:'',panelLoading:false,panelError:'',participants:[] as (Roster['participants'][number]&{label:string;accessLabel:string;initial:string})[],deadline:'',withdrawalDeadline:'',member:false,busy:false,registration:null as RegistrationContext|null,myStatus:'',pending:false,sharePath:'',cancelReason:''},version:0,panelVersion:0,registrationKey:'',accessAccountScope:'',
 onLoad(options:Record<string,string>){this.setData({id:options.id||'',groupId:options.groupId||'',token:options.token||''})},onShow(){void this.load()},onUnload(){this.version++;this.panelVersion++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 path(suffix:string){return '/api/v2/activities/'+encodeURIComponent(this.data.id)+suffix},
 direct(suffix:string){return '/api/v2/groups/'+this.data.groupId+'/activities/'+encodeURIComponent(this.data.id)+suffix},
 accessKey(){return 'qgroup:mini:activity-access:'+apiBase()+':'+this.accessAccountScope+':'+this.data.groupId+':'+this.data.id},
 pendingKey(){return this.registrationKey},
 async load(){const version=++this.version;this.registrationKey='';this.setData({loading:true,error:'',event:null,access:null,registration:null,participants:[],sharePath:'',pending:false,member:false});try{
  if(!/^g_[a-f0-9]{32}$/.test(this.data.groupId)||!this.data.id)throw Error('活动链接不完整，请重新获取活动邀请')
  let viewer=await session(true);if(version!==this.version)return;this.accessAccountScope=viewer.accountScope||viewer.scope;this.setData({member:viewer.authenticated,accessPending:!!wx.getStorageSync(this.accessKey())})
  let authorized=false
  if(viewer.authenticated){try{viewer=await selectActivity(this.data.groupId,this.data.id);authorized=true}catch(error){if(!this.data.token)throw error;viewer=await session(true);this.setData({event:null})}}
  if(!authorized){
   if(!this.data.token)throw Error('请登录后打开活动，或重新获取活动邀请')
   const access=await request<AccessPreview>({url:this.direct('/access/'+encodeURIComponent(this.data.token)),auth:viewer.authenticated});if(version===this.version)this.setData({access,event:null});return
  }
  const event=await request<Activity>({url:this.path('')});if(version!==this.version)return
  this.registrationKey='qgroup:mini:registration:'+apiBase()+':'+(viewer.accountScope||viewer.scope)+':'+this.data.groupId+':'+this.data.id
  this.setData({event:activityVM(event),access:null,registration:null,participants:[],pending:!!wx.getStorageSync(this.pendingKey()),deadline:activityDateText(event.deadline,event.timezone),withdrawalDeadline:activityDateText(event.withdrawalDeadline||'',event.timezone),sharePath:''})
  const registration=await request<RegistrationContext>({url:this.path('/registration')});if(version!==this.version)return;this.setData({registration,myStatus:statusLabels[registration.people.find(p=>p.isMe)?.status||'']||'已报名'})
  if(event.capabilities?.isOwner){const shared=await request<{path:string}>({url:this.path('/share')});const token=shared.path.match(/\/access\/([A-Za-z0-9_-]{32})$/)?.[1];if(version===this.version&&token)this.setData({sharePath:'/pages/activity/activity?groupId='+this.data.groupId+'&id='+encodeURIComponent(this.data.id)+'&token='+token})}
  await this.loadPanel()
 }catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}},
 async acceptAccess(){if(this.data.busy)return;this.setData({busy:true,error:''});let sent=false,replay=false,key='';try{
  const viewer=await session(true);if(!viewer.authenticated)throw Error('请先微信登录')
  this.accessAccountScope=viewer.accountScope||viewer.scope;key=this.accessKey();const saved=wx.getStorageSync(key) as AccessPending|undefined;replay=!!saved
  if(saved&&saved.scope!==(viewer.accountScope||viewer.scope))throw Error('原邀请操作属于另一账号，请切回原账号')
  let pending=saved
  if(!pending){const preview=await request<AccessPreview>({url:this.direct('/access/'+encodeURIComponent(this.data.token))});if(!preview.scope)throw Error('请重新登录');const confirmed=await new Promise<boolean>(resolve=>wx.showModal({title:'接受活动邀请',content:preview.title+'。确认后可查看这场活动并报名。',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(!confirmed)return;if(!isCurrentViewer(viewer))throw Error('账号或活动已变更，本次未发送');pending={key:uuid(),scope:viewer.accountScope||viewer.scope,groupScope:preview.scope,url:this.direct('/access/'+encodeURIComponent(this.data.token)+'/accept'),body:{revision:preview.revision,confirm:true}};wx.setStorageSync(key,pending);this.setData({accessPending:true})}
  sent=true;const result=await request<{id:string;granted:boolean}>({url:pending.url,method:'POST',data:pending.body,requestId:pending.key,groupScope:pending.groupScope});if(result.id!==this.data.id||!result.granted)throw Error('邀请结果不一致，请保留原操作');wx.removeStorageSync(key);this.setData({accessPending:false});await selectActivity(this.data.groupId,this.data.id);await this.load()
 }catch(e){if(sent&&!replay&&isDefiniteRejection(e)){wx.removeStorageSync(key);this.setData({accessPending:false})}this.setData({error:errorText(e)})}finally{this.setData({busy:false})}},
 async loadPanel(){const version=++this.panelVersion;this.setData({panelLoading:true,panelError:''});try{const data=await request<Roster>({url:this.path('/roster'),query:{includeAccess:'1'}});if(version===this.panelVersion)this.setData({participants:data.participants.map(p=>({...p,initial:initial(p.name),label:statusLabels[p.status]||p.status,accessLabel:p.accessState?statusLabels[p.accessState]||p.accessState:''}))})}catch(e){if(version===this.panelVersion)this.setData({panelError:errorText(e)})}finally{if(version===this.panelVersion)this.setData({panelLoading:false})}},
 selectTab(e:WechatMiniprogram.TouchEvent){this.setData({tab:Number(e.currentTarget.dataset.index)});void this.loadPanel()},retryPanel(){void this.loadPanel()},toggleDescription(){this.setData({descriptionOpen:!this.data.descriptionOpen})},login(){wx.navigateTo({url:'/pages/login/login'})},contact(){wx.navigateTo({url:'/pages/contact/contact'})},
 async signup(){
  if(this.data.busy)return
  if(this.data.pending){await this.checkPending();return}
  this.setData({busy:true})
  let submitted=false
  try{
   const viewer=await requireMember()
   const context=await request<RegistrationContext>({url:this.path('/registration')})
   if(context.signupBlocker)throw new Error(context.signupBlocker)
   if(context.selfRegistered)throw new Error('你已报名，请重新读取活动')
   const values={revision:context.revision,people:[{isSelf:true,name:'',note:'',payerKind:'self'}],queueMode:'individual',intent:'registered'}
   const preview=await request<{token:string;revision:number;conditionsVersion:number;allocation:{name:string;status:string}[]}>({url:this.path('/registration/preview'),method:'POST',data:values})
   const confirm=await new Promise<boolean>(resolve=>wx.showModal({title:'确认报名',content:(preview.allocation.map(p=>p.name+'：'+(statusLabels[p.status]||p.status)).join('；'))+'。报名表示接受活动安排、费用规则与退出期限。',success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
   if(!confirm)return
   if(!isCurrentViewer(viewer))throw Error('账号或活动已变更，本次未发送')
   const body={...values,revision:preview.revision,previewToken:preview.token,conditionsVersion:preview.conditionsVersion,acceptConditions:true,acceptPartial:false,confirm:true}
   const pending:Pending={key:uuid(),scope:viewer.accountScope||viewer.scope,url:this.path('/registration'),body}
   wx.setStorageSync(this.pendingKey(),pending);this.setData({pending:true});submitted=true
   await request({url:pending.url,method:'POST',data:pending.body,requestId:pending.key})
   wx.removeStorageSync(this.pendingKey());this.setData({pending:false});wx.showToast({title:'报名已保存',icon:'success'});await this.load()
  }catch(e){
   if(submitted&&isDefiniteRejection(e)){wx.removeStorageSync(this.pendingKey());this.setData({pending:false})}
   this.setData({error:errorText(e)})
  }finally{this.setData({busy:false})}
 },
 async checkPending(){
  if(this.data.busy)return
  this.setData({busy:true})
  try{
   const viewer=await requireMember()
   this.registrationKey='qgroup:mini:registration:'+apiBase()+':'+(viewer.accountScope||viewer.scope)+':'+this.data.groupId+':'+this.data.id
   const pending=wx.getStorageSync(this.pendingKey()) as Pending|undefined;if(!pending)return
   if((viewer.accountScope||viewer.scope)!==pending.scope)throw new Error('此操作属于原账号，请切回原账号核对')
   const result=await request<{state:string}>({url:'/api/v2/activities/registration-results/'+encodeURIComponent(pending.key)})
   if(result.state==='completed'){wx.removeStorageSync(this.pendingKey());this.setData({pending:false});await this.load();wx.showToast({title:'已确认操作完成',icon:'success'})}
   else throw new Error('尚未查到完成记录，请保留此操作并稍后再核对')
  }catch(e){this.setData({error:errorText(e)})}finally{this.setData({busy:false})}
 },

 async withdraw(){if(this.data.busy||this.data.pending)return;const person=this.data.registration?.people.find(p=>p.isMe);if(!person?.canWithdraw){this.setData({error:'当前不能直接退出，请联系活动发起者'});return}this.setData({busy:true,error:''});let submitted=false;try{const viewer=await requireMember();const confirmed=await new Promise<boolean>(resolve=>wx.showModal({title:'退出报名',content:'请确认退出本次活动，名额将按活动规则重新分配。',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(!confirmed)return;if(!isCurrentViewer(viewer))throw Error('账号或活动已变更，本次未发送');const pending:Pending={key:uuid(),scope:viewer.accountScope||viewer.scope,url:this.path('/attendees/'+encodeURIComponent(person.id)+'/registration'),body:{revision:this.data.registration!.revision,action:'withdraw',payerKind:'self',confirm:true}};wx.setStorageSync(this.pendingKey(),pending);this.setData({pending:true});submitted=true;await request({url:pending.url,method:'POST',data:pending.body,requestId:pending.key});wx.removeStorageSync(this.pendingKey());this.setData({pending:false});await this.load()}catch(e){if(submitted&&isDefiniteRejection(e)){wx.removeStorageSync(this.pendingKey());this.setData({pending:false})}this.setData({error:errorText(e)})}finally{this.setData({busy:false})}},
 onCancelReason(e:WechatMiniprogram.Input){if(!this.data.busy&&!this.data.pending)this.setData({cancelReason:e.detail.value})},
 async cancelActivity(){if(this.data.busy||this.data.pending)return;this.setData({busy:true,error:''});let submitted=false;try{const viewer=await requireMember();const lifecycle=await request<{revision:number;actions:{action:string;blockedReason:string}[]}>({url:this.path('/lifecycle')});const action=lifecycle.actions.find(a=>a.action==='cancel');if(!action||action.blockedReason)throw Error(action?.blockedReason||'当前不能取消此活动');if(!this.data.cancelReason.trim())throw Error('请填写取消原因');const confirmed=await new Promise<boolean>(resolve=>wx.showModal({title:'取消活动',content:this.data.event?.title||'',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(!confirmed)return;if(!isCurrentViewer(viewer))throw Error('账号或活动已变更，本次未发送');const pending:Pending={key:uuid(),scope:viewer.accountScope||viewer.scope,url:this.path('/lifecycle'),body:{revision:lifecycle.revision,action:'cancel',reason:this.data.cancelReason,confirm:true}};wx.setStorageSync(this.pendingKey(),pending);this.setData({pending:true});submitted=true;await request({url:pending.url,method:'POST',data:pending.body,requestId:pending.key});wx.removeStorageSync(this.pendingKey());this.setData({pending:false});await this.load()}catch(e){if(submitted&&isDefiniteRejection(e)){wx.removeStorageSync(this.pendingKey());this.setData({pending:false})}this.setData({error:errorText(e)})}finally{this.setData({busy:false})}},
 onShareAppMessage(){return {title:this.data.event?.title||'活动邀请',path:this.data.sharePath||'/pages/index/index'}}
})
