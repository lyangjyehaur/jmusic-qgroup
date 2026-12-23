import './kimi/generated/activity.css';
import { useQuery } from '@tanstack/react-query';
import { ActivityLink as Link } from './activity-operation-link';
import { ActivityLifecycleAction } from '@qgroup/contracts';
import type { Member } from './member-access';
import { Button } from './kimi-ui';
import { scopedHttp } from './http';
import { uiText } from './language';

import { activityLifecycleLabels } from './activity-lifecycle-labels';
export { activityLifecycleLabels } from './activity-lifecycle-labels';
export function ActivityLifecycleLink({eventId,viewer}:{eventId:string;viewer:Member}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-lifecycle',eventId],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/lifecycle', { params: { id: eventId } })});
  return query.error?<Button variant="ghost" onClick={()=>void query.refetch()}>重試讀取活動狀態權限</Button>:query.data?.actions.length?<Link to={'/activities/'+encodeURIComponent(eventId)+'/lifecycle'}>管理活動狀態</Link>:null;
}
export function activityLifecycleTitle(preset:string|null,next:string|null){
  const action=ActivityLifecycleAction.safeParse(preset);
  return action.success?(action.data==='finish'&&next==='settlement'?uiText('結束並結算'):activityLifecycleLabels[action.data]):uiText('管理活動狀態');
}
