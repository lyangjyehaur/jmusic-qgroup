import {useState} from 'react';
import {CalendarPlus, ChevronRight} from 'lucide-react';
import type {Viewer} from '@qgroup/contracts';
import {activityDisplayTimeParts} from './activity-summary';
import {useBetaActivityFeed} from './beta-activity-feed';
import {useBetaListPosition} from './beta-list-navigation';
import {BetaDialog} from './beta-dialog';
import {betaActivities} from './beta-navigation';
import {BetaButton} from './beta-ui';
import {Link,useLocation} from './router';

export const repeatActivityPath=(id:string)=>betaActivities+'/new?'+new URLSearchParams({copyFrom:id});

export function RepeatActivity({viewer}:{viewer:Viewer}){
  const [open,setOpen]=useState(false);
  useBetaListPosition(true,viewer.scope);
  return <>
    <BetaButton id="repeat-source" variant="quiet" onClick={()=>setOpen(true)} aria-haspopup="dialog">
      <CalendarPlus className="icon" aria-hidden/>再辦一次
    </BetaButton>
    {open&&<BetaDialog title="從我發起的活動選擇" closeLabel="關閉活動選擇" onClose={()=>setOpen(false)}>
      <Sources viewer={viewer} close={()=>setOpen(false)}/>
    </BetaDialog>}
  </>;
}

function Sources({viewer,close}:{viewer:Viewer;close:()=>void}){
  const location=useLocation();
  const feed=useBetaActivityFeed(viewer,2,'','all');
  const [limit,setLimit]=useState(8);
  const events=feed.data?.pages.flatMap(page=>page.events).filter(event=>event.isOrganizer&&event.phase!=='draft')??[];
  return <div className="repeat-sources">
    {events.slice(0,limit).map(event=><Link className="row" key={event.id} to={repeatActivityPath(event.id)}
      state={{betaFrom:location.pathname+location.search}} onClick={close} data-return-focus="repeat-source">
      <span><strong>{event.title}</strong><small>{activityDisplayTimeParts(event,'compact').date}{event.location&&' · '+event.location}</small></span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>)}
    {events.length>limit&&<BetaButton variant="quiet" onClick={()=>setLimit(n=>n+8)}>查看更多活動</BetaButton>}
    {feed.isError?<BetaButton variant="quiet" onClick={()=>void (feed.isFetchNextPageError?feed.fetchNextPage():feed.refetch())}>重新讀取活動</BetaButton>:
      feed.isPending||feed.hasNextPage?<p role="status">正在讀取活動…</p>:
      !events.length&&<p role="status">尚無自己發起的活動可沿用。</p>}
  </div>;
}
