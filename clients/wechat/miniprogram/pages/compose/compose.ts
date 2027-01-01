import {apiBase,request,requireMember,ApiError} from '../../utils/request'
import {Arrangement} from '../../utils/models'
import {categoryLabels,categoryValues,errorText,uuid} from '../../utils/presentation'
import {Plan,PlanningPage,wall,instant} from '../../utils/planning'
const empty=():Arrangement=>({title:'',category:'约K',location:'',startsAt:'',deadline:'',capacity:0,description:'',durationHours:3,minimumParticipants:0,withdrawalDeadline:null,visibility:'public',timezone:'Asia/Shanghai',feePolicy:'',botEnabled:false,joinOwner:true})
interface Draft {id:string;revision:number;ownerName:string;isOwner:boolean;canEdit:boolean;canRemove:boolean;removalBlocker:string;values:Arrangement}
interface Pending {key:string;scope:string;body:object;url:string;method:'POST'|'PUT'|'DELETE';kind:'create'|'save'|'publish'|'remove'|'plan';published:boolean}
interface Result {id:string;revision?:number;removed?:boolean}
Page({
 data:{id:'',planId:'',plan:null as Plan|null,saved:null as Draft|null,revision:0,dirty:false,reason:'',message:'',values:empty(),categories:categoryLabels,categoryIndex:0,date:'',time:'',deadlineDate:'',deadlineTime:'',withdrawalDate:'',withdrawalTime:'',hasWithdrawal:false,capacityText:'0',minimumText:'0',durationText:'3',invitation:false,busy:false,error:'',draftSaved:false,pending:false,member:false,canEdit:true},
 storageKey:'',scope:'',version:0,
 async onLoad(options:Record<string,string|undefined>={}){
  this.setData({id:options.id||'',planId:options.planId||''});await this.initialize()
 },
 onUnload(){this.version++},
 async initialize(){
  const version=++this.version;this.setData({busy:true,error:''})
  try{
   const viewer=await requireMember();if(version!==this.version)return;this.scope=viewer.scope
   this.storageKey='qgroup:mini:compose:'+apiBase()+':'+viewer.scope+(this.data.id?':'+this.data.id:this.data.planId?':plan:'+this.data.planId:'')
   const pending=wx.getStorageSync(this.storageKey+':pending') as Pending|undefined
   this.setData({member:true,pending:!!pending})
   if(this.data.id){const saved=await request<Draft>({url:this.path('/draft')});if(version!==this.version)return;this.applySaved(saved)}
   if(this.data.planId){const result=await request<PlanningPage>({url:'/api/v2/activity-plans',query:{id:this.data.planId,page:1,filter:'active',q:''}});const plan=result.plans[0];if(version!==this.version)return;if(!plan?.organizer||plan.published)throw new Error('此调查当前不能由你转为正式活动');this.setData({plan,'values.title':plan.round.title,'values.category':plan.round.category,'values.location':plan.round.location,'values.description':plan.round.description,'values.joinOwner':false,categoryIndex:Math.max(0,categoryValues.indexOf(plan.round.category))})}
   const local=wx.getStorageSync(this.storageKey)
   if(local){const {values,categoryIndex,date,time,deadlineDate,deadlineTime,withdrawalDate,withdrawalTime,hasWithdrawal,capacityText,minimumText,durationText,invitation,reason,revision}=local;this.setData({values:values||this.data.values,categoryIndex:categoryIndex??this.data.categoryIndex,date:date||'',time:time||'',deadlineDate:deadlineDate||'',deadlineTime:deadlineTime||'',withdrawalDate:withdrawalDate||'',withdrawalTime:withdrawalTime||'',hasWithdrawal:!!hasWithdrawal,capacityText:capacityText??'0',minimumText:minimumText??'0',durationText:durationText??'3',invitation:!!invitation,reason:reason||'',dirty:true,draftSaved:true});if(this.data.saved&&revision!==this.data.saved.revision)this.setData({revision:revision??0,error:'服务端草稿已变更；本机输入保留，请核对当前版本后再保存'})}
  }catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({busy:false})}
 },
 path(suffix:string){return '/api/v2/activities/'+encodeURIComponent(this.data.id)+suffix},
 applySaved(saved:Draft){const v=saved.values,start=wall(v.startsAt),deadline=wall(v.deadline),withdraw=wall(v.withdrawalDeadline||'');this.setData({saved,revision:saved.revision,canEdit:saved.canEdit,values:{...v,botEnabled:false},categoryIndex:Math.max(0,categoryValues.indexOf(v.category)),date:start.slice(0,10),time:start.slice(11,16),deadlineDate:deadline.slice(0,10),deadlineTime:deadline.slice(11,16),withdrawalDate:withdraw.slice(0,10),withdrawalTime:withdraw.slice(11,16),hasWithdrawal:!!v.withdrawalDeadline,capacityText:String(v.capacity),minimumText:String(v.minimumParticipants),durationText:String(v.durationHours),invitation:v.visibility==='invitation',dirty:false,draftSaved:false,reason:''})},
 editable(){return !this.data.pending&&!this.data.busy&&this.data.canEdit},
 onField(e:WechatMiniprogram.Input){if(!this.editable())return;this.setData({['values.'+e.currentTarget.dataset.field]:e.detail.value,draftSaved:false,dirty:true})},
 onNumber(e:WechatMiniprogram.Input){if(this.editable())this.setData({[e.currentTarget.dataset.field as string]:e.detail.value,draftSaved:false,dirty:true})},
 onDate(e:WechatMiniprogram.PickerChange){if(this.editable())this.setData({[e.currentTarget.dataset.field as string]:e.detail.value,draftSaved:false,dirty:true})},
 onCategory(e:WechatMiniprogram.PickerChange){if(!this.editable())return;const index=Number(e.detail.value);this.setData({categoryIndex:index,'values.category':categoryValues[index],draftSaved:false,dirty:true})},
 onSwitch(e:WechatMiniprogram.SwitchChange){if(!this.editable())return;const field=e.currentTarget.dataset.field as string;this.setData({[field==='invitation'||field==='hasWithdrawal'?field:'values.'+field]:e.detail.value,draftSaved:false,dirty:true})},
 saveDraft(){if(!this.storageKey||!this.editable())return;try{this.persistDraft();this.setData({draftSaved:true,message:'草稿已保存在本机'})}catch{this.setData({error:'草稿保存失败，请保留当前页面'})}},
 persistDraft(){const {values,date,time,deadlineDate,deadlineTime,withdrawalDate,withdrawalTime,hasWithdrawal,capacityText,minimumText,durationText,categoryIndex,invitation,reason,revision}=this.data;wx.setStorageSync(this.storageKey,{values,date,time,deadlineDate,deadlineTime,withdrawalDate,withdrawalTime,hasWithdrawal,capacityText,minimumText,durationText,categoryIndex,invitation,reason,revision})},
 values(){const d=this.data,v={...d.values,botEnabled:false},capacity=Number(d.capacityText),minimum=Number(d.minimumText),duration=Number(d.durationText)
  if(!v.title.trim()||!v.location.trim())throw new Error('请填写活动名称和地点')
  if(!d.date||!d.time||!d.deadlineDate||!d.deadlineTime)throw new Error('请选择活动时间及报名截止时间')
  if(!d.capacityText.trim()||!d.minimumText.trim()||!d.durationText.trim()||!Number.isInteger(capacity)||capacity<0||capacity>500||!Number.isInteger(minimum)||minimum<0||minimum>500||!Number.isInteger(duration)||duration<1||duration>24||capacity>0&&minimum>capacity)throw new Error('人数须为 0–500 的整数，最低人数不得超过上限；时长须为 1–24 小时')
  if(d.hasWithdrawal&&(!d.withdrawalDate||!d.withdrawalTime))throw new Error('请选择完整的退出期限')
  v.startsAt=instant(d.date,d.time);v.deadline=instant(d.deadlineDate,d.deadlineTime);v.capacity=capacity;v.minimumParticipants=minimum;v.durationHours=duration;v.withdrawalDeadline=d.hasWithdrawal?instant(d.withdrawalDate,d.withdrawalTime):null;v.visibility=d.invitation?'invitation':'public'
  if(v.deadline>v.startsAt)throw new Error('报名截止时间不能晚于活动开始时间')
  if(v.withdrawalDeadline&&v.withdrawalDeadline>v.startsAt)throw new Error('退出期限不能晚于活动开始时间')
  return v
 },
 confirm(title:string,content:string){return new Promise<boolean>(resolve=>wx.showModal({title,content,success:r=>resolve(r.confirm),fail:()=>resolve(false)}))},
 async submit(){await this.send(this.data.id?'save':'publish')},async saveServer(){await this.send(this.data.id?'save':'create')},async publishSaved(){await this.send('publish')},async remove(){await this.send('remove')},
 async send(kind:'create'|'save'|'publish'|'remove'){
  if(!this.editable()||!this.storageKey)return
  this.setData({busy:true,error:'',message:''});let submitted=false,accepted=false;const version=this.version
  try{
   const viewer=await requireMember();if(viewer.scope!==this.scope)throw new Error('账号已变更，请重新打开表单')
   let body:object,url='/api/v2/activities/drafts',method:Pending['method']='POST',operation:Pending['kind']=kind,published=kind==='publish'
   if(this.data.id){
    if(kind==='publish'){if(this.data.dirty)throw new Error('请先保存修改，再发布服务端草稿');if(!this.data.saved?.isOwner)throw new Error('只有发起人可以发布');body={revision:this.data.revision,confirm:true,acceptConditions:true};url=this.path('/draft/publish')}
    else if(kind==='remove'){if(!this.data.saved?.canRemove)throw new Error(this.data.saved?.removalBlocker||'当前不能删除此草稿');body={revision:this.data.revision,confirm:true};url=this.path('/draft/remove')}
    else {body={revision:this.data.revision,values:this.values(),reason:this.data.reason};url=this.path('/draft');method='PUT'}
   }else if(this.data.planId){if(kind!=='publish')throw new Error('调查转正式活动请直接发布；未完成输入可保存到本机');const plan=this.data.plan;if(!plan)throw new Error('请重新读取原调查');body={action:'publish',id:plan.id,revision:plan.revision,notify:false,values:this.values()};url='/api/v2/activity-plans';operation='plan'}
   else {body={values:this.values(),clientIntent:uuid(),...published?{publish:true,confirm:true,acceptConditions:true}:{}};operation='create'}
   const title=kind==='remove'?'删除活动草稿':published?'发布活动':'保存服务端草稿'
   if(!await this.confirm(title,kind==='remove'?'删除后无法继续编辑此草稿。':this.data.values.title+'。请核对人数、费用规则与时间（北京时间）。')||version!==this.version)return
   this.persistDraft();const pending:Pending={key:uuid(),scope:viewer.scope,body,url,method,kind:operation,published};wx.setStorageSync(this.storageKey+':pending',pending);this.setData({pending:true});submitted=true
   const result=await request<Result>({url,method,data:body,requestId:pending.key});accepted=true;if(version===this.version)await this.complete(pending,result)
  }catch(e){if(version===this.version){if(submitted&&!accepted&&e instanceof ApiError&&e.status>=400&&e.status<500&&e.status!==429){wx.removeStorageSync(this.storageKey+':pending');this.setData({pending:false})}this.setData({error:errorText(e)})}}finally{if(version===this.version)this.setData({busy:false})}
 },
 async complete(pending:Pending,result:Result){
  if(!result||typeof result.id!=='string'||this.data.id&&result.id!==this.data.id||this.data.planId&&result.id!==this.data.planId)throw new Error('返回结果与原操作不符，请保留原操作')
  if(pending.kind==='save'){
   const saved=await request<Draft>({url:this.path('/draft')})
   if(saved.revision!==result.revision)throw new Error('操作已完成，但草稿又有变更；本机输入保留，请核对最新版本')
   wx.removeStorageSync(this.storageKey);wx.removeStorageSync(this.storageKey+':pending');this.applySaved(saved);this.setData({pending:false,message:'服务端草稿已保存'});return
  }
  wx.removeStorageSync(this.storageKey);wx.removeStorageSync(this.storageKey+':pending');this.setData({pending:false})
  wx.redirectTo({url:pending.kind==='remove'?'/pages/drafts/drafts':pending.published?'/pages/activity/activity?id='+encodeURIComponent(result.id):'/pages/compose/compose?id='+encodeURIComponent(result.id)})
 },
 async checkPending(){
  if(this.data.busy||!this.storageKey)return
  this.setData({busy:true,error:''});const version=this.version
  try{
   const viewer=await requireMember(),raw=wx.getStorageSync(this.storageKey+':pending') as Pending|undefined;if(!raw)return;if(viewer.scope!==raw.scope)throw new Error('请切回原账号核对')
   // The first migration stored only a create-and-publish command.
   const pending:Pending={...raw,url:raw.url||'/api/v2/activities/drafts',method:raw.method||'POST',kind:raw.kind||'create',published:raw.published??true}
   if(pending.kind==='plan'){
    if(!await this.confirm('重试原发布','沿用原请求编号和内容。')||version!==this.version)return
    const result=await request<Result>({url:pending.url,method:pending.method,data:pending.body,requestId:pending.key});if(version===this.version)await this.complete(pending,result)
   }else{const result=await request<{state:string;result?:Result}>({url:'/api/v2/activities/draft-results/'+encodeURIComponent(pending.key)});if(version!==this.version)return;if(result.state==='completed'&&result.result)await this.complete(pending,result.result);else throw new Error('尚未查到完成记录，请保留表单，稍后核对')}
  }catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({busy:false})}
 },
 async rebase(){if(this.data.busy||this.data.pending||!this.data.id)return;this.setData({busy:true});try{const viewer=await requireMember();if(viewer.scope!==this.scope)throw new Error('账号已变更');const saved=await request<Draft>({url:this.path('/draft')});if(!await this.confirm('核对当前草稿','当前服务端：'+saved.values.title+' · '+wall(saved.values.startsAt)+'。本机输入仍保留，保存后将使用这些输入。'))return;this.setData({saved,revision:saved.revision,canEdit:saved.canEdit,message:'已核对当前版本；请检查本机输入后保存',error:''});this.persistDraft()}catch(e){this.setData({error:errorText(e)})}finally{this.setData({busy:false})}},
})
