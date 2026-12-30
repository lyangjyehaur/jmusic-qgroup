import { useState } from 'react';
import type { Viewer } from '@qgroup/contracts';
import { activityDisplayTimeParts } from './activity-summary';
import { useBetaActivityFeed } from './beta-activity-feed';
import { BetaButton } from './beta-ui';

export function PlaylistSources({viewer,current,value,choose,disabled}:{
  viewer:Viewer;current:string;value:string;choose:(id:string)=>void;disabled:boolean;
}) {
  const feed=useBetaActivityFeed(viewer,1,'','all');
  const [limit,setLimit]=useState(5);
  const events=feed.data?.pages.flatMap(page=>page.events).filter(event=>event.id!==current&&event.phase!=='draft')??[];
  const recent=[...new Map(events.map(event=>[event.id,event])).values()];
  return <div className="task-person-list" role="group" aria-label="從我的活動複製">
    {recent.slice(0,limit).map(event=><BetaButton variant="plain" key={event.id} disabled={disabled}
      aria-pressed={event.id===value} onClick={()=>choose(event.id)}>
      <span>{event.title}<small>{activityDisplayTimeParts(event,'compact').date}{event.location&&' · '+event.location}</small></span>
    </BetaButton>)}
    {recent.length>limit&&<BetaButton variant="quiet" onClick={()=>setLimit(n=>n+5)}>查看更多活動</BetaButton>}
    {feed.isError?<BetaButton variant="quiet" onClick={()=>void (feed.isFetchNextPageError?feed.fetchNextPage():feed.refetch())}>重新讀取活動</BetaButton>:
      !recent.length&&<p role="status">{feed.isPending||feed.hasNextPage?'正在讀取活動…':'沒有其他活動，可貼上來源活動連結。'}</p>}
  </div>;
}
