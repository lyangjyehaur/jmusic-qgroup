import {useState} from 'react';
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

function PastCompany({viewer,id}:{viewer:Member;id:string}){
  const roster=useConnectionRoster(viewer,id);
  const [all,setAll]=useState(false);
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
    {peers.length>4&&<BetaButton variant="quiet" aria-expanded={all} onClick={()=>setAll(!all)}>
      {all?'收起同好':'全部 '+peers.length+' 位同好'}
    </BetaButton>}
  </div>;
}

export function PersonalHistory({viewer,events}:{viewer:Member;events:Entry[]}){
  const [params,setParams]=useSearchParams(),location=useLocation();
  const past=events.filter(event=>event.myRegistration==='confirmed'&&event.phase!=='cancelled'&&event.phase!=='draft'&&
    (event.estimatedOver||event.phase==='ended')&&activityListStatus(event)!=='unformed')
    .sort((a,b)=>Date.parse(b.startsAt)-Date.parse(a.startsAt));
  const limit=Math.max(3,Math.min(past.length,Number(params.get('past'))||3));
  function change(key:string,value:string){
    const next=new URLSearchParams(params);
    if(value)next.set(key,value);else next.delete(key);
    if(key==='past'&&!value)next.delete('company');
    setParams(next,{replace:true,state:location.state,preventScrollReset:true});
  }
  if(!past.length)return null;
  return <section className="sheet personal-history" aria-label="活動足跡">
    <div className="row"><h2>活動足跡</h2><small>過往報名 · {past.length} 場</small></div>
    {past.slice(0,limit).map(event=>{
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
        {open&&event.visibility==='public'&&<PastCompany key={event.id} viewer={viewer} id={event.id}/>}
      </div>;
    })}
    {past.length>3&&<BetaButton className="past-more" variant="quiet" onClick={()=>change('past',limit<past.length?String(limit+10):'')}>
      {limit<past.length?'查看更多活動':'收起活動'}
    </BetaButton>}
  </section>;
}
