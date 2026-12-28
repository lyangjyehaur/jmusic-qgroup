import {useBetaListPosition} from './beta-list-navigation';
import {ChevronDown,ChevronRight,UsersRound} from 'lucide-react';
import type {z} from 'zod';
import {activityListStatus,type ListedActivity} from '@qgroup/contracts';
import {activityDisplayTimeParts} from './activity-summary';
import {Avatar} from './beta-avatar';
import {BetaButton} from './beta-ui';
import {useConnectionRoster} from './beta-event-connections';
import {betaMe} from './beta-personal-navigation';
import type {Member} from './member-access';
import {Link,useLocation,useSearchParams} from './router';

type Entry=z.infer<typeof ListedActivity>;
const source={betaFrom:betaMe};

function PastCompany({roster,all,toggle}:{roster:ReturnType<typeof useConnectionRoster>;all:boolean;toggle:()=>void}){
  const location=useLocation();
  if(roster.isError)return <BetaButton variant="quiet" onClick={()=>void roster.refetch()}>重新讀取同場名單</BetaButton>;
  if(!roster.isSuccess||!roster.isFetchedAfterMount)return <p role="status">正在讀取同場名單…</p>;
  const participants=roster.data.participants.filter(p=>p.status==='confirmed'&&p.attendance!=='absent'&&!p.participationNeedsReview&&!p.accessState);
  if(!participants.some(p=>p.isMe))return <p>這場沒有可查看的同場紀錄。</p>;
  const peers=participants.filter(p=>!p.isMe&&p.connection?.shared.length);
  if(!peers.length)return <p>沒有公開共同喜好的同場成員。</p>;
  return <div className="past-company">
    {peers.slice(0,all?peers.length:4).map(p=><Link key={p.id} to={'/beta/people/'+encodeURIComponent(p.connection!.profileId)}
      state={{betaFrom:location.pathname+location.search}}>
      <Avatar name={p.name} url={p.avatarUrl} size={31}/><span><b>{p.name}</b><small>{p.connection!.shared.join(' · ')}</small></span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>)}
    {peers.length>4&&<BetaButton variant="quiet" aria-expanded={all} onClick={toggle}>
      {all?'收起同好':'全部 '+peers.length+' 位同好'}
    </BetaButton>}
  </div>;
}

export function PersonalHistory({viewer,events,ready,requested,total,retry}:{
  viewer:Member;events:Entry[];ready:boolean;requested:number;total?:number;retry?:()=>void;
}){
  const [params,setParams]=useSearchParams(),location=useLocation();
  const past=events.filter(event=>event.myRegistration==='confirmed'&&event.phase!=='cancelled'&&event.phase!=='draft'&&
    (event.estimatedOver||event.phase==='ended')&&activityListStatus(event)!=='unformed')
    .sort((a,b)=>Date.parse(b.startsAt)-Date.parse(a.startsAt));
  const count=total??past.length,limit=Math.min(count,requested);
  const visible=past.slice(0,limit);
  const expanded=visible.find(e=>e.visibility==='public'&&e.id===params.get('company'));
  const roster=useConnectionRoster(viewer,expanded?.id??'');
  // The focused peer is absent until the fresh, authorized roster arrives.
  useBetaListPosition(ready&&(!expanded||roster.isFetchedAfterMount||roster.isError),viewer.scope,true);
  const all=params.get('peers')==='all';
  function change(key:string,value:string){
    const next=new URLSearchParams(params);
    if(value)next.set(key,value);else next.delete(key);
    if(key==='past'&&!value)next.delete('company');
    if(key==='company'||!next.has('company'))next.delete('peers');
    setParams(next,{replace:true,state:location.state,preventScrollReset:true});
  }
  const records=<Link className="quiet my-records" to="/beta/me/participation" state={source}>我的參加紀錄<ChevronRight className="icon" aria-hidden/></Link>;
  if(!past.length)return ready?<div className="sheet personal-history">{records}</div>:null;
  return <section className="sheet personal-history" aria-label="活動足跡">
    <div className="row"><h2>活動足跡</h2><small>過往報名 · {count} 場</small></div>
    {visible.map(event=>{
      const open=params.get('company')===event.id;
      const date=activityDisplayTimeParts(event,'compact').date;
      return <div key={event.id} className="past-entry">
        <div className="row">
          <Link to={'/beta/activities/'+encodeURIComponent(event.id)} state={source}>
            <span><small>{date}</small><b>{event.title}</b></span><ChevronRight className="icon" aria-hidden/>
          </Link>
          {event.visibility==='public'&&<BetaButton variant="quiet" aria-expanded={open} aria-label={event.title+'的同場同好'}
            onClick={()=>change('company',open?'':event.id)}><UsersRound className="icon"/>同好<ChevronDown className="icon"/></BetaButton>}
        </div>
        {open&&event.visibility==='public'&&<PastCompany roster={roster} all={all} toggle={()=>change('peers',all?'':'all')}/>}
      </div>;
    })}
    {retry?<BetaButton className="past-more" variant="quiet" onClick={retry}>重新讀取過往報名</BetaButton>:
      !ready?<p role="status">正在讀取過往報名…</p>:count>3&&<BetaButton className="past-more" variant="quiet" onClick={()=>change('past',limit<count?String(limit+10):'')}>
      {limit<count?'查看更多活動':'收起活動'}
    </BetaButton>}
    {records}
  </section>;
}
