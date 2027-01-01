import { request, session } from '../../utils/request'
import { ActivityPage, ActivityVM, AnimeEntry, MusicEntry, Todo } from '../../utils/models'
import { MyAnime, MusicProfile, MySongs } from '../../utils/personal'
import { activityVM, errorText, initial } from '../../utils/presentation'
import { groupAccessMessage } from '../../utils/group-access'
import { homeTodos } from '../../utils/todos'
Page({
 data:{nicknameInitial:'?',nickname:'未登录',member:false,loading:false,error:'',accessMessage:'',boardRequired:false,boardName:'',agenda:[] as ActivityVM[],unread:0,todos:[] as ReturnType<typeof homeTodos>,musicSummary:'',animeSummary:'',songSummary:''},version:0,
 onShow(){if(typeof this.getTabBar==='function')this.getTabBar()?.setData({selected:3});void this.load()},
 onUnload(){this.version++},onPullDownRefresh(){void this.load().finally(()=>wx.stopPullDownRefresh())},retry(){void this.load()},
 async load(){
  const version=++this.version;this.setData({loading:true,error:''})
  try{
   const viewer=await session(true);if(version!==this.version)return
   const accessMessage=groupAccessMessage(viewer)
   this.setData({accessMessage,boardRequired:!!viewer.boardRequired,boardName:viewer.boardName||'',member:viewer.authenticated,nickname:viewer.nickname||'未登录',nicknameInitial:initial(viewer.nickname||'未登录'),agenda:[],unread:0,todos:[],musicSummary:'',animeSummary:'',songSummary:''})
   if(accessMessage)return
   if(viewer.authenticated){
    const results=await Promise.allSettled([
     request<ActivityPage>({url:'/api/v2/me/activities',query:{page:1,view:'home',cards:'1'}}),
     request<{unreadCount:number}>({url:'/api/v2/me/notifications/count'}),
     request<{todos:Todo[]}>({url:'/api/v2/me/todos'}),
     request<MusicProfile|null>({url:'/api/v2/me/music'}),request<{entries:MusicEntry[]}>({url:'/api/v2/music/catalog'}),
     request<MyAnime>({url:'/api/v2/me/anime'}),request<{entries:AnimeEntry[]}>({url:'/api/v2/anime',query:{excludeRemoved:'1'}}),
     request<MySongs>({url:'/api/v2/me/songs'}),
    ])
    if(version!==this.version)return
    const [activities,inbox,todos,music,catalog,anime,shows,songs]=results
    const agenda=activities.status==='fulfilled'?(activities.value.agenda||activities.value.events.filter(e=>!!e.myRegistration&&!e.estimatedOver&&!e.archived)).slice(0,4).map(activityVM):[]
    this.setData({agenda})
    if(inbox.status==='fulfilled')this.setData({unread:inbox.value.unreadCount})
    if(todos.status==='fulfilled')this.setData({todos:homeTodos(todos.value.todos,agenda)})
    if(music.status==='fulfilled'&&catalog.status==='fulfilled'){
     const names=new Map(catalog.value.entries.map(e=>[e.id,e.name])),selections=music.value?.selections||[]
     this.setData({musicSummary:selections.length?selections.slice().sort((a,b)=>b.level-a.level).slice(0,3).map(s=>names.get(s.entryId)||'已保存词条').join(' · '):'尚未选择音乐喜好'})
    }
    if(anime.status==='fulfilled'&&shows.status==='fulfilled'){
     const names=new Map(shows.value.entries.map(e=>[e.id,e.title])),preferences=anime.value.preferences
     const watching=preferences.filter(p=>p.status==='watching')
     this.setData({animeSummary:watching.length?'在看 · '+watching.slice(0,2).map(p=>names.get(p.entryId)||'已保存番剧').join(' · '):preferences.length?preferences.length+' 部已标记':'尚未标记番剧'})
    }
    if(songs.status==='fulfilled')this.setData({songSummary:songs.value.songs.length?'会唱 '+songs.value.songs.filter(s=>s.level==='yes').length+' 首 · 部分会唱 '+songs.value.songs.filter(s=>s.level==='partial').length+' 首':'尚未添加歌曲'})
    const failure=results.find(r=>r.status==='rejected');if(failure?.status==='rejected')this.setData({error:errorText(failure.reason)})
   }
  }catch(e){if(version===this.version)this.setData({error:errorText(e),member:false,nickname:'未登录',nicknameInitial:'未',agenda:[],unread:0,todos:[],musicSummary:'',animeSummary:'',songSummary:''})}
  finally{if(version===this.version)this.setData({loading:false})}
 },
 open(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/activity/activity?id='+encodeURIComponent(e.currentTarget.dataset.id)})},
 library(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/library/library?kind='+e.currentTarget.dataset.kind})},
 tasks(e:WechatMiniprogram.TouchEvent){wx.navigateTo({url:'/pages/inbox/inbox?tab=2&eventId='+encodeURIComponent(e.currentTarget.dataset.id||'')})},
 activities(e:WechatMiniprogram.TouchEvent){wx.setStorageSync('qgroup:mini:activity-tab',Number(e.currentTarget.dataset.tab));wx.switchTab({url:'/pages/index/index'})},
 inbox(){wx.navigateTo({url:'/pages/inbox/inbox'})},settings(){wx.navigateTo({url:'/pages/settings/settings'})},goLogin(){wx.navigateTo({url:this.data.boardRequired?'/pages/boards/boards':'/pages/login/login'})},boards(){wx.navigateTo({url:'/pages/boards/boards'})},drafts(){wx.navigateTo({url:'/pages/drafts/drafts'})},
})
