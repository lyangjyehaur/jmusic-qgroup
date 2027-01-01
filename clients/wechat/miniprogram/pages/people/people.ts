import { requireMember, request } from '../../utils/request'
import { Activity, ActivityPage, AnimeMatches, Match, Roster } from '../../utils/models'
import { activityVM, errorText, initial } from '../../utils/presentation'
interface Row {id:string;key:string;name:string;initial:string;detail:string;anime:string;count:number;avatar:string;upcoming:boolean;limited:boolean;search:string}
Page({
 data:{tabs:['音乐','番剧'],tab:0,q:'',showSearch:false,sortIndex:0,sortNames:['稀有度优先','熟悉度优先'],scopeIndex:0,scopeNames:['全部同好','即将同场','最近同场'],eventIndex:0,eventNames:[] as string[],eventIds:[] as string[],rows:[] as Row[],loading:false,error:'',extraError:'',animeShared:true,limit:24,total:0},all:[] as Row[],version:0,
 onShow(){if(typeof this.getTabBar==='function')this.getTabBar()?.setData({selected:2});void this.load()},onUnload(){this.version++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 async load(){
  const version=++this.version;this.setData({loading:true,error:'',extraError:'',rows:[],animeShared:true})
  try{
   await requireMember()
   const animeJob=request<AnimeMatches>({url:'/api/v2/anime/matches'})
   let rows:Row[]=[]
   if(this.data.tab===0){
    const results=await Promise.allSettled([request<{matches:Match[];sparseMatches:Match[]}>({url:'/api/v2/music/matches',query:{sort:this.data.sortIndex?'familiar':'rare',excludeRemoved:'1',connections:'1'}}),animeJob])
    const [music,anime]=results;if(music.status==='rejected')throw music.reason
    const shows=anime.status==='fulfilled'&&anime.value.shared?anime.value.matches:[],byId=new Map(shows.map(s=>[s.musicProfileId,s])),known=new Set<string>()
    rows=[...music.value.matches,...music.value.sparseMatches].map(m=>{
     known.add(m.member.id);const titles=byId.get(m.member.id)?.anime.map(a=>a.title)||[]
     const picks=m.shared.slice().sort((a,b)=>Number(b.kind==='sub')-Number(a.kind==='sub')||Math.min(b.myLevel,b.theirLevel)-Math.min(a.myLevel,a.theirLevel)||a.count-b.count).map(p=>p.name)
     return {id:m.member.id,key:m.member.id,name:m.member.name,initial:initial(m.member.name),avatar:m.member.avatarUrl||'',count:m.stats.sharedCount+titles.length,detail:picks.slice(0,titles.length?1:2).join(' · ')||m.stats.label,anime:titles.slice(0,picks.length?1:2).join(' · '),upcoming:!!m.upcoming,limited:!music.value.matches.some(row=>row.member.id===m.member.id),search:[m.member.name,...picks,...titles].join(' ').toLowerCase()}
    })
    shows.forEach(s=>{if(s.musicProfileId&&!known.has(s.musicProfileId)&&s.anime.length)rows.push({id:s.musicProfileId,key:s.musicProfileId,name:s.name,initial:initial(s.name),avatar:'',count:s.anime.length,detail:'',anime:s.anime.slice(0,2).map(a=>a.title).join(' · '),upcoming:false,limited:false,search:[s.name,...s.anime.map(a=>a.title)].join(' ').toLowerCase()})})
    if(anime.status==='rejected'&&version===this.version)this.setData({extraError:'共同番剧读取失败，下拉可重试'})
   }else{
    const anime=await animeJob;if(version!==this.version)return;this.setData({animeShared:anime.shared})
    rows=anime.matches.map((s,index)=>({id:s.musicProfileId||'',key:s.musicProfileId||'anime-'+index,name:s.name,initial:initial(s.name),avatar:'',count:s.anime.length+s.songs.length,detail:s.anime.slice().sort((a,b)=>Number(b.bothLiked)-Number(a.bothLiked)).slice(0,2).map(a=>a.title).join(' · '),anime:s.songs.slice(0,2).map(a=>a.title).join(' · '),upcoming:false,limited:false,search:[s.name,...s.anime.map(a=>a.title),...s.songs.map(s=>s.title+' '+s.artist)].join(' ').toLowerCase()}))
   }
   if(this.data.scopeIndex>0&&this.data.tab===0){
    const events:Activity[]=[];let page=1,hasMore=true
    while(hasMore){const data=await request<ActivityPage>({url:'/api/v2/me/activities',query:{page}});if(version!==this.version)return;events.push(...data.events);hasMore=data.hasMore;page++;if(page>100)throw Error('活动范围读取过多，请重新读取')}
    const past=this.data.scopeIndex===2,choices=events.filter(e=>e.myRegistration==='confirmed'&&e.phase!=='draft'&&e.phase!=='cancelled'&&Boolean(e.estimatedOver||e.archived||e.phase==='ended')===past).sort((a,b)=>(past?-1:1)*(Date.parse(a.startsAt)-Date.parse(b.startsAt)))
    const eventIndex=this.data.eventIndex<choices.length?this.data.eventIndex:0
    if(version!==this.version)return;this.setData({eventIds:choices.map(e=>e.id),eventNames:choices.map(e=>e.title+' · '+activityVM(e).day),eventIndex})
    if(choices.length){const roster=await request<Roster>({url:'/api/v2/activities/'+encodeURIComponent(choices[eventIndex].id)+'/roster',query:{includeAccess:'1',connections:'1'}});const present=roster.participants.filter(p=>p.status==='confirmed'&&p.attendance!=='absent'&&!p.accessState&&!p.participationNeedsReview),ids=new Set(present.some(p=>p.isMe)?present.filter(p=>!p.isMe).map(p=>p.connection?.profileId):[]);rows=rows.filter(r=>ids.has(r.id))}else rows=[]
   }
   if(version!==this.version)return;this.all=rows;this.filter()
  }catch(e){if(version===this.version){this.all=[];this.setData({error:errorText(e),rows:[],total:0})}}finally{if(version===this.version)this.setData({loading:false})}
 },
 filter(){const q=this.data.q.trim().toLowerCase();let rows=this.all.filter(p=>!q||p.search.indexOf(q)>=0);if(!q&&this.data.tab===0&&this.data.scopeIndex===0&&this.data.sortIndex===0)rows=rows.slice().sort((a,b)=>Number(a.limited)-Number(b.limited)||Number(b.upcoming)-Number(a.upcoming));this.setData({rows:rows.slice(0,this.data.limit),total:rows.length})},
 search(e:WechatMiniprogram.Input){this.setData({q:e.detail.value,limit:24});this.filter()},toggleSearch(){this.setData({showSearch:!this.data.showSearch})},
 selectTab(e:WechatMiniprogram.TouchEvent){this.setData({tab:Number(e.currentTarget.dataset.index),scopeIndex:0,eventIndex:0,q:'',limit:24});void this.load()},
 scope(e:WechatMiniprogram.PickerChange){this.setData({scopeIndex:Number(e.detail.value),eventIndex:0,limit:24});void this.load()},event(e:WechatMiniprogram.PickerChange){this.setData({eventIndex:Number(e.detail.value),limit:24});void this.load()},
 sort(e:WechatMiniprogram.PickerChange){this.setData({sortIndex:Number(e.detail.value),limit:24});void this.load()},more(){this.setData({limit:this.data.limit+24});this.filter()},
 open(e:WechatMiniprogram.TouchEvent){if(e.currentTarget.dataset.id)wx.navigateTo({url:'/pages/entry/entry?kind=person&id='+encodeURIComponent(e.currentTarget.dataset.id)})},
 animeSettings(){wx.navigateTo({url:'/pages/personal/personal?kind=anime'})},
})
