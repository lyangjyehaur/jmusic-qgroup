import './kimi/generated/activity.css';
import { useQuery } from '@tanstack/react-query';
import { ActivityLink as Link } from './activity-operation-link';
import { ActivityLifecycleAction } from '@qgroup/contracts';
import type { z } from 'zod';
import type { Member } from './member-access';
import { Button } from './kimi-ui';
import { scopedHttp } from './http';
import { uiText } from './language';

type Action = z.infer<typeof ActivityLifecycleAction>;
export const activityLifecycleLabels:Record<Action,string>={pause:uiText("暫停報名"),resume:uiText("恢復報名"),formation:uiText("確認成團"),start:uiText("標記實際開始"),finish:uiText("標記實際結束"),cancel:uiText("取消活動"),archive:uiText("歸檔活動"),unarchive:uiText("取消歸檔"),remove:uiText("移除活動")};
export function ActivityLifecycleLink({eventId,viewer}:{eventId:string;viewer:Member}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-lifecycle',eventId],queryFn:()=>scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/lifecycle', { params: { id: eventId } })});
  return query.error?<Button variant="ghost" onClick={()=>void query.refetch()}>重試讀取活動狀態權限</Button>:query.data?.actions.length?<Link to={'/activities/'+encodeURIComponent(eventId)+'/lifecycle'}>管理活動狀態</Link>:null;
}
export function activityLifecycleTitle(preset:string|null,next:string|null){
  const action=ActivityLifecycleAction.safeParse(preset);
  return action.success?(action.data==='finish'&&next==='settlement'?uiText('結束並結算'):activityLifecycleLabels[action.data]):uiText('管理活動狀態');
}
