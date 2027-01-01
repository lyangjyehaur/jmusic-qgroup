import {apiBase,isDefiniteRejection,BoardList,BoardSummary,request,selectBoard,session} from '../../utils/request'
import {errorText,uuid} from '../../utils/presentation'
interface Command {scope:string;base:string;key:string;url:string;body:object;result?:{id:string;name:string}}
Page({
 data:{loading:false,busy:false,error:'',member:false,groups:[] as (BoardSummary&{original:boolean;selected:boolean})[],name:'',code:'',pending:false},
 scope:'',base:'',key:'',version:0,initialCode:'',
 onLoad(options:Record<string,string>){this.initialCode=options.code||'';void this.load()},onUnload(){this.version++},retry(){void this.load()},
 async load(){if(this.data.busy)return;const version=++this.version;this.setData({loading:true,error:''});try{
  const viewer=await session(true);if(version!==this.version)return;this.base=apiBase();this.scope=viewer.accountScope||viewer.scope;this.key='qgroup:mini:boards:'+encodeURIComponent(this.base)+':'+encodeURIComponent(this.scope)
  const pending=wx.getStorageSync(this.key) as Command|undefined,draft=wx.getStorageSync(this.key+':draft') as {name?:string;code?:string}|undefined,body=pending?.body as {name?:string;groupId?:string}|undefined
  this.setData({member:viewer.authenticated,pending:!!pending,name:body?.name||draft?.name||'',code:body?.groupId||draft?.code||this.initialCode,groups:[]})
  if(!viewer.authenticated)return
  const result=await request<BoardList>({url:'/api/v2/boards'});if(version===this.version)this.setData({groups:result.groups.map(group=>({...group,original:group.id===result.originalGroupId,selected:group.id===viewer.boardId}))})
 }catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}},
 persistDraft(){if(this.key&&this.data.member)wx.setStorageSync(this.key+':draft',{name:this.data.name,code:this.data.code})},
 name(e:WechatMiniprogram.Input){if(!this.data.pending&&!this.data.busy){this.setData({name:e.detail.value});this.persistDraft()}},code(e:WechatMiniprogram.Input){if(!this.data.pending&&!this.data.busy){this.setData({code:e.detail.value.trim()});this.persistDraft()}},
 async create(){const name=this.data.name.trim();if(!name||Array.from(name).length>80||/[\x00-\x1f\x7f]/.test(name)){this.setData({error:'看板名称须为 1–80 字'});return}await this.submit('/api/v2/boards',{name,confirm:true})},
 async join(){const groupId=this.data.code.trim();if(!/^g_[a-f0-9]{32}$/.test(groupId)){this.setData({error:'请粘贴管理员提供的完整看板代码'});return}await this.submit('/api/v2/boards/join',{groupId,confirm:true})},
 async submit(url:string,body:object,existing?:Command){if(this.data.busy||!this.data.member||this.data.pending&&!existing)return;const version=this.version;let accepted=false;this.setData({busy:true,error:''});try{
  const viewer=await session(true);if(version!==this.version)return;if(!viewer.authenticated||(viewer.accountScope||viewer.scope)!==this.scope||apiBase()!==this.base)throw Error('账号或接口已变更，请重新打开看板页面')
  const saved=wx.getStorageSync(this.key) as Command|undefined
  if(existing&&(!saved||saved.key!==existing.key||saved.scope!==this.scope||saved.base!==this.base||JSON.stringify(saved.body)!==JSON.stringify(existing.body)))throw Error('原操作已变更，请重新读取')
  const command=existing||{scope:this.scope,base:this.base,key:uuid(),url,body};accepted=!!command.result;this.persistDraft();wx.setStorageSync(this.key,command);this.setData({pending:true})
  if(!command.result){command.result=await request<{id:string;name:string}>({url:command.url,method:'POST',data:command.body,requestId:command.key});accepted=true;wx.setStorageSync(this.key,command)}
  await selectBoard(command.result.id);if(version!==this.version)return;wx.removeStorageSync(this.key);wx.removeStorageSync(this.key+':draft');this.setData({pending:false});wx.switchTab({url:'/pages/index/index'})
 }catch(e){if(!existing&&!accepted&&isDefiniteRejection(e))wx.removeStorageSync(this.key);if(version===this.version)this.setData({error:errorText(e),pending:!!wx.getStorageSync(this.key)})}finally{if(version===this.version)this.setData({busy:false})}},
 async select(e:WechatMiniprogram.TouchEvent){if(this.data.busy||this.data.pending)return;this.setData({busy:true,error:''});try{await selectBoard(e.currentTarget.dataset.id);wx.switchTab({url:'/pages/index/index'})}catch(e){this.setData({error:errorText(e)})}finally{this.setData({busy:false})}},
 resume(){const saved=wx.getStorageSync(this.key) as Command|undefined;if(saved)void this.submit(saved.url,saved.body,saved)},
 copy(e:WechatMiniprogram.TouchEvent){wx.setClipboardData({data:e.currentTarget.dataset.id})},
 login(){wx.navigateTo({url:'/pages/login/login'})},
})
