import './kimi/generated/activity.css';
import { ActivityLink as Link } from './activity-operation-link';
import { Disclosure } from './kimi-ui';
import { useQuery } from '@tanstack/react-query';
import { Text } from 'yahha-ui';
import type { ActivityView } from '@qgroup/contracts';
import type { Member } from './member-access';
import { scopedHttp } from './http';
import { Failure } from './shared';
import { activityDisplayDate } from './activity-summary';

/** Reuse the existing scoped reads; viewing status never performs a management action. */
export function ActivityDetailStatus({event,viewer}:{event:ActivityView;viewer:Member}) {
  const base='/activities/'+encodeURIComponent(event.id);
  const caps=event.capabilities;
  const lifecycle=useQuery({queryKey:['private',viewer.scope,'activity-lifecycle',event.id],queryFn:()=>scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/lifecycle',{params:{id:event.id}}),enabled:!caps});
  const delegation=useQuery({queryKey:['private',viewer.scope,'activity-delegation',event.id],queryFn:()=>scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/delegation',{params:{id:event.id}}),enabled:!caps});
  const roster=useQuery({queryKey:['private',viewer.scope,'activity-roster',event.id],queryFn:()=>scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/roster',{params:{id:event.id}})});
  const pending=roster.data?.participants.filter(person=>person.confirmationState==='pending').length??0;
  const declined=roster.data?.participants.filter(person=>person.confirmationState==='declined').length??0;
  const ownerName=caps?.ownerName??delegation.data?.ownerName;
  const settlerName=caps?caps.settlerName:delegation.data?.roles.find(role=>role.permissions.includes('settlement'))?.name;
  const state=caps?.lifecycle??lifecycle.data;
  const collaborators=caps?.collaborators??delegation.data?.roles.map(role=>role.name)??[];
  return <div className="activity-detail-status">
    {!caps&&delegation.error?<Failure error={delegation.error} retry={()=>void delegation.refetch()}/>:ownerName&&<Text>發起者：{ownerName}{settlerName?' · 結算人：'+settlerName:''}</Text>}
    {!caps&&lifecycle.error?<Failure error={lifecycle.error} retry={()=>void lifecycle.refetch()}/>:state&&<>
      {state.cancellationReason&&event.formationState!=='unformed'&&<Text className="activity-notes">取消原因：{state.cancellationReason}</Text>}
      {event.minimumParticipants>0&&!['ended','cancelled'].includes(event.lifecycle)&&<Text>成團 {event.confirmed}/{event.minimumParticipants} 人 · {state.formationState==='confirmed'?'發起者已確認成團':state.formationState==='formed'||state.actualStartedAt?'已成團':event.confirmed>=event.minimumParticipants?'已達最低人數，待發起者確認':'尚未達最低人數'}</Text>}
      {(state.actualStartedAt||state.actualEndedAt)&&<Disclosure   title={<>實際開始／結束</>}>{state.actualStartedAt&&<Text>實際開始：{activityDisplayDate(state.actualStartedAt,event.timezone)}</Text>}{state.actualEndedAt&&<Text>實際結束：{activityDisplayDate(state.actualEndedAt,event.timezone)}</Text>}</Disclosure>}
    </>}
    {(pending>0||declined>0)&&<Text>安排已變更{pending?' · '+pending+' 人待確認':''}{declined?' · '+declined+' 人暫不同意':''} <Link to={base+'/conditions'}>核對安排</Link></Text>}
    {collaborators.length>0&&<Disclosure title={<>協辦</>}><Text>{collaborators.join('、')}</Text></Disclosure>}
  </div>;
}
