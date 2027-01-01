import {apiBase,request,requireMember,ApiError} from '../../utils/request'
import {AnimeEntry,MusicEntry} from '../../utils/models'
import {errorText,uuid} from '../../utils/presentation'
import {Selection,MusicProfile,MyAnime,MySongs,musicCommand,watchCommand,songCommand,statusValues,statusLabels,levelLabels,likingLabels} from '../../utils/personal'
interface Pending {key:string;scope:string;base:string;url:string;method:'PUT'|'POST';body:object}
interface Choice {id:string;name:string;episodes?:number|null}
const titles:Record<string,string>={music:'编辑成分',anime:'编辑番剧',songs:'编辑歌单'}
Page({
 data:{ownBoard:false,kind:'music',title:'编辑成分',loading:false,busy:false,error:'',message:'',dirty:false,pending:false,ready:false,q:'',choices:[] as Choice[],choiceNames:[] as string[],choiceId:'',choiceName:'',selections:[] as Selection[],selected:[] as {entryId:string;name:string;level:number}[],statusIndex:0,liking:0,progress:'',statusLabels,likingLabels,levelLabels,songLevels:['会唱','部分会唱'],songId:'',songTitle:'',artist:'',songVersion:'',levelIndex:0,songs:[] as MySongs['songs'],shared:false,revision:0,currentRevision:0},
 version:0,scope:'',base:'',storageKey:'',catalog:[] as Choice[],profile:null as MusicProfile|null,anime:null as MyAnime|null,library:null as MySongs|null,epoch:-1,
 async onLoad(options:Record<string,string>){const kind=titles[options.kind]?options.kind:'music';this.setData({kind,title:titles[kind]});wx.setNavigationBarTitle({title:titles[kind]});await this.load()},
 onUnload(){this.persist();this.version++},
 retry(){void this.load()},
 async load(reset=false){
  if(this.data.busy)return
  const version=++this.version;this.setData({loading:true,error:'',ready:false})
  try{
   const base=apiBase(),viewer=await requireMember(this.data.kind==='songs');if(version!==this.version)return
   if(apiBase()!==base)throw Error('接口已变更，请重新读取')
   this.setData({ownBoard:!!viewer.boardId&&!viewer.originalBoard})
   const scope=viewer.scope,key='qgroup:mini:personal:'+encodeURIComponent(base)+':'+encodeURIComponent(scope)+':'+this.data.kind
   const authorityChanged=!!this.scope&&(this.scope!==scope||this.base!==base)
   this.scope=scope;this.base=base;this.storageKey=key;this.epoch=viewer.musicEpoch??-1
   if(authorityChanged)this.setData({selections:[],choiceId:'',choiceName:'',songId:'',songTitle:'',artist:'',songVersion:'',progress:'',dirty:false,pending:false,message:''})
   const kind=this.data.kind
   if(reset)this.setData({selections:[],choiceId:'',choiceName:'',songId:'',songTitle:'',artist:'',songVersion:'',progress:'',statusIndex:0,liking:0,levelIndex:0})
   if(kind==='music'){
    const profile=await request<MusicProfile|null>({url:'/api/v2/me/music'}),catalog=await request<{entries:MusicEntry[]}>({url:'/api/v2/music/catalog'})
    if(version!==this.version)return;this.profile=profile;this.catalog=catalog.entries.map(e=>({id:e.id,name:e.name}));this.setData({selections:profile?.selections||[],revision:profile?.revision||0})
   }else if(kind==='anime'){
    const anime=await request<MyAnime>({url:'/api/v2/me/anime'}),catalog=await request<{entries:AnimeEntry[]}>({url:'/api/v2/anime',query:{excludeRemoved:'1'}})
    if(version!==this.version)return;this.anime=anime;this.catalog=catalog.entries.map(e=>({id:e.id,name:e.title,episodes:e.episodes}));this.setData({shared:anime.shared,revision:anime.revision})
   }else{
    const library=await request<MySongs>({url:'/api/v2/me/songs'});if(version!==this.version)return;this.library=library;this.setData({songs:library.songs,revision:library.revision})
   }
   const currentRevision=this.data.revision
   const draft=wx.getStorageSync(key) as {fields?:object;profile?:MusicProfile|null;anime?:MyAnime|null;library?:MySongs|null;epoch?:number}|undefined
   const pending=wx.getStorageSync(key+':pending') as Pending|undefined
   // Stored inputs retain their original revisions until the user explicitly reloads.
   if(!reset&&draft?.fields){this.setData(draft.fields);if(kind==='music'){this.profile=draft.profile??null;this.epoch=draft.epoch??-1}if(kind==='anime'&&draft.anime)this.anime=draft.anime;if(kind==='songs'&&draft.library)this.library=draft.library}
   const revision=kind==='music'?this.profile?.revision||0:kind==='anime'?this.anime?.revision||0:this.library?.revision||0
   this.setData({revision,currentRevision,pending:!!pending,ready:true,dirty:!reset&&!!draft?.fields});this.filter();this.renderSelected()
   if(reset){wx.removeStorageSync(key);this.setData({dirty:false,message:'已读取当前版本，请核对后再编辑'})}
  }catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}
 },
 persist(){if(!this.storageKey||(!this.data.dirty&&!this.data.pending))return;const d=this.data;wx.setStorageSync(this.storageKey,{fields:{selections:d.selections,choiceId:d.choiceId,choiceName:d.choiceName,statusIndex:d.statusIndex,liking:d.liking,progress:d.progress,songId:d.songId,songTitle:d.songTitle,artist:d.artist,songVersion:d.songVersion,levelIndex:d.levelIndex},profile:this.profile,anime:this.anime,library:this.library,epoch:this.epoch})},
 editable(){return this.data.ready&&!this.data.loading&&!this.data.busy&&!this.data.pending},
 filter(){const q=this.data.q.trim().toLowerCase(),choices=this.catalog.filter(e=>e.name.toLowerCase().includes(q)).slice(0,100);this.setData({choices,choiceNames:choices.map(e=>e.name)})},
 search(e:WechatMiniprogram.Input){this.setData({q:e.detail.value});this.filter()},
 renderSelected(){const names=new Map(this.catalog.map(e=>[e.id,e.name]));this.setData({selected:this.data.selections.map(s=>({...s,name:names.get(s.entryId)||s.entryId}))})},
 choose(e:WechatMiniprogram.PickerChange){if(!this.editable())return;const choice=this.data.choices[Number(e.detail.value)];if(!choice)return
  if(this.data.kind==='music'){if(this.data.selections.some(s=>s.entryId===choice.id))return;if(this.data.selections.length>=20){this.setData({error:'最多选择 20 个成分词条'});return}this.setData({selections:[...this.data.selections,{entryId:choice.id,level:1}]});this.renderSelected()}
  else{const p=this.anime?.preferences.find(p=>p.entryId===choice.id);this.setData({choiceId:choice.id,choiceName:choice.name,statusIndex:Math.max(0,statusValues.indexOf(p?.status||'unknown')),liking:p?.liking||0,progress:p?.progress===null||p?.progress===undefined?'':String(p.progress)})}
  this.setData({dirty:true,error:'',message:''});this.persist()
 },
 level(e:WechatMiniprogram.PickerChange){if(!this.editable())return;const id=e.currentTarget.dataset.id;this.setData({selections:this.data.selections.map(s=>s.entryId===id?{...s,level:Number(e.detail.value)+1}:s),dirty:true});this.renderSelected();this.persist()},
 removeSelection(e:WechatMiniprogram.TouchEvent){if(!this.editable())return;this.setData({selections:this.data.selections.filter(s=>s.entryId!==e.currentTarget.dataset.id),dirty:true});this.renderSelected();this.persist()},
 input(e:WechatMiniprogram.Input){if(!this.editable())return;const field=e.currentTarget.dataset.field;if(!['progress','songTitle','artist','songVersion'].includes(field))return;this.setData({[field]:e.detail.value,dirty:true,error:'',message:''});this.persist()},
 pick(e:WechatMiniprogram.PickerChange){if(!this.editable())return;const field=e.currentTarget.dataset.field;if(!['statusIndex','liking','levelIndex'].includes(field))return;this.setData({[field]:Number(e.detail.value),dirty:true,error:'',message:''});this.persist()},
 editSong(e:WechatMiniprogram.TouchEvent){if(!this.editable())return;const song=this.library?.songs.find(s=>s.id===e.currentTarget.dataset.id);if(!song)return;this.setData({songId:song.id,songTitle:song.title,artist:song.artist,songVersion:song.version,levelIndex:song.level==='yes'?0:1,dirty:true,error:'',message:''});this.persist()},
 newSong(){if(!this.editable())return;this.setData({songId:'',songTitle:'',artist:'',songVersion:'',levelIndex:0,dirty:true,error:'',message:''});this.persist()},
 songPicker(){if(!this.editable())return;if(this.data.dirty){this.setData({error:'请先保存或重新读取当前输入，再搜索与导入歌曲'});return}wx.navigateTo({url:'/pages/song-picker/song-picker'})},
 onShow(){if(this.scope&&(this.data.kind==='songs'||this.data.kind==='music')&&!this.data.dirty&&!this.data.pending&&!this.data.busy)void this.load()},
 term(){if(!this.editable())return;if(this.data.dirty){this.setData({error:'请先保存或重新读取当前喜好，再新增词条'});return}wx.navigateTo({url:'/pages/music-term/music-term'})},
 async reload(){if(this.data.busy||this.data.pending)return;const answer=await new Promise<boolean>(resolve=>wx.showModal({title:'重新读取',content:'丢弃本页保存的输入，读取服务器当前版本？',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(answer)await this.load(true)},
 async save(){if(!this.editable())return;try{
  let body:object,url:string,method:'PUT'|'POST'='POST';const d=this.data
  if(d.kind==='music'){body=musicCommand(this.profile,this.epoch,d.selections);url='/api/v2/me/music';method='PUT'}
  else if(d.kind==='anime'){const choice=this.catalog.find(c=>c.id===d.choiceId);if(!choice)throw Error('请选择番剧');body=watchCommand(this.anime?.preferences.find(p=>p.entryId===choice.id),choice.id,d.statusIndex,d.liking,d.progress,choice.episodes??null);url='/api/v2/me/anime'}
  else{if(!this.library)throw Error('请先读取歌单');body=songCommand(this.library,d.songId,{title:d.songTitle,artist:d.artist,version:d.songVersion,levelIndex:d.levelIndex});url='/api/v2/me/songs'}
  await this.send({url,method,body})
 }catch(e){this.setData({error:errorText(e)})}},
 async sharing(){if(!this.editable()||!this.anime)return;if(this.data.dirty){this.setData({error:'请先保存观看记录或重新读取，再修改分享设置'});return}await this.send({url:'/api/v2/me/anime',method:'POST',body:{command:'sharing',revision:this.anime.revision,shared:!this.data.shared}})},
 async removeSong(){if(!this.editable()||!this.library||!this.data.songId)return;const version=this.version,answer=await new Promise<boolean>(resolve=>wx.showModal({title:'移除歌曲',content:'从我的歌单移除「'+this.data.songTitle+'」？',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(!answer||version!==this.version||!this.editable())return;try{await this.send({url:'/api/v2/me/songs',method:'POST',body:songCommand(this.library,this.data.songId,{title:'',artist:'',version:'',levelIndex:0},true)})}catch(e){this.setData({error:errorText(e)})}},
 async send(command:{url:string;method:'PUT'|'POST';body:object},existing?:Pending){
  if(this.data.busy||(!existing&&!this.editable()))return
  const version=this.version,key=this.storageKey;this.setData({busy:true,error:'',message:''});let submitted=false
  try{
   const viewer=await requireMember(this.data.kind==='songs');if(version!==this.version)return
   if(viewer.scope!==this.scope||apiBase()!==this.base)throw Error('账号或接口已变更，请重新进入本页')
   if(existing&&(existing.scope!==this.scope||existing.base!==this.base))throw Error('原操作属于另一个账号或接口，请切回后核对')
   const pending=existing||{...command,key:uuid(),scope:this.scope,base:this.base};this.setData({pending:true});this.persist();wx.setStorageSync(key+':pending',pending);submitted=true
   await request({url:pending.url,method:pending.method,data:pending.body,requestId:pending.key})
   if(version!==this.version)return
   wx.removeStorageSync(key+':pending');wx.removeStorageSync(key);this.setData({pending:false,dirty:false,songId:'',songTitle:'',artist:'',songVersion:'',choiceId:'',choiceName:'',progress:'',message:'已保存'});this.setData({busy:false});await this.load();if(version+1===this.version&&!this.data.error)this.setData({message:'已保存'})
  }catch(e){if(version===this.version){if(submitted&&e instanceof ApiError&&e.status>=400&&e.status<500&&![408,429].includes(e.status)){wx.removeStorageSync(key+':pending');this.setData({pending:false})}this.setData({error:errorText(e)})}}
  finally{if(version===this.version)this.setData({busy:false})}
 },
 async retryPending(){const pending=wx.getStorageSync(this.storageKey+':pending') as Pending|undefined;if(!pending||this.data.busy)return;await this.send(pending,pending)},
})
