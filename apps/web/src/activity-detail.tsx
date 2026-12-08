import './kimi/generated/activity.css';
import { ActivityLink as Link } from './activity-operation-link';
import { Ellipsis, Share2 } from 'lucide-react';
import { Disclosure } from './kimi-ui';
import { ActivityPlaylistSection } from './activity-playlist-loader';
import { activityCategoryLabel } from './activity-categories';
import { uiText } from './language';
import { useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Surface, Text } from 'yahha-ui';
import { scopedHttp } from './http';
import { Failure, InfoNotice, LoadingNotice, useSession } from './shared';
import { ActivityRoomOverviewSection } from './activity-room-overview';
import { ActivityParticipants } from './activity-roster';
import { ActivityManagement } from './activity-management';
import { ActivityLocation } from './activity-sharing';
import { activityDisplayDate, activityDisplayTimeRange } from './activity-summary';
import { ActionLink } from './action-link';
import { ActivityParticipation } from './activity-participation';
import { ActivityDetailStatus } from './activity-detail-status';
import { useActivityDetailRefresh } from './activity-detail-refresh';
import { participationReturn } from './participation-return';
import { ActivityNumbers } from './activity-numbers';
import { ArrangementShortcut, type ArrangementShortcutField } from './activity-arrangement-shortcuts';
import { InterfaceIcon } from './interface-icons';
import { Badge, PageHeader, TabNavigation, PopupMenu } from './kimi-ui';
const phaseLabel: Record<string, string> = { draft: uiText("草稿"), scheduled: uiText("即將開始"), ongoing: uiText("進行中"), ended: uiText("已結束"), cancelled: uiText("已取消") };
export function ActivityDetail({ panel, activeTab }: { panel?: ReactNode; activeTab?: string } = {}) {
  const location=useLocation(),navigate=useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const { id = '' } = useParams();
  const [search]=useSearchParams();const task=search.get('task'),participationBack=participationReturn(search.get('from'));
  const session = useSession(); const viewer = session.data;
  const query = useQuery({ queryKey: ['private', viewer?.scope, 'activity', id], queryFn: () => scopedHttp(viewer!.scope).requestContract('GET /api/v2/activities/:id', { params: { id } }), enabled:!!viewer });
  const arrangements = useQuery({ queryKey: ['private', viewer?.scope, 'activity-arrangements', id], queryFn: () => scopedHttp(viewer!.scope).requestContract('GET /api/v2/activities/:id/arrangements', { params: { id } }), enabled: !!viewer?.authenticated && !!query.data && !query.data.capabilities });
  useActivityDetailRefresh(id,viewer?.scope,location.pathname==='/activities/'+encodeURIComponent(id),!!query.data?.capabilities);
  if(task==='settlement'||task==='finance') {
    const next = new URLSearchParams(search); next.delete('task');
    return <Navigate replace to={'/activities/'+encodeURIComponent(id)+'/'+task+(next.size?'?'+next:'')+location.hash}/>;
  }
  if (session.error) return <Failure error={session.error} retry={()=>void session.refetch()}/>;
  if (query.isPending) return <LoadingNotice>正在讀取活動…</LoadingNotice>;
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()} />;
  const event = query.data, unformed = event.phase==='cancelled'&&event.formationState==='unformed';
  const base='/activities/'+encodeURIComponent(id);
  const canEdit=query.data.capabilities?.canEditArrangements??arrangements.data?.canEdit;
  const isOwner=query.data.capabilities?.isOwner??arrangements.data?.isOwner;
  const shortcut=(field:ArrangementShortcutField)=><ArrangementShortcut eventId={id} field={field} canEdit={canEdit} isOwner={isOwner}/>;
  const hasPlaylist=event.category==='约K';
  const requestedTab=activeTab??(location.hash==='#participants'?'members':['members','rooms','songs','manage'].includes(search.get('view')??'')?search.get('view')!:'overview');
  const tab=requestedTab==='songs'&&!hasPlaylist?'overview':requestedTab;
  const tabURL=(value:string)=>{const params=new URLSearchParams(search);params.delete('view');params.delete('task');if(!['overview','settlement'].includes(value))params.set('view',value);const hash=value==='members'?'#participants':location.hash==='#participants'?'':location.hash;return base+(value==='settlement'?'/settlement':'')+(params.size?'?'+params:'')+hash;};
  const relatedActions = <><Link to={'/me/music?from='+encodeURIComponent(base+location.search+location.hash)}>編輯我的成分</Link><Link to={base+'/finance'}>收付款帳本</Link>{viewer?.authenticated&&<ActivityManagement event={event} viewer={viewer} navigation advanced={tab==='manage'} manageTo={tabURL('manage')}/>}</>;
  const activityHeader=<PageHeader title={event.title} back={<div className="detail-back-row"><Link className="back" to={participationBack ?? '/activities'}>{participationBack ? '← 返回參加紀錄' : '← 所有活動'}</Link></div>} meta={<div className="status-strip"><Badge tone={unformed?'amber':event.phase==='ongoing'&&!event.estimatedOver?'blue':'neutral'}>{unformed?(event.phase==='cancelled'?'未成團 · 已取消':'未成團'):event.archived?'已歸檔':event.estimatedOver?'往期':phaseLabel[event.phase]??event.phase}</Badge><Badge>{activityCategoryLabel(event.category)}</Badge>{tab==='songs'?<span className="playlist-event-people">{event.confirmed} 人已報名{event.waiting>0?' · '+event.waiting+' 人候補':''}</span>:<><ActivityNumbers confirmed={event.confirmed} minimumParticipants={event.minimumParticipants} capacity={event.capacity} waiting={event.waiting} formationState={event.actualStartedAt?'formed':event.formationState} finished={event.estimatedOver||['ended','cancelled'].includes(event.phase)}/>{shortcut('capacity')}</>}</div>} actions={<div className="page-actions">{(event.estimatedOver||['ended','cancelled'].includes(event.phase))&&<ActionLink variant="primary" to={'/activities/new?copyFrom='+encodeURIComponent(id)}>再辦一次</ActionLink>}<ActionLink to={base+'/share'} aria-label="分享活動">{tab==='songs'?<Share2 size={17}/>:uiText('分享活動')}</ActionLink><PopupMenu className="activity-more" onOpenChange={setMoreOpen} label="更多活動操作" title={tab==='songs'?<Ellipsis size={18}/>:<>更多活動操作</>}><div className="activity-menu">{!event.estimatedOver&&!['ended','cancelled'].includes(event.phase)&&<Link to={'/activities/new?copyFrom='+encodeURIComponent(id)}>再辦一次</Link>}{moreOpen&&<><Link to={tabURL('rooms')}>分房</Link><Link to={base+'/settlement'}>結算</Link><Link to={base+'/conditions'}>安排版本與確認</Link>{relatedActions}</>}<Link to={base+'/history'}>活動歷史</Link></div></PopupMenu></div>}/>;
  const activityContext=<>
<section className="event-facts" aria-label="活動安排">
  <div><InterfaceIcon name="clock"/><span><small className="activity-fact-label">日期與時間{shortcut('time')}</small><strong className="activity-time-range">{activityDisplayTimeRange(event)}</strong></span></div>
  <div><InterfaceIcon name="location"/><span><small className="activity-fact-label">集合地點{shortcut('location')}</small><strong><ActivityLocation value={event.location}/></strong></span></div>
  {event.description&&<div><InterfaceIcon name="info"/><span><small className="activity-fact-label">注意事項{shortcut('description')}</small><p className="description activity-notes">{event.description||'未填寫'}</p></span></div>}
  {event.feePolicy&&<div className="activity-fee-policy"><InterfaceIcon name="wallet"/><span><small className="activity-fact-label">費用規則{shortcut('fee')}</small><p className="description activity-notes">{event.feePolicy||'未填寫'}</p></span></div>}
</section>
    {event.minimumParticipants>0&&event.phase==='scheduled'&&!event.estimatedOver&&!['confirmed','formed'].includes(event.formationState??'')&&<InfoNotice>{event.minimumParticipants} 人成團；開始時人數不足會自動取消。</InfoNotice>}
    {viewer&&<ActivityParticipation key={viewer.scope+':'+id} event={event} viewer={viewer}/>}
    <Disclosure className="activity-additional-arrangements" title="報名期限與其他安排">
      <dl className="side-definitions"><div><dt className="activity-fact-label">報名截止{shortcut('deadline')}</dt><dd>{activityDisplayDate(event.deadline,event.timezone)}</dd></div><div><dt className="activity-fact-label">退出期限{shortcut('withdrawal')}</dt><dd>{activityDisplayDate(event.withdrawalDeadline||event.deadline,event.timezone)}</dd></div></dl>
      {!event.description&&canEdit&&<div className="activity-fact-label">注意事項{shortcut('description')}</div>}
      {!event.feePolicy&&canEdit&&isOwner&&<div className="activity-fact-label">費用規則{shortcut('fee')}</div>}
      {event.visibility!=='public'&&<Text>僅邀請可見</Text>}
      {event.minimumParticipants>0&&<Text>成團條件：{event.minimumParticipants} 人；開始時未達門檻會自動取消。</Text>}
    </Disclosure>
</>;
  const tabItems=[{value:'overview',label:uiText('總覽')},{value:'members',label:uiText('報名名單')}];
  if(hasPlaylist)tabItems.push({value:'songs',label:uiText('歌單')});
  if(!['overview','members','songs','manage'].includes(tab))tabItems.push({value:'rooms',label:uiText('分房')},{value:'settlement',label:uiText('結算')});
  const activityTabs=<TabNavigation label="活動內容" value={tab} onChange={value=>navigate(tabURL(value))} items={tabItems.map(item=>({...item,to:tabURL(item.value)}))}/>;
  if(tab==='songs'&&!panel)return <div className="kimi page activity-detail-page playlist-workspace">
    {activityHeader}
    {activityTabs}
    <Disclosure className="playlist-event-context" title="活動資訊與報名" headingLevel={2}><div>{viewer?.authenticated&&<ActivityDetailStatus key={viewer.scope+':'+id} event={event} viewer={viewer}/>}{activityContext}</div></Disclosure>
    {task&&<InfoNotice>此入口不會自動提交報名、確認或款項操作。</InfoNotice>}
    {viewer&&<ActivityPlaylistSection eventId={id} viewer={viewer}/>}
  </div>;
  return <div className="kimi page activity-detail-page">{activityHeader}
    {viewer?.authenticated&&<ActivityDetailStatus key={viewer.scope+':'+id} event={event} viewer={viewer}/>}
    <div className="activity-overview-mount activity-core-layout"><div className="detail-primary">
    {activityContext}
    {viewer?.authenticated&&<ActivityManagement event={event} viewer={viewer}/>}
    {activityTabs}

    {panel ? <section className="activity-tab-content">{panel}</section> : <>
      {task&&<InfoNotice>已開啟對應活動；此入口不會自動提交報名、確認或款項操作。</InfoNotice>}
    {(tab==='overview'||tab==='members')&&viewer&&<ActivityParticipants key={viewer.scope} eventId={id} viewer={viewer} capabilities={event.capabilities} tools={tab==='members'}/>}
    {(tab==='overview'||tab==='rooms')&&viewer&&<ActivityRoomOverviewSection key={'rooms:'+viewer.scope} eventId={id} viewer={viewer} compact={tab==='overview'}/>}
    {tab==='songs'&&viewer&&<ActivityPlaylistSection eventId={id} viewer={viewer}/>}
    {tab==='rooms'&&!viewer?.authenticated&&<div className="page-actions"><ActionLink to={'/tools/room-lab?eventId='+encodeURIComponent(id)}>自由分房試算</ActionLink></div>}
    {tab==='manage'&&<Surface className="activity-tool-group">{viewer?.authenticated?<ActivityManagement event={event} viewer={viewer} advanced/>:<InfoNotice>目前沒有活動管理權限。</InfoNotice>}</Surface>}
    </>}</div></div></div>;
}
