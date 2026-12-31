import type { ReactNode } from 'react';
import { Disc3,MonitorPlay,Radio } from 'lucide-react';
import { BetaShell } from './beta-shell';
import { betaMyMusic,betaMyAnime } from './beta-personal-navigation';
import { InterestConnections } from './beta-interest-connections';
import { Link,useLocation,useSearchParams } from './router';
import { useSession } from './shared';
import { BetaSelect } from './beta-fields';
import './beta-community.css';

const categories={
  music:{legacy:'/music',mine:betaMyMusic,action:'我的成分',Icon:Disc3},
  anime:{legacy:'/anime',mine:betaMyAnime,action:'我的番劇',Icon:MonitorPlay},
};
export function InterestShell({topic,children,nav}:{topic:keyof typeof categories;children:ReactNode;nav?:ReactNode}){
  const {legacy,mine,action,Icon}=categories[topic];
  const {data}=useSession(),location=useLocation();
  return <BetaShell legacyInMenu={!!data?.authenticated} legacy={legacy} categoryAction={<Link className="quiet" to={mine}
    state={{betaFrom:location.pathname+location.search+location.hash}}><Icon className="icon"/>{action}</Link>}>
    {nav}
    {data?.authenticated&&!location.search&&<InterestConnections viewer={data} topic={topic}/>}
    {children}
  </BetaShell>;
}

const sections=[['','發現'],['rank','排行'],['community','社群']] as const;
export function MusicSections({active}:{active:string}){
  const location=useLocation();
  return <nav className="community-nav" aria-label="音樂功能">
    {sections.map(([id,label])=><Link key={id} aria-current={id===active?'page':undefined}
      state={location.state} to={'/beta/interests/music'+(id?'?section='+id:'')}>{label}</Link>)}
    <Link to="/beta/live" state={{betaFrom:location.pathname+location.search}}><Radio className="icon"/>直播</Link>
  </nav>;
}

export function useInterestFilter<T>(items:T[],key:string,label:string,read:(entry:T)=>string){
  const [params,set]=useSearchParams(),location=useLocation();
  const values=[...new Set(items.map(read).filter(Boolean))].sort().reverse();
  const requested=params.get(key)??'',value=values.includes(requested)?requested:'';
  return {rows:value?items.filter(item=>read(item)===value):items,
    control:values.length>1?<BetaSelect label={label} disabled={false} value={value}
      options={[['','全部'+label],...values.map(v=>[v,v] as const)]} onChange={v=>{
        const next=new URLSearchParams(params);
        if(v)next.set(key,v);else next.delete(key);
        next.delete('take');set(next,{state:location.state,replace:true,preventScrollReset:true});
      }}/>:null};
}
