import {useQuery} from '@tanstack/react-query';
import {ParticipationQuery} from '@qgroup/contracts';
import {ChevronRight} from 'lucide-react';
import {activityCategoryLabel} from './activity-categories';
import {activityDisplayDate} from './activity-summary';
import {BetaSelect} from './beta-fields';
import {useBetaListPosition} from './beta-list-navigation';
import {BetaPersonalPage} from './beta-personal-page';
import {BetaButton} from './beta-ui';
import {scopedHttp} from './http';
import {uiText} from './language';
import type {Member} from './member-access';
import {Link,useLocation,useSearchParams} from './router';
import {Failure,LoadingNotice} from './shared';
import './beta-participation-records.css';

export default function ParticipationRecords(){
  const {search}=useLocation();
  return <BetaPersonalPage title="我的參加紀錄" legacy={'/me/participation'+search}>
    {viewer=><Records viewer={viewer}/>}
  </BetaPersonalPage>;
}

function periodLabel(value:string){
  if(value==='all')return uiText('全部期間');
  const [year,month]=value.split('-');
  return year+uiText(' 年')+(month?' '+Number(month)+uiText(' 月'):'');
}

function Records({viewer}:{viewer:Member}){
  const [params,setParams]=useSearchParams(),location=useLocation();
  const query=ParticipationQuery.safeParse({period:params.get('period')??'all',category:params.get('category')??'all',page:params.get('page')??1}).data;
  const records=useQuery({queryKey:['private',viewer.scope,'my-participation',query],enabled:!!query,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/participation',{query:query!,signal}),
    staleTime:60000,refetchInterval:60000});
  useBetaListPosition(records.isSuccess,viewer.scope);
  function change(key:string,value:string){
    const next=query?new URLSearchParams(params):new URLSearchParams();
    next.delete('page');
    if(value==='all'||key==='page'&&value==='1')next.delete(key);
    else next.set(key,value);
    setParams(next,{replace:true,state:location.state});
  }
  const data=records.data;
  const periods=[...new Set(['all',query?.period??'all',...data?.periods??[]])];
  const categories=[...new Set(['all',...data?.categories??[],query?.category??'all'])];
  return <div className="beta-records">
    <div className="record-filters">
      <BetaSelect label="期間" value={query?.period??'all'} options={periods.map(p=>[p,periodLabel(p)])} disabled={false} onChange={v=>change('period',v)}/>
      <BetaSelect label="活動類型" value={query?.category??'all'} options={categories.map(c=>[c,c==='all'?uiText('全部類型'):activityCategoryLabel(c)])} disabled={false} onChange={v=>change('category',v)}/>
    </div>
    {!query?<p role="alert">篩選條件無效。<BetaButton variant="quiet" onClick={()=>change('period','all')}>重設篩選</BetaButton></p>:
      records.isPending?<LoadingNotice>正在讀取參加紀錄…</LoadingNotice>:records.error?<Failure error={records.error} retry={()=>void records.refetch()}/>:null}
    {data&&<>
      <div className="row record-count"><strong>參加 {data.count} 次</strong>
        {data.lastParticipatedAt&&<small>最近一次 · {activityDisplayDate(data.lastParticipatedAt,data.timezone)}</small>}</div>
      {data.records.length?<section aria-label="參加紀錄" className="sheet personal-list">
        {data.records.map(event=><Link className="personal-row" key={event.id} to={'/beta/activities/'+encodeURIComponent(event.id)} state={{betaFrom:location.pathname+location.search}}>
          <div className="personal-copy"><small>{activityDisplayDate(event.startsAt,event.timezone)} · {activityCategoryLabel(event.category)}</small>
            <strong>{event.title}</strong>
            <small>{event.estimatedOver?'已過預定時間':'已結束'}{event.archived&&' · 已歸檔'}{event.visibility==='invitation'&&' · 私人活動'}</small>
          </div><ChevronRight className="icon" aria-hidden/>
        </Link>)}
      </section>:<p className="sheet personal-empty">{data.page>1?'這一頁沒有紀錄。':'這個期間沒有符合條件的參加紀錄。'}</p>}
      {(data.page>1||data.hasMore)&&<div className="row">
        <BetaButton variant="secondary" disabled={data.page===1} onClick={()=>change('page',String(data.page-1))}>上一頁</BetaButton>
        <small>第 {data.page} 頁</small>
        <BetaButton variant="secondary" disabled={!data.hasMore} onClick={()=>change('page',String(data.page+1))}>下一頁</BetaButton>
      </div>}
    </>}
  </div>;
}
