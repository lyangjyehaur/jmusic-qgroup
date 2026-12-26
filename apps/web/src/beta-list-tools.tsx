import { useQuery } from '@tanstack/react-query';
import { Radio } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';
import { Link } from './router';
import { betaActivities } from './beta-navigation';

// Only the live directory loads covers. Share its scoped room count without
// requesting another session, administrative permissions or image data.
export function ListLiveLink({viewer}:{viewer:Viewer}){
  const live=useQuery({queryKey:['private',viewer.scope,'live'],enabled:viewer.authenticated,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/live',{signal}),
    staleTime:30000,refetchInterval:60000,retry:false});
  const count=live.isSuccess?live.data.items.length:0;
  return <Link className="quiet beta-live-link" state={{betaFrom:betaActivities}} to="/beta/live"
    aria-label="直播" title={count?count+' 個直播間開播中':'直播'} data-live={count>0||undefined}>
    <Radio className="icon" aria-hidden/><span>直播</span>{count>0&&<b>{count}</b>}
  </Link>;
}
