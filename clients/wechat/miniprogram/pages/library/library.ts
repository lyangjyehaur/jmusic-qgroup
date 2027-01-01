import { request, requireMember } from '../../utils/request'
import { ActivityPage, AnimeEntry, MusicEntry, Song } from '../../utils/models'
import { errorText, activityVM, dateText } from '../../utils/presentation'
interface Row {id:string;title:string;detail:string;kind:string}
const titles:Record<string,string>={music:'我的成分',anime:'我的番剧',songs:'我的歌单',history:'活动记录',devices:'登录设备'}
const animeLabels:Record<string,string>={planned:'想看',watching:'在看',completed:'看过',paused:'搁置',dropped:'弃看',unknown:'未标记'}
Page({
 data:{kind:'music',title:'我的成分',rows:[] as Row[],loading:false,error:'',q:'',total:0,limit:24,page:0,hasMore:false},all:[] as Row[],version:0,
 onLoad(options:Record<string,string>){const kind=titles[options.kind]?options.kind:'music';this.setData({kind,title:titles[kind]});wx.setNavigationBarTitle({title:titles[kind]});void this.load()},onUnload(){this.version++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 onShow(){if(this.all.length&&!this.data.loading)void this.load()},
 async load(more=false){const version=++this.version;this.setData({loading:true,error:''});try{await requireMember(this.data.kind==='songs'||this.data.kind==='devices');let rows:Row[]=[];const kind=this.data.kind;
  if(kind==='music'){const profile=await request<{selections:{entryId:string;level:number}[]}|null>({url:'/api/v2/me/music'});const catalog=await request<{entries:MusicEntry[]}>({url:'/api/v2/music/catalog'});const entries=new Map(catalog.entries.map(e=>[e.id,e]));rows=(profile?.selections||[]).map(p=>({id:p.entryId,title:entries.get(p.entryId)?.name||p.entryId,detail:['','喜欢','熟悉','很熟悉','最喜欢'][p.level]||'已选择',kind:'music'}))}
  if(kind==='anime'){const mine=await request<{preferences:{entryId:string;status:string;progress:number|null}[]}>({url:'/api/v2/me/anime'});const catalog=await request<{entries:AnimeEntry[]}>({url:'/api/v2/anime',query:{excludeRemoved:'1'}});const entries=new Map(catalog.entries.map(e=>[e.id,e]));rows=mine.preferences.map(p=>({id:p.entryId,title:entries.get(p.entryId)?.title||p.entryId,detail:(animeLabels[p.status]||p.status)+(p.progress!==null?' · 看到 '+p.progress+' 话':''),kind:'anime'}))}
  if(kind==='songs'){const data=await request<{songs:Song[]}>({url:'/api/v2/me/songs'});rows=data.songs.map(s=>({id:s.id,title:s.title,detail:[s.artist,s.level==='yes'?'会唱':'部分会唱'].filter(Boolean).join(' · '),kind:'song'}))}
  if(kind==='devices'){const data=await request<{devices:{id:string;current:boolean;createdAt:string}[]}>({url:'/api/v2/me/devices'});rows=data.devices.map(d=>({id:d.id,title:d.current?'当前设备':'登录设备',detail:dateText(d.createdAt),kind:'device'}))}
  let paging={page:0,hasMore:false};if(kind==='history'){const data=await request<ActivityPage>({url:'/api/v2/me/activities',query:{page:more?this.data.page+1:1}});rows=data.events.map(e=>({id:e.id,title:e.title,detail:dateText(e.startsAt)+' · '+activityVM(e).badge,kind:'activity'}));paging={page:data.page,hasMore:data.hasMore}}
  if(version!==this.version)return;this.all=more?[...this.all,...rows]:rows;this.setData(paging);this.filter()
 }catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}},
 filter(){const q=this.data.q.trim().toLowerCase();const rows=this.all.filter(r=>[r.title,r.detail].join(' ').toLowerCase().indexOf(q)>=0);this.setData({rows:rows.slice(0,this.data.limit),total:rows.length})},search(e:WechatMiniprogram.Input){this.setData({q:e.detail.value,limit:24});this.filter()},more(){if(this.data.limit<this.data.total){this.setData({limit:this.data.limit+24});this.filter()}else if(this.data.hasMore&&!this.data.loading){this.setData({limit:this.data.limit+24});void this.load(true)}},
 open(e:WechatMiniprogram.TouchEvent){const {id,kind}=e.currentTarget.dataset;if(kind==='activity')wx.navigateTo({url:'/pages/activity/activity?id='+encodeURIComponent(id)});else if(kind==='music'||kind==='anime')wx.navigateTo({url:'/pages/entry/entry?kind='+kind+'&id='+encodeURIComponent(id)})},
 copyWebsite(){const paths:Record<string,string>={music:'/beta/me/music',anime:'/beta/me/anime',songs:'/beta/me/songs',history:'/beta/me/history',devices:'/beta/me/devices'};wx.setClipboardData({data:'https://kanban.danndann.cn'+paths[this.data.kind]})},
 edit(){wx.navigateTo({url:'/pages/personal/personal?kind='+this.data.kind})},
})
