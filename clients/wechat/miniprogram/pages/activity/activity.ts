import { request, session, requireMember, apiBase, ApiError, selectBoard, selectedBoardId } from '../../utils/request'
import { Activity, ActivityVM, Roster, Rooms, Playlist, Finance, Bill, RegistrationContext } from '../../utils/models'
import { activityVM, errorText, activityDateText, initial, money, statusLabels, uuid } from '../../utils/presentation'
import {PendingOperation,performOperation} from '../../utils/operation'
import {singingLevels,singingLabels} from '../../utils/song-library'
interface Pending { key:string; scope:string; url:string; body:object }
Page({
 data:{incomingBoard:'',myStatus:'',descriptionOpen:false,id:'',event:null as ActivityVM|null,tabs:['详情','名册','分房','歌单','费用','结算'],tab:0,loading:false,error:'',panelLoading:false,panelError:'',participants:[] as (Roster['participants'][number]&{label:string;accessLabel:string;initial:string})[],rooms:[] as Rooms['rooms'],unassigned:[] as Rooms['unassigned'],songs:[] as Playlist['songs'],playlistEnabled:false,playlistLocked:false,playlistBusy:false,playlistPending:false,playlistError:'',playlistMessage:'',replyPeople:[] as Playlist['people'],replyNames:[] as string[],replyPersonIndex:0,replyAttendeeId:'',singingLabels,playlistBlocker:'',finance:null as Finance|null,balances:[] as {id:string;name:string;amount:string}[],cost:'',held:'',outstanding:'',bill:null as Bill|null,billPeople:[] as {id:string;name:string;amount:string}[],deadline:'',withdrawalDeadline:'',member:false,busy:false,registration:null as RegistrationContext|null,pending:false},
 version:0,panelVersion:0,registrationKey:'',playlistData:null as Playlist|null,playlistScope:'',playlistBase:'',playlistKey:'',
 onLoad(options:Record<string,string>){this.setData({id:options.id||'',incomingBoard:options.boardId||''});void this.load()},
 onUnload(){this.version++;this.panelVersion++},
 onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},
 retry(){void this.load()},
 async load(){
  if(this.data.playlistBusy)return
  const version=++this.version;this.setData({loading:true,error:''})
  try{
   if(!this.data.id)throw new Error('活动链接缺少编号')
   let viewer=await session(true)
   if(this.data.incomingBoard&&viewer.boardId!==this.data.incomingBoard){await selectBoard(this.data.incomingBoard);viewer=await session()}
   if(version!==this.version)return
   if(this.data.id.startsWith('plan-')&&viewer.authenticated){const plans=await request<{plans:{id:string;published:boolean}[]}>({url:'/api/v2/activity-plans',query:{id:this.data.id,page:1,filter:'active',q:''}});if(version!==this.version)return;if(plans.plans[0]&&!plans.plans[0].published){wx.redirectTo({url:'/pages/plan/plan?id='+encodeURIComponent(this.data.id)});return}}
   const event=await request<Activity>({url:'/api/v2/activities/'+encodeURIComponent(this.data.id)})
   if(!event||typeof event.title!=='string')throw new Error('活动详情返回格式有误')
   if(version!==this.version)return
   this.registrationKey='qgroup:mini:registration:'+apiBase()+':'+(viewer.boardId&&!viewer.originalBoard?viewer.scope+':':'')+this.data.id
   const pending=wx.getStorageSync(this.pendingKey()) as Pending|undefined
   this.setData({event:activityVM(event),myStatus:'',registration:null,participants:[],member:viewer.authenticated,deadline:activityDateText(event.deadline,event.timezone),withdrawalDeadline:activityDateText(event.withdrawalDeadline||'',event.timezone),pending:!!pending})
   if(viewer.authenticated){
    try{const registration=await request<RegistrationContext>({url:this.path('/registration')});if(version===this.version)this.setData({registration,myStatus:statusLabels[registration.people.find(p=>p.isMe)?.status||'']||'已报名'})}
    catch{if(version===this.version)this.setData({registration:null})}
   }
   if(version===this.version)void this.loadPanel()
  }catch(e){if(version===this.version)this.setData({error:errorText(e),event:null,registration:null})}
  finally{if(version===this.version)this.setData({loading:false})}
 },
 path(suffix:string){return'/api/v2/activities/'+encodeURIComponent(this.data.id)+suffix},
 pendingKey(){return this.registrationKey||'qgroup:mini:registration:'+apiBase()+':'+this.data.id},
 selectTab(e:WechatMiniprogram.TouchEvent){this.setData({tab:Number(e.currentTarget.dataset.index)});void this.loadPanel()},
 retryPanel(){void this.loadPanel()},
 toggleDescription(){this.setData({descriptionOpen:!this.data.descriptionOpen})},
 more(){wx.showActionSheet({itemList:['活动详情','报名名册','分房安排','活动歌单','费用记录','活动结算','复制网页链接','举报与反馈'],success:r=>{if(r.tapIndex===7)wx.navigateTo({url:'/pages/contact/contact'});else if(r.tapIndex===6)this.copyWebsite();else{this.setData({tab:r.tapIndex});void this.loadPanel()}}})},
 async loadPanel(){
  const version=++this.panelVersion,tab=this.data.tab
  if((tab===0||tab===1)&&!this.data.member){this.setData({participants:[],panelLoading:false,panelError:''});return}
  this.setData({panelLoading:true,panelError:''})
  try{
   const base=apiBase(),viewer=await requireMember();if(version!==this.panelVersion)return;if(apiBase()!==base)throw Error('接口已变更，请重新读取')
   if(tab===0||tab===1){const data=await request<Roster>({url:this.path('/roster'),query:{includeAccess:'1'}});if(version===this.panelVersion)this.setData({participants:data.participants.map(p=>({...p,initial:initial(p.name),label:statusLabels[p.status]||p.status,accessLabel:p.accessState?statusLabels[p.accessState]||p.accessState:''}))})}
   if(tab===2){const data=await request<Rooms>({url:this.path('/rooms/overview')});if(version===this.panelVersion)this.setData({rooms:data.rooms,unassigned:data.unassigned})}
   if(tab===3){if(this.playlistScope!==viewer.scope||this.playlistBase!==base){this.playlistData=null;this.setData({songs:[],replyPeople:[],replyNames:[],replyAttendeeId:'',playlistMessage:'',playlistError:'',playlistEnabled:false,playlistLocked:false,playlistBlocker:''})}this.playlistScope=viewer.scope;this.playlistBase=base;this.playlistKey='qgroup:mini:playlist-reply:'+encodeURIComponent(base)+':'+encodeURIComponent(viewer.scope)+':'+encodeURIComponent(this.data.id);this.setData({playlistPending:!!wx.getStorageSync(this.playlistKey)});const data=await request<Playlist>({url:this.path('/playlist')});if(version===this.panelVersion){this.playlistData=data;const people=(data.people||[]).filter(p=>p.canReply),previous=people.findIndex(p=>p.id===this.data.replyAttendeeId),index=Math.max(0,previous);this.setData({playlistEnabled:data.enabled,playlistLocked:data.locked,playlistBlocker:data.blocker,replyPeople:people,replyNames:people.map(p=>p.name+' · '+(statusLabels[p.status]||p.status)),replyPersonIndex:index,replyAttendeeId:people[index]?.id||'',playlistPending:!!wx.getStorageSync(this.playlistKey),playlistError:''});this.renderReplies()}}
   if(tab===4){const data=await request<Finance>({url:this.path('/finance')});if(version===this.panelVersion)this.setData({finance:data,cost:money(data.summary.cost_cents),held:money(data.summary.held_cents),outstanding:money(data.summary.outstanding_cents),balances:data.summary.balances.map(p=>({id:p.id,name:p.name,amount:money(p.balance_cents)}))})}
   if(tab===5){const data=await request<{bill:Bill|null}>({url:this.path('/settlement')});if(version===this.panelVersion)this.setData({bill:data.bill,billPeople:(data.bill?.detail?.people||[]).map(p=>({id:p.id,name:p.name,amount:money(p.due_cents)}))})}
  }catch(e){if(version===this.panelVersion)this.setData({panelError:errorText(e)})}
  finally{if(version===this.panelVersion)this.setData({panelLoading:false})}
 },
 renderReplies(){const list:Playlist|null=this.playlistData;if(!list)return;this.setData({songs:list.songs.map(s=>{const reply=s.replies?.find(r=>r.attendeeId===this.data.replyAttendeeId);return{...s,replyLevelIndex:Math.max(0,singingLevels.indexOf(reply?.level||'unknown')),replyWants:reply?.wants||false}})})},
 replyPerson(e:WechatMiniprogram.PickerChange){if(this.data.playlistBusy||this.data.playlistPending||this.data.panelLoading)return;const index=Number(e.detail.value),person=this.data.replyPeople[index];if(!person)return;this.setData({replyPersonIndex:index,replyAttendeeId:person.id});this.renderReplies()},
 replyLevel(e:WechatMiniprogram.PickerChange){const level=singingLevels[Number(e.detail.value)];if(level)void this.reply(e.currentTarget.dataset.id,{level})},
 replyWants(e:WechatMiniprogram.SwitchChange){void this.reply(e.currentTarget.dataset.id,{wants:e.detail.value})},
 async reply(songId:string,patch:{level?:string;wants?:boolean}){
  if(this.data.playlistBusy||this.data.playlistPending||this.data.panelLoading)return
  const list:Playlist|null=this.playlistData,person=list?.people.find(p=>p.id===this.data.replyAttendeeId&&p.canReply),song=list?.songs.find(s=>s.id===songId)
  if(!list||!person||!song){this.setData({playlistError:'只能填写本人或未认领同行的回复，请重新读取歌单'});return}
  if(!list.enabled||list.locked||list.blocker){this.setData({playlistError:list.blocker||'歌单尚未开启或已锁定，请联系发起者'});return}
  const old=song.replies.find(r=>r.attendeeId===person.id),body={command:'reply',songId,attendeeId:person.id,revision:old?.revision||0,level:patch.level??old?.level??'unknown',wants:patch.wants??old?.wants??false}
  if(body.level===(old?.level||'unknown')&&body.wants===(old?.wants||false))return
  await this.sendReply(body)
 },
 async sendReply(body:object,existing?:PendingOperation){if(this.data.playlistBusy)return;const version=this.version,key=this.playlistKey;this.setData({playlistBusy:true,playlistError:'',playlistMessage:''});try{await performOperation(key,this.playlistScope,this.playlistBase,this.path('/playlist'),body,existing,()=>version===this.version);if(version!==this.version)return;this.setData({playlistBusy:false,playlistPending:false,playlistMessage:'歌单回复已保存'});if(this.data.tab===3)await this.loadPanel()}catch(e){if(version===this.version){this.setData({playlistError:errorText(e),playlistPending:!!wx.getStorageSync(key)});this.renderReplies()}}finally{if(version===this.version)this.setData({playlistBusy:false})}},
 retryReply(){const pending=wx.getStorageSync(this.playlistKey) as PendingOperation|undefined;if(pending&&!this.data.playlistBusy)void this.sendReply(pending.body,pending)},
 login(){wx.navigateTo({url:'/pages/login/login'})},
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
   const body={...values,revision:preview.revision,previewToken:preview.token,conditionsVersion:preview.conditionsVersion,acceptConditions:true,acceptPartial:false,confirm:true}
   const pending:Pending={key:uuid(),scope:viewer.scope,url:this.path('/registration'),body}
   wx.setStorageSync(this.pendingKey(),pending);this.setData({pending:true});submitted=true
   await request({url:pending.url,method:'POST',data:pending.body,requestId:pending.key})
   wx.removeStorageSync(this.pendingKey());this.setData({pending:false});wx.showToast({title:'报名已保存',icon:'success'});await this.load()
  }catch(e){
   if(submitted&&e instanceof ApiError&&e.status>=400&&e.status<500&&e.status!==429){wx.removeStorageSync(this.pendingKey());this.setData({pending:false})}
   this.setData({error:errorText(e)})
  }finally{this.setData({busy:false})}
 },
 async checkPending(){
  if(this.data.busy)return
  this.setData({busy:true})
  try{
   const viewer=await requireMember()
   this.registrationKey='qgroup:mini:registration:'+apiBase()+':'+(viewer.boardId&&!viewer.originalBoard?viewer.scope+':':'')+this.data.id
   const pending=wx.getStorageSync(this.pendingKey()) as Pending|undefined;if(!pending)return
   if(viewer.scope!==pending.scope)throw new Error('此操作属于原账号，请切回原账号核对')
   const result=await request<{state:string}>({url:'/api/v2/activities/registration-results/'+encodeURIComponent(pending.key)})
   if(result.state==='completed'){wx.removeStorageSync(this.pendingKey());this.setData({pending:false});await this.load();wx.showToast({title:'已确认操作完成',icon:'success'})}
   else throw new Error('尚未查到完成记录，请保留此操作并稍后再核对')
  }catch(e){this.setData({error:errorText(e)})}finally{this.setData({busy:false})}
 },
 copyWebsite(){const board=selectedBoardId();wx.setClipboardData({data:'https://kanban.danndann.cn'+(board?'/g/'+board+'/activities/':'/beta/activities/')+encodeURIComponent(this.data.id)})},
 boards(){wx.navigateTo({url:'/pages/boards/boards?code='+encodeURIComponent(this.data.incomingBoard)})},
 onShareAppMessage(){return{title:this.data.event?.title||'群聚活动',path:'/pages/activity/activity?id='+encodeURIComponent(this.data.id)+(selectedBoardId()?'&boardId='+encodeURIComponent(selectedBoardId()):'')}},
})
