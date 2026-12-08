import './kimi/people.css';
import './kimi/generated/people.css';
import './kimi/generated/music.css';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Music2, Search, UsersRound } from 'lucide-react';
import { ActionLink } from './action-link';
import { PageHeader, TabNavigation } from './kimi-ui';
import { EmbeddedPageContext } from './shared';
import { uiText } from './language';
export function KimiMusicFrame({tab,children}:{tab:string;children:ReactNode}){
 const navigate=useNavigate(),location=useLocation();
 return <div className="kimi page my-music-page"><PageHeader title="我的成分" description="最多 5 個領域、15 個細分，合計 20 個" back={<Link className="back-link" aria-label="音樂詞庫" to={'/music'+location.search}><ArrowLeft size={18}/><span>音樂詞庫</span></Link>} actions={<ActionLink to="/music" startIcon={<Search size={16}/>}>探索詞條</ActionLink>}/><TabNavigation label="我的成分功能" value={tab} onChange={value=>navigate(value==='profile'?'/me/music/details':value==='terms'?'/me/music/entries':value==='share'?'/me/music/share':'/me/music')} items={[{value:'edit',label:uiText('成分編輯')},{value:'profile',label:uiText('成分資料')},{value:'terms',label:uiText('我的詞條')},{value:'share',label:uiText('分享圖片')}].map(item=>({...item,to:item.value==='profile'?'/me/music/details':item.value==='terms'?'/me/music/entries':item.value==='share'?'/me/music/share':'/me/music'}))}/><EmbeddedPageContext.Provider value><section className="music-settings-panel">{children}</section></EmbeddedPageContext.Provider></div>;
}
export function KimiPeopleFrame({tab,children}:{tab:string;children:ReactNode}){
 const navigate=useNavigate(),location=useLocation(),[params,setParams]=useSearchParams();
 function destination(value:string){
  if(value==='anime')return '/people/anime';
  if(value==='circles')return '/people/circles';
  if(value==='partners')return '/people/shouts';
  const next=new URLSearchParams(location.pathname==='/people'?params:undefined);
  if(value==='search')next.set('tab','search');else next.delete('tab');
  return '/people'+(next.size?'?'+next:'');
 }
 function change(value:string){
  if(value==='anime')navigate('/people/anime');
  else if(value==='circles')navigate('/people/circles');
  else if(value==='partners')navigate('/people/shouts');
  else if(location.pathname==='/people'){
   const next=new URLSearchParams(params);
   if(value==='search')next.set('tab','search');else next.delete('tab');
   setParams(next);
  }else navigate(value==='search'?'/people?tab=search':'/people');
 }
 return <div className="kimi page people-page">
  <PageHeader inlineActions title="同好" actions={<ActionLink to="/me/music" startIcon={<Music2 size={16}/>}>編輯我的成分</ActionLink>}/>
  <TabNavigation label="同好功能" value={tab} onChange={change} items={[{value:'recommend',label:uiText('同好推薦')},{value:'anime',label:uiText('番劇同好')},{value:'search',label:uiText('查詢／比較')},{value:'circles',label:uiText('同好圈子')},{value:'partners',label:uiText('找搭子')}].map(item=>({...item,to:destination(item.value)}))}/>
  <EmbeddedPageContext.Provider value><section className="people-settings-panel">{children}</section></EmbeddedPageContext.Provider>
  <div className="people-tools"><ActionLink variant="ghost" to="/tools/room-lab" startIcon={<UsersRound size={16}/>}>自由分房</ActionLink></div>
 </div>;
}
