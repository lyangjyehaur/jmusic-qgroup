import './kimi/generated/activity.css';
import { ActivityLink as Link, useActivityOperationState } from './activity-operation-link';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { ActivityView } from '@qgroup/contracts';
import { ActionLink } from './action-link';
import { ActivityLifecycleLink } from './activity-lifecycle-entry';
import { Button, Disclosure } from './kimi-ui';
import type { Member } from './member-access';
import { scopedHttp } from './http';
import { Failure, InfoNotice, LoadingNotice } from './shared';

/** Entry points follow the server's capabilities; opening one never writes. */
export function ActivityManagement({ event, viewer, advanced = false, navigation = false, manageTo }: { event: ActivityView; viewer: Member; advanced?: boolean; navigation?: boolean; manageTo?: string }) {
  const navigate=useNavigate();
  const base = '/activities/' + encodeURIComponent(event.id);
  const caps=event.capabilities;
  const lifecycle = useQuery({ queryKey: ['private', viewer.scope, 'activity-lifecycle', event.id], queryFn: () => scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/lifecycle', { params: { id: event.id } }), enabled: !caps });
  const arrangements = useQuery({ queryKey: ['private', viewer.scope, 'activity-arrangements', event.id], queryFn: () => scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/arrangements', { params: { id: event.id } }), enabled: !caps });
  const terminal = ['ended', 'cancelled'].includes(event.phase);
  const settlement = useQuery({ queryKey: ['private', viewer.scope, 'settlement', event.id], queryFn: () => scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/settlement', { params: { id: event.id } }), enabled: !caps && (advanced || terminal) });
  const delegation = useQuery({ queryKey: ['private', viewer.scope, 'activity-delegation', event.id], queryFn: () => scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/delegation', { params: { id: event.id } }), enabled: !caps });
  const registration = useQuery({ queryKey: ['private', viewer.scope, 'activity-registration', event.id], queryFn: () => scopedHttp(viewer.scope).requestContract('GET /api/v2/activities/:id/registration', { params: { id: event.id } }) });
  const state = caps?.lifecycle ?? lifecycle.data;
  const canEdit=caps?.canEditArrangements??arrangements.data?.canEdit;
  const canSettle=caps?.canManageSettlement??settlement.data?.can_manage;
  const hasBill=caps?.hasSettlement??!!settlement.data?.bill;
  const isOwner=caps?.isOwner??delegation.data?.isOwner,myScopes=caps?.myScopes??delegation.data?.myScopes;
  const active = !terminal && event.phase !== 'draft' && !event.archived;
  const allowed = (action: string) => state?.actions.some(item => item.action === action && !item.blockedReason);
  const rosterManager = isOwner || myScopes?.includes('roster');
  const attendanceManager = isOwner || myScopes?.includes('attendance');
  const decisions = registration.data?.people.filter(person => person.canDecide && person.withdrawalRequested) ?? [];
  const manages = !!state?.actions.length || canEdit || canSettle || !!myScopes?.length || rosterManager || attendanceManager;
  const canFinish=active&&(event.phase==='ongoing'||event.estimatedOver)&&allowed('finish');
  const canForm=active&&event.phase==='scheduled'&&!['confirmed','formed'].includes(state?.formationState??'')&&allowed('formation');
  const signupAction=state?.registrationOpen?'pause':'resume';
  const canToggleSignup=active&&allowed(signupAction);
  const showInvitations=active&&!!state&&(!!registration.data?.signupBlocker||!state.registrationOpen)&&rosterManager;
  const quick = (action: string) => base + '/lifecycle?' + new URLSearchParams({ preset: action });
  const cancelState = useActivityOperationState(quick('cancel'));
  const failures = <>{!caps && arrangements.error && <Failure error={arrangements.error} retry={() => void arrangements.refetch()}/>}{!caps && lifecycle.error && <Failure error={lifecycle.error} retry={() => void lifecycle.refetch()}/>}{terminal && !caps && settlement.error && <Failure error={settlement.error} retry={() => void settlement.refetch()}/>}</>;
  if (navigation) return <>
    {rosterManager && <Link to={base + '/registration'}>管理報名</Link>}
    {attendanceManager && <Link to={base + '/attendance'}>現場出席</Link>}
    {manages && <Link to={manageTo ?? base + '?view=manage'} aria-current={advanced ? 'page' : undefined}>活動管理</Link>}
    {!caps && delegation.error && <Failure error={delegation.error} retry={() => void delegation.refetch()}/>}
  </>;
  if (advanced) return <div className="activity-tools" aria-label="活動操作">
    {rosterManager && <section><h2>報名管理</h2><div className="activity-tool-links">
      {!showInvitations && <Link to={base + '/invitations'}>補報名邀請</Link>}
      <Link to={base + '/claims'}>代報認領</Link>
    </div></section>}
    {manages && <Disclosure title="進階管理" className="activity-advanced"><div className="activity-tool-links">
      <ActivityLifecycleLink eventId={event.id} viewer={viewer}/>
      <Link to={base + '/delegation'}>管理分工</Link>
      <Link to={base + '/rooms/history'}>預分安排歷史</Link>
      <Link to={base + '/bot-deliveries'}>群通知紀錄</Link>
    </div></Disclosure>}
    {!manages && (!caps && (delegation.isPending || lifecycle.isPending || arrangements.isPending || settlement.isPending) ? <LoadingNotice>正在確認活動管理權限…</LoadingNotice> : <InfoNotice>目前沒有活動管理權限。</InfoNotice>)}
    {registration.error && <Failure error={registration.error} retry={() => void registration.refetch()}/>}
    {!caps && settlement.error && <Failure error={settlement.error} retry={() => void settlement.refetch()}/>}
  </div>;
  const hasCommon=canEdit||terminal&&canSettle||canFinish||canForm||canToggleSignup||active&&allowed('cancel')||decisions.length>0||showInvitations;
  if (!hasCommon && (caps || !lifecycle.error && !arrangements.error && !(terminal && settlement.error))) return null;
  return <section className="activity-management-panel" aria-label="活動管理"><h2>活動管理</h2>{failures}<div className="activity-management-actions">
    {canFinish && <ActionLink variant="primary" to={base + '/lifecycle?preset=finish&next=settlement'}>結束並結算</ActionLink>}
    {terminal && canSettle && <ActionLink variant="primary" to={base + '/settlement/edit'}>{hasBill ? '修改結算' : '發布結算'}</ActionLink>}
    {canEdit && <ActionLink to={base + '/arrangements'}>編輯活動安排</ActionLink>}
    {canToggleSignup&&!state?.registrationOpen&&<ActionLink to={quick('resume')}>恢復報名</ActionLink>}
  </div>
    {(canToggleSignup&&state?.registrationOpen||canForm||active&&allowed('cancel'))&&<Disclosure title="更多管理操作" className="activity-status-actions"><div className="activity-management-actions">
      {canToggleSignup&&state?.registrationOpen&&<ActionLink to={quick('pause')}>暫停報名</ActionLink>}
      {canForm&&<ActionLink to={quick('formation')}>確認成團</ActionLink>}
      {active&&allowed('cancel')&&<Button variant="danger" onClick={()=>void navigate(quick('cancel'), { state: cancelState })}>取消活動</Button>}
    </div></Disclosure>}
    {decisions.length > 0 && <div className="activity-management-tasks"><Link to={base + '?view=members#participants'}>處理退出申請（{decisions.length}）</Link></div>}
    {showInvitations && <div className="activity-management-tasks"><ActionLink to={base + '/invitations'}>補報名邀請</ActionLink></div>}
  </section>;
}
