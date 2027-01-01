import {apiBase,request,requireMember} from '../../utils/request'
import {MySongs} from '../../utils/personal'
import {errorText} from '../../utils/presentation'
import {PendingOperation,performOperation} from '../../utils/operation'
import {ImportDraft,ImportPreview,SongInput,SongSearch,importCommand,importRows,playlistURL,songFields,songKey,songLevels} from '../../utils/song-library'
interface SavedDraft extends ImportDraft {term:string;mode:number}
interface SongResult {revision:number;duplicate:boolean;added?:number;duplicates?:number}
Page({
 data:{ready:false,loading:false,busy:false,searching:false,parsing:false,pending:false,error:'',searchError:'',message:'',mode:0,term:'',searched:false,results:[] as (SongInput&{duplicate:boolean})[],url:'',preview:null as ImportPreview|null,selected:[] as number[],rows:[] as ReturnType<typeof importRows>,revision:0,currentRevision:0,remaining:0,selectedCount:0,levelIndex:0,songLevels},
 version:0,searchVersion:0,scope:'',base:'',storageKey:'',library:null as MySongs|null,
 onLoad(){void this.load()},onUnload(){this.persist();this.version++;this.searchVersion++},
 onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 locked(){return!this.data.ready||this.data.loading||this.data.busy||this.data.pending||this.data.parsing},
 async load(){
  if(this.data.busy||this.data.parsing)return
  const version=++this.version;this.searchVersion++;this.setData({loading:true,ready:false,error:''})
  try{
   const base=apiBase(),viewer=await requireMember(true);if(version!==this.version)return
   if(apiBase()!==base)throw Error('接口已变更，请重新读取')
   const changed=!!this.scope&&(this.scope!==viewer.scope||this.base!==base)
   this.scope=viewer.scope;this.base=base;this.storageKey='qgroup:mini:song-picker:'+encodeURIComponent(base)+':'+encodeURIComponent(viewer.scope)
   this.setData({pending:!!wx.getStorageSync(this.storageKey+':pending')})
   if(changed)this.setData({term:'',mode:0,url:'',preview:null,selected:[],results:[],searched:false,levelIndex:0,message:'',searchError:''})
   const library=await request<MySongs>({url:'/api/v2/me/songs'});if(version!==this.version)return
   this.library=library
   const draft=wx.getStorageSync(this.storageKey) as SavedDraft|undefined
   if(draft)this.setData({term:draft.term||'',mode:draft.mode===1?1:0,url:draft.url||'',preview:draft.preview||null,selected:draft.selected||[],revision:draft.revision,levelIndex:draft.levelIndex===1?1:0})
   else this.setData({revision:library.revision})
   this.setData({currentRevision:library.revision,remaining:Math.max(0,library.limit-library.songs.length),pending:!!wx.getStorageSync(this.storageKey+':pending'),ready:true})
   this.render()
  }catch(e){if(version===this.version)this.setData({error:errorText(e)})}
  finally{if(version===this.version)this.setData({loading:false,searching:false})}
 },
 persist(){if(!this.storageKey)return;const d=this.data;wx.setStorageSync(this.storageKey,{term:d.term,mode:d.mode,url:d.url,preview:d.preview,selected:d.selected,revision:d.revision,levelIndex:d.levelIndex})},
 render(){if(!this.library)return;const seen=new Set(this.library.songs.map(songKey)),rows=importRows(this.data.preview,this.library.songs,this.data.selected);this.setData({rows,selectedCount:rows.filter(r=>r.selected).length,results:this.data.results.map(s=>({...s,duplicate:seen.has(songKey(s))}))})},
 mode(e:WechatMiniprogram.TouchEvent){if(this.locked())return;this.setData({mode:Number(e.currentTarget.dataset.index)===1?1:0,error:'',message:''});this.persist()},
 input(e:WechatMiniprogram.Input){if(this.locked())return;const field=e.currentTarget.dataset.field;if(field==='term'){this.searchVersion++;this.setData({term:e.detail.value,results:[],searched:false,searching:false,searchError:''})}else if(field==='url')this.setData({url:e.detail.value,preview:null,selected:[],rows:[],selectedCount:0,error:'',message:''});this.persist()},
 level(e:WechatMiniprogram.PickerChange){if(this.locked())return;this.setData({levelIndex:Number(e.detail.value)===1?1:0});this.persist()},
 async search(){
  if(this.locked()||this.data.searching)return
  const term=this.data.term.trim();if(term.length<2||term.length>100){this.setData({searchError:'请输入 2 至 100 个字的歌名或歌手'});return}
  const version=this.version,searchVersion=++this.searchVersion;this.setData({searching:true,searched:false,searchError:''})
  try{const viewer=await requireMember(true);if(version!==this.version||searchVersion!==this.searchVersion)return;if(viewer.scope!==this.scope||apiBase()!==this.base)throw Error('账号或接口已变更，请重新读取');const result=await request<SongSearch>({url:'/api/v2/me/songs/search',query:{term}});if(version!==this.version||searchVersion!==this.searchVersion)return;this.setData({results:result.songs.map(s=>({...songFields(s),duplicate:false})),searched:true,searchError:result.available?result.message:result.message||'搜索暂时不可用，仍可手动添加歌曲'});this.render()}
  catch(e){if(version===this.version&&searchVersion===this.searchVersion)this.setData({searchError:errorText(e)})}
  finally{if(version===this.version&&searchVersion===this.searchVersion)this.setData({searching:false})}
 },
 async parse(){
  if(this.locked())return
  let url:string;try{url=playlistURL(this.data.url)}catch(e){this.setData({error:errorText(e)});return}
  const version=this.version;this.setData({parsing:true,error:'',message:''})
  try{const viewer=await requireMember(true);if(version!==this.version)return;if(viewer.scope!==this.scope||apiBase()!==this.base)throw Error('账号或接口已变更，请重新读取');const preview=await request<ImportPreview>({url:'/api/v2/me/songs/parse',method:'POST',data:{url},timeout:120000});if(version!==this.version)return;preview.songs=preview.songs.map(songFields);const rows=importRows(preview,this.library!.songs,[]);this.setData({url,preview,revision:this.library!.revision,selected:rows.filter(r=>!r.duplicate).slice(0,this.data.remaining).map(r=>r.index)});this.render();this.persist()}
  catch(e){if(version===this.version)this.setData({error:errorText(e)})}
  finally{if(version===this.version)this.setData({parsing:false})}
 },
 select(e:WechatMiniprogram.TouchEvent){if(this.locked())return;const index=Number(e.currentTarget.dataset.index),row=this.data.rows.find(r=>r.index===index);if(!row||row.duplicate)return;this.setData({selected:row.selected?this.data.selected.filter(i=>i!==index):[...this.data.selected,index]});this.render();this.persist()},
 selectAll(){if(this.locked())return;this.setData({selected:this.data.rows.filter(r=>!r.duplicate).slice(0,this.data.remaining).map(r=>r.index)});this.render();this.persist()},
 clearSelection(){if(this.locked())return;this.setData({selected:[]});this.render();this.persist()},
 async rebase(){
  if(this.locked())return
  const version=this.version;this.setData({loading:true,error:''})
  try{const viewer=await requireMember(true);if(version!==this.version)return;if(viewer.scope!==this.scope||apiBase()!==this.base)throw Error('账号或接口已变更，请重新读取');const library=await request<MySongs>({url:'/api/v2/me/songs'});if(version!==this.version)return;this.library=library;this.setData({revision:library.revision,currentRevision:library.revision,remaining:Math.max(0,library.limit-library.songs.length),message:'已核对当前歌单，选取已保留，请再确认数量'});this.render();this.persist()}
  catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}
 },
 async add(e:WechatMiniprogram.TouchEvent){if(this.locked()||!this.library)return;const song=this.data.results[Number(e.currentTarget.dataset.index)];if(!song||song.duplicate)return;if(!this.data.remaining){this.setData({error:'歌单已达上限，请先移除不需要的歌曲'});return}await this.send({command:'add',revision:this.library.revision,song:songFields(song),level:this.data.levelIndex===0?'yes':'partial'})},
 async importSongs(){if(this.locked()||!this.library)return;try{const body=importCommand(this.library,this.data),version=this.version,confirmed=await new Promise<boolean>(resolve=>wx.showModal({title:'确认导入',content:'将 '+body.songs.length+' 首加入我的歌单，标记为「'+songLevels[this.data.levelIndex]+'」。已有歌曲的程度保持原设置。',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(confirmed&&version===this.version&&!this.locked())await this.send(body)}catch(e){this.setData({error:errorText(e)})}},
 async send(body:object,existing?:PendingOperation){
  if(this.data.busy||(!existing&&this.locked()))return
  const version=this.version,key=this.storageKey;this.setData({busy:true,error:'',message:''});this.persist()
  try{const result=await performOperation<SongResult>(key+':pending',this.scope,this.base,'/api/v2/me/songs',body,existing,()=>version===this.version);if(version!==this.version)return;const importing=(body as {command:string}).command==='import';if(importing)this.setData({preview:null,selected:[],rows:[],selectedCount:0});this.setData({pending:false,busy:false});this.persist();await this.load();if(version+1===this.version)this.setData({message:importing?'已导入 '+result.added+' 首，略过重复 '+result.duplicates+' 首':result.duplicate?'歌曲已在歌单中，会唱程度保持原设置':'已加入我的歌单'})}
  catch(e){if(version===this.version)this.setData({error:errorText(e),pending:!!wx.getStorageSync(key+':pending')})}
  finally{if(version===this.version)this.setData({busy:false})}
 },
 retryPending(){const pending=wx.getStorageSync(this.storageKey+':pending') as PendingOperation|undefined;if(pending&&!this.data.busy)void this.send(pending.body,pending)},
 manual(){if(this.locked())return;wx.navigateBack()},
})
