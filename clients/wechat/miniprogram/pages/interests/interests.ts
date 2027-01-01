import { apiBase, request, session } from '../../utils/request'
import { ActivityPage, ActivityVM, AnimeEntry, AnimeMatches, Match, MusicEntry, Roster } from '../../utils/models'
import { activityVM, dateText, errorText, initial } from '../../utils/presentation'
interface Row { id:string;title:string;detail:string;count:string;poster:string;search:string;popularity:number;created:number;group:string }
interface Shared {id:string;title:string;names:string;count:number}
interface Shout {id:string;text:string;name:string;author:{id:string;avatarUrl?:string}|null;createdAt:number;expiresAt:number;archivedAt:number|null}
interface Circle {size:number;members:{id:string;name:string;avatarUrl?:string;initial?:string}[];tags:{name:string;count:number}[]}
Page({
 data:{tabs:['音乐','番剧'],tab:0,sections:['发现','排行','社群'],section:0,communityTabs:['找搭子','同好圈子','历史'],communityTab:0,q:'',showSearch:false,sortIndex:0,sortNames:['最多人选','最近新增'],groupIndex:0,groups:['全部类别'],rows:[] as Row[],loading:false,error:'',limit:24,total:0,shared:[] as Shared[],scene:null as ActivityVM|null,contextError:'',shouts:[] as (Shout&{time:string;expires:string;initial:string})[],circles:[] as Circle[],communityTotal:0,communityOffset:0,thresholds:['重合 20%','重合 40%','重合 60%','重合 80%','重合 100%'],thresholdIndex:1},
 all:[] as Row[],version:0,
 onShow(){if(typeof this.getTabBar==='function')this.getTabBar()?.setData({selected:1});void this.load()},onUnload(){this.version++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 async load(){
  const version=++this.version,tab=this.data.tab;this.setData({loading:true,error:'',rows:[],shared:[],scene:null,contextError:''})
  try{
   const viewer=await session(true)
   if(this.data.section===2&&tab===0){if(!viewer.authenticated)throw Error('请先登录后查看社群');await this.loadCommunity(version);return}
   let rows:Row[]
   if(tab===0){const data=await request<{entries:MusicEntry[]}>({url:'/api/v2/music/catalog'});rows=data.entries.map(e=>({id:e.id,title:e.name,detail:e.kind==='main'?'领域':e.category,count:e.count+' 人',poster:'',search:[e.name,...e.aliases].join(' ').toLowerCase(),popularity:e.count,created:e.createdAt||0,group:e.category||'其他'}))}
   else{const data=await request<{entries:AnimeEntry[]}>({url:'/api/v2/anime',query:{excludeRemoved:'1'}});rows=data.entries.map(e=>({id:e.id,title:e.title,detail:[e.airDate.slice(0,4),e.format,e.episodes?e.episodes+' 话':''].filter(Boolean).join(' · '),count:e.viewerCount===null?'':e.viewerCount+' 人',poster:e.posterUrl?apiBase()+'/api/v2/anime/poster?source='+encodeURIComponent(e.posterUrl):'',search:[e.title,e.originalTitle,...e.aliases].join(' ').toLowerCase(),popularity:e.viewerCount||0,created:Date.parse(e.airDate)||0,group:e.airDate.slice(0,4)||'年份未定'}))}
   if(version!==this.version)return;this.all=rows;const groups=[tab===0?'全部类别':'全部年份',...Array.from(new Set(rows.map(r=>r.group))).sort().reverse()];this.setData({groups,groupIndex:this.data.groupIndex<groups.length?this.data.groupIndex:0});this.filter()
   if(this.data.section===0)await this.loadConnections(version,viewer.authenticated)
  }catch(e){if(version===this.version){this.all=[];this.setData({error:errorText(e),rows:[],total:0})}}
  finally{if(version===this.version)this.setData({loading:false})}
 },
 async loadConnections(version:number,member:boolean){
  if(!member)return
  try{
   const agenda=await request<ActivityPage>({url:'/api/v2/me/activities',query:{page:1,view:'home'}})
   const next=(agenda.agenda||[]).find(e=>e.myRegistration==='confirmed'&&!e.estimatedOver&&!e.archived&&e.phase!=='cancelled')
   let ids:Set<string>|null=null
   if(next){const roster=await request<Roster>({url:'/api/v2/activities/'+encodeURIComponent(next.id)+'/roster',query:{includeAccess:'1',connections:'1'}});const present=roster.participants.filter(p=>p.status==='confirmed'&&p.attendance!=='absent'&&!p.accessState&&!p.participationNeedsReview);if(!present.some(p=>p.isMe))return;ids=new Set(present.filter(p=>!p.isMe&&p.connection?.profileId).map(p=>p.connection!.profileId!))}
   const shared=new Map<string,{title:string;people:Map<string,string>}>()
   if(this.data.tab===0){const data=await request<{matches:Match[];sparseMatches:Match[]}>({url:'/api/v2/music/matches',query:{sort:'rare',excludeRemoved:'1',connections:'1'}});[...data.matches,...data.sparseMatches].filter(m=>!ids||ids.has(m.member.id)).forEach(m=>m.shared.filter(p=>p.kind==='sub').forEach(p=>{const value=shared.get(p.id)||{title:p.name,people:new Map<string,string>()};value.people.set(m.member.id,m.member.name);shared.set(p.id,value)}))}
   else{const data=await request<AnimeMatches>({url:'/api/v2/anime/matches'});if(!data.shared)return;data.matches.filter(m=>!ids||!!m.musicProfileId&&ids.has(m.musicProfileId)).forEach((m,index)=>m.anime.forEach(p=>{const value=shared.get(p.id)||{title:p.title,people:new Map<string,string>()};value.people.set(m.musicProfileId||'anime:'+index,m.name);shared.set(p.id,value)}))}
   if(version!==this.version)return;this.setData({scene:next?activityVM(next):null,shared:Array.from(shared,([id,v])=>({id,title:v.title,names:Array.from(v.people.values()).slice(0,2).join('、'),count:v.people.size})).sort((a,b)=>b.count-a.count).slice(0,3)})
  }catch(e){if(version===this.version)this.setData({contextError:errorText(e)})}
 },
 async loadCommunity(version:number,more=false){
  if(this.data.communityTab===1){const data=await request<{clusters:Circle[]}>({url:'/api/v2/music/circles',query:{minLink:(this.data.thresholdIndex+1)*20}});if(version===this.version)this.setData({circles:data.clusters.map(c=>({...c,members:c.members.map(m=>({...m,initial:initial(m.name)}))}))});return}
  const data=await request<{items:Shout[];total:number;offset:number;limit:number}>({url:'/api/v2/music/shouts'+(this.data.communityTab===2?'/history':''),query:{offset:more?this.data.communityOffset+10:0,limit:10}})
  if(version===this.version)this.setData({shouts:[...more?this.data.shouts:[],...data.items.map(s=>({...s,initial:initial(s.name),time:dateText(new Date(s.createdAt).toISOString()),expires:dateText(new Date(s.expiresAt).toISOString())}))],communityTotal:data.total,communityOffset:data.offset})
 },
 filter(){const q=this.data.q.trim().toLowerCase(),group=this.data.groupIndex?this.data.groups[this.data.groupIndex]:'';const rows=this.all.filter(e=>(!q||e.search.indexOf(q)>=0)&&(!group||e.group===group)).sort((a,b)=>this.data.section===1||!this.data.sortIndex?b.popularity-a.popularity:b.created-a.created);this.setData({rows:rows.slice(0,this.data.limit),total:rows.length})},
 selectTab(e:WechatMiniprogram.TouchEvent){this.setData({tab:Number(e.currentTarget.dataset.index),q:'',limit:24,section:0,groupIndex:0});void this.load()},
 selectSection(e:WechatMiniprogram.TouchEvent){this.setData({section:Number(e.currentTarget.dataset.index),q:'',limit:24,shouts:[],circles:[]});void this.load()},
 selectCommunity(e:WechatMiniprogram.TouchEvent){this.setData({communityTab:Number(e.currentTarget.dataset.index),shouts:[],circles:[]});void this.load()},
 search(e:WechatMiniprogram.Input){this.setData({q:e.detail.value,limit:24});this.filter()},toggleSearch(){this.setData({showSearch:!this.data.showSearch})},
 sort(e:WechatMiniprogram.PickerChange){this.setData({sortIndex:Number(e.detail.value),limit:24});this.filter()},group(e:WechatMiniprogram.PickerChange){this.setData({groupIndex:Number(e.detail.value),limit:24});this.filter()},
 threshold(e:WechatMiniprogram.PickerChange){this.setData({thresholdIndex:Number(e.detail.value)});void this.load()},
 more(){this.setData({limit:this.data.limit+24});this.filter()},
 async moreCommunity(){if(this.data.loading)return;const version=this.version;this.setData({loading:true,error:''});try{await this.loadCommunity(version,true)}catch(e){if(version===this.version)this.setData({error:errorText(e)})}finally{if(version===this.version)this.setData({loading:false})}},
 open(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/entry/entry?kind='+(['music','anime'][this.data.tab])+'&id='+encodeURIComponent(e.currentTarget.dataset.id)})},
 openPerson(e:WechatMiniprogram.TouchEvent){if(e.currentTarget.dataset.id)wx.navigateTo({url:'/pages/entry/entry?kind=person&id='+encodeURIComponent(e.currentTarget.dataset.id)})},
 openScene(){if(this.data.scene)wx.navigateTo({url:'/pages/activity/activity?id='+encodeURIComponent(this.data.scene.id)})},
 mine(){wx.navigateTo({url:'/pages/library/library?kind='+(['music','anime'][this.data.tab])})},
})
