import {apiBase,request,requireMember,ApiError,selectBoard,selectedBoardId,session} from '../../utils/request'
import {categoryLabels,categoryValues,errorText,uuid} from '../../utils/presentation'
import {PlanningPage,Choice,Editor,editor,planVM,slotLabel,addSlot,command} from '../../utils/planning'
interface Pending {scope:string;key:string;body:object}
Page({
 data:{incomingBoard:'',id:'',plan:null as ReturnType<typeof planVM>|null,form:editor(),categories:categoryLabels,categoryIndex:0,editing:false,loading:false,busy:false,error:'',message:'',pending:false,choices:null as Choice,options:[] as {label:string;count:number;selected:boolean;isNew:boolean}[],slots:[] as {label:string}[],history:[] as {title:string;summary:string;countText:string}[],member:false},
 version:0,scope:'',storageKey:'',
 onLoad(options:Record<string,string>){this.setData({id:options.id||'',editing:!options.id,incomingBoard:options.boardId||''});return this.load()},
 onUnload(){this.version++},
 onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 async load(){
  const version=++this.version;this.setData({loading:true,error:''})
  try{
   if(this.data.incomingBoard&&(await session()).boardId!==this.data.incomingBoard)await selectBoard(this.data.incomingBoard)
   const viewer=await requireMember();if(version!==this.version)return
   if(this.scope&&this.scope!==viewer.scope){this.setData({plan:null,choices:null,editing:!this.data.id,form:editor(),slots:[],pending:false})}
   this.scope=viewer.scope;this.storageKey='qgroup:mini:plan:'+apiBase()+':'+viewer.scope+':'+(this.data.id||'new')
   const data=await request<PlanningPage>({url:'/api/v2/activity-plans',query:{id:this.data.id||undefined,page:1,filter:'active',q:''}})
   if(version!==this.version)return
   if(!data.enabled)throw new Error('当前尚未开放意向调查')
   const plan=this.data.id?data.plans.find(p=>p.id===this.data.id):undefined
   if(this.data.id&&!plan)throw new Error('找不到此调查，或当前账号无法查看')
   if(plan?.published){wx.redirectTo({url:'/pages/activity/activity?id='+encodeURIComponent(plan.id)});return}
   const saved=wx.getStorageSync(this.storageKey) as Editor|undefined
   this.setData({member:true,plan:plan?planVM(plan):null,choices:plan?.mine??null,pending:!!wx.getStorageSync(this.storageKey+':pending'),history:(plan?.history||[]).map(h=>({title:h.round.title,summary:h.round.mode==='interest'?h.round.range:h.round.slots.map(slotLabel).join('；'),countText:h.count+' 人回复'}))})
   if(saved){this.setData({form:saved,editing:true,categoryIndex:Math.max(0,categoryValues.indexOf(saved.category))})}
   else if(!this.data.editing){this.setData({form:editor(plan)})}
   this.refreshOptions();this.refreshSlots()
  }catch(e){if(version===this.version)this.setData({error:errorText(e)})}
  finally{if(version===this.version)this.setData({loading:false})}
 },
 refreshOptions(){const p=this.data.plan,choice=this.data.choices;this.setData({options:p?.round.mode==='poll'?p.round.slots.map((s,i)=>({label:slotLabel(s),count:p.totals[i]||0,selected:Array.isArray(choice)&&choice.indexOf(i)>=0,isNew:p.newFrom!==undefined&&i>=p.newFrom})):[]})},
 refreshSlots(){this.setData({slots:this.data.form.slots.map(s=>({label:slotLabel(s)}))})},
 editable(){return !this.data.pending&&!this.data.busy},
 field(e:WechatMiniprogram.Input){if(this.editable())this.setData({['form.'+e.currentTarget.dataset.field]:e.detail.value})},
 pick(e:WechatMiniprogram.PickerChange){if(this.editable())this.setData({['form.'+e.currentTarget.dataset.field]:e.detail.value})},
 category(e:WechatMiniprogram.PickerChange){if(!this.editable())return;const i=Number(e.detail.value);this.setData({categoryIndex:i,'form.category':categoryValues[i]})},
 toggle(e:WechatMiniprogram.SwitchChange){if(!this.editable())return;const field=e.currentTarget.dataset.field;if(field==='dateOnly'&&this.data.form.slots.length){this.setData({error:'请先移除已有候选，再切换日期或时段格式'});return}this.setData({['form.'+field]:e.detail.value})},
 mode(e:WechatMiniprogram.TouchEvent){if(this.editable()&&!this.data.plan)this.setData({'form.mode':e.currentTarget.dataset.mode})},
 add(){if(!this.editable())return;try{const existing=this.data.plan?.round.mode==='poll'?this.data.plan.round.slots.length:0;if(existing+this.data.form.slots.length>=8)throw new Error('候选合计最多 8 项');const slot=addSlot(this.data.form);this.setData({'form.slots':[...this.data.form.slots,slot],error:''});this.refreshSlots()}catch(e){this.setData({error:errorText(e)})}},
 remove(e:WechatMiniprogram.TouchEvent){if(!this.editable())return;this.setData({'form.slots':this.data.form.slots.filter((_,i)=>i!==Number(e.currentTarget.dataset.index))});this.refreshSlots()},
 save(){if(!this.storageKey||!this.editable())return;try{wx.setStorageSync(this.storageKey,this.data.form);this.setData({message:'草稿已保存在本机'})}catch{this.setData({error:'本机草稿保存失败，请保留页面'})}},
 async cancelEdit(){if(!this.editable())return;const confirmed=await this.confirm('放弃此次编辑','本机保存的调查草稿也将清除。');if(!confirmed)return;wx.removeStorageSync(this.storageKey);this.setData({editing:false,form:editor(this.data.plan||undefined),error:''});this.refreshSlots()},
 start(){if(!this.editable()||!this.data.plan?.organizer)return;const form=editor(this.data.plan);form.mode='poll';this.setData({editing:true,form,categoryIndex:Math.max(0,categoryValues.indexOf(form.category))});this.refreshSlots()},
 select(e:WechatMiniprogram.TouchEvent){if(!this.editable()||this.data.plan?.closed)return;const i=Number(e.currentTarget.dataset.index),current=Array.isArray(this.data.choices)?this.data.choices:[];this.setData({choices:current.indexOf(i)>=0?current.filter(n=>n!==i):[...current,i].sort((a,b)=>a-b)});this.refreshOptions()},
 unavailable(){if(this.editable()){this.setData({choices:[]});this.refreshOptions()}},
 async reply(e:WechatMiniprogram.TouchEvent){const p=this.data.plan;if(!p||p.closed||!this.editable())return;const kind=e.currentTarget.dataset.kind,choices:Choice=kind==='withdraw'?null:kind==='interest'?(p.round.mode==='interest'?[0]:'interested'):this.data.choices;if(kind==='save'&&choices===null){this.setData({error:'请选择候选，或明确选择都不方便'});return}await this.send({action:'respond',id:p.id,mode:p.round.mode,ballot:p.ballot,...p.round.mode==='poll'?{slotCount:p.round.slots.length}:{},choices},kind==='withdraw'?'撤回回复':'保存回复','调查回复尚未正式报名。')},
 async submit(){try{await this.send(command(this.data.form,this.data.plan||undefined),this.data.plan?'推进调查':'发布调查','请核对主题、候选和截止时间。')}catch(e){this.setData({error:errorText(e)})}},
 async close(){const p=this.data.plan;if(p?.organizer&&!p.closed)await this.send({action:'close',id:p.id,revision:p.revision},'结束调查','结束后将停止接收回复，原结果保留。')},
 publish(){const p=this.data.plan;if(p?.organizer&&this.editable())wx.navigateTo({url:'/pages/compose/compose?planId='+encodeURIComponent(p.id)})},
 confirm(title:string,content:string){return new Promise<boolean>(resolve=>wx.showModal({title,content,success:r=>resolve(r.confirm),fail:()=>resolve(false)}))},
 async send(body:object,title:string,content:string,retry=false){
  if(this.data.busy||!this.storageKey||this.data.pending&&!retry)return
  this.setData({busy:true,error:'',message:''});const version=this.version;let submitted=false
  try{
   const viewer=await requireMember();if(viewer.scope!==this.scope)throw new Error('账号已变更，请重新读取调查')
   const existing=wx.getStorageSync(this.storageKey+':pending') as Pending|undefined
   if(existing&&existing.scope!==viewer.scope)throw new Error('请切回原账号核对操作')
   if(!await this.confirm(title,content)||version!==this.version)return
   const pending=existing||{scope:viewer.scope,key:uuid(),body}
   wx.setStorageSync(this.storageKey+':pending',pending);this.setData({pending:true});submitted=true
   const result=await request<{id:string;notified:number}>({url:'/api/v2/activity-plans',method:'POST',data:pending.body,requestId:pending.key})
   if(version!==this.version)return
   if(!result||typeof result.id!=='string')throw new Error('未能确认返回结果，请保留原操作')
   wx.removeStorageSync(this.storageKey+':pending');wx.removeStorageSync(this.storageKey)
   this.setData({pending:false,editing:false,form:editor(),message:'操作已保存'})
   if(!this.data.id){wx.redirectTo({url:'/pages/plan/plan?id='+encodeURIComponent(result.id)});return}
   this.setData({busy:false});await this.load()
  }catch(e){if(version===this.version){if(submitted&&e instanceof ApiError&&e.status<500&&e.status!==429){wx.removeStorageSync(this.storageKey+':pending');this.setData({pending:false})}this.setData({error:errorText(e)})}}
  finally{if(version===this.version)this.setData({busy:false})}
 },
 async retryPending(){const p=wx.getStorageSync(this.storageKey+':pending') as Pending|undefined;if(p)await this.send(p.body,'重试原操作','沿用原请求编号与内容，不创建新的操作。',true)},
 boards(){wx.navigateTo({url:'/pages/boards/boards?code='+encodeURIComponent(this.data.incomingBoard)})},
 onShareAppMessage(){return {title:this.data.plan?.round.title||'群聚意向调查',path:this.data.id?'/pages/plan/plan?id='+encodeURIComponent(this.data.id)+(selectedBoardId()?'&boardId='+encodeURIComponent(selectedBoardId()):''):'/pages/index/index'}},
})
