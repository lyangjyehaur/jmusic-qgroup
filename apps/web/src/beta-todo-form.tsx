import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Member } from './member-access';
import type { InboxTodo } from './inbox-todo';
import { ActivityActionContext } from './activity-action-context';
import { ActivityConditionsContent } from './activity-conditions';
import { ActivityRegistrationContent } from './activity-registration';
import { LegacyLocalGuard } from './legacy-local-guard';
import { BetaButton } from './beta-ui';
import { Failure,LoadingNotice } from './shared';
import { scopedHttp } from './http';
import { Link,useLocation } from './router';
import { describeBetaTodo } from './beta-operation-navigation';
import './beta-history-roster.css';
import './beta-activity-workspace.css';

function Requests({viewer,id,close}:{viewer:Member;id:string;close:()=>void}){
  const [chosen,setChosen]=useState('');
  const registration=useQuery({queryKey:['private',viewer.scope,'activity-registration',id],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/registration',{params:{id},signal}),
    refetchOnMount:'always',refetchOnWindowFocus:false});
  if(registration.error)return <Failure error={registration.error} retry={()=>void registration.refetch()}/>;
  if(!registration.data||!registration.isFetchedAfterMount)return <LoadingNotice>正在核對退出申請…</LoadingNotice>;
  const people=registration.data.people.filter(p=>p.withdrawalRequested&&p.canDecide);
  const target=chosen||(people.length===1?people[0]!.id:'');
  if(!target)return people.length?people.map(p=><BetaButton key={p.id} variant="secondary" onClick={()=>setChosen(p.id)}>
    {registration.data.people.indexOf(p)+1}. {p.name} · 處理申請
  </BetaButton>):<p role="status">目前沒有可處理的退出申請。</p>;
  return <ActivityRegistrationContent viewer={viewer} id={id} manage stayOnComplete onDone={close} requestPerson={target}/>;
}

export default function TodoForm({viewer,item,close}:{viewer:Member;item:InboxTodo;close:()=>void}){
  const location=useLocation();
  return <div className="beta-party-page"><section className="beta-activity-roster">
    <h3>{item.title}</h3>
    <ActivityActionContext.Provider value={true}><LegacyLocalGuard>
      {item.kind==='conditions'?<ActivityConditionsContent viewer={viewer} id={item.eventId} beta currentOnly/>:
        <Requests viewer={viewer} id={item.eventId} close={close}/>}
    </LegacyLocalGuard></ActivityActionContext.Provider>
    <Link className="quiet" to={describeBetaTodo(item).to} state={{betaFrom:location.pathname+location.search}}>查看完整資料</Link>
  </section></div>;
}
