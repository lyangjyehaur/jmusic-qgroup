import './kimi/generated/activity.css';
import { useContext, useRef } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Dialog, Heading } from 'yahha-ui';
import { ActivityDetail } from './activity-detail';
import { ActivityActionContext } from './activity-action-context';
import { uiText } from './language';
import { activityLifecycleTitle } from './activity-lifecycle-entry';
import { useSession } from './shared';
import { ActivityOperationReturnContext, activityOperationReturn } from './activity-operation-link';
import { InactivePageContext } from './inactive-page';
import { arrangementShortcut, arrangementShortcuts } from './activity-arrangement-shortcuts';

const titles: Record<string, string> = {
  signup: uiText('新增報名'), registration: uiText('管理報名'),
  share: uiText('分享活動'), conditions: uiText('安排版本與確認'),
  arrangements: uiText('編輯活動安排'), lifecycle: uiText('管理活動狀態'),
  attendance: uiText('現場出席'), delegation: uiText('管理分工'),
  invitations: uiText('補報名邀請'), claims: uiText('代報認領'),
  rooms: uiText('分配包間'), 'rooms/history': uiText('預分安排歷史'),
  settlement: uiText('逐人結算'), 'settlement/edit': uiText('編輯結算'),
  'settlement/images': uiText('結算圖片'), finance: uiText('收付款帳本'),
  history: uiText('活動歷史'), 'bot-deliveries': uiText('群通知紀錄'),
};

/** Keep the activity mounted while its existing URL-addressable operations open. */
export function ActivityWorkspace() {
  const { id = '' } = useParams(), location = useLocation(), navigate = useNavigate();
  const viewer = useSession().data;
  const inactive = useContext(InactivePageContext);
  const base = '/activities/' + encodeURIComponent(id);
  const action = location.pathname.slice(base.length + 1);
  const inline = action === 'settlement' || action === 'finance';
  const open = !inline && Object.hasOwn(titles, action);
  const editField=action==='arrangements'?arrangementShortcut(new URLSearchParams(location.search).get('edit')):null;
  const musicEpoch = viewer?.authenticated ? viewer.musicEpoch : null;
  const savedReturn = activityOperationReturn(location.state?.activityOperationReturn, base, viewer?.scope, musicEpoch);
  const overview = useRef({ base, scope: viewer?.scope, musicEpoch, path: savedReturn ?? base });
  const visitedOverview = useRef<string | null>(null);
  if (overview.current.base !== base || overview.current.scope !== viewer?.scope || overview.current.musicEpoch !== musicEpoch) {
    overview.current = { base, scope: viewer?.scope, musicEpoch, path: savedReturn ?? base };
    visitedOverview.current = null;
  }
  if (!open && location.pathname === base) overview.current.path = base + location.search + location.hash;
  if (!open) visitedOverview.current = id;
  return <ActivityOperationReturnContext.Provider value={viewer ? { base, path: savedReturn ?? overview.current.path, scope: viewer.scope, musicEpoch } : null}>
    {(!open || visitedOverview.current === id) && <InactivePageContext.Provider value={inactive || open}><div className="activity-workspace-base" aria-hidden={open || undefined} inert={open || undefined}><ActivityDetail activeTab={inline?'settlement':undefined} panel={inline?<ActivityActionContext.Provider value={true}><Heading level={2}>{titles[action]}</Heading><Outlet/></ActivityActionContext.Provider>:undefined}/></div></InactivePageContext.Provider>}
    <ActivityActionContext.Provider value={true}>
      <Dialog open={open} title={editField?arrangementShortcuts[editField].title:action==='lifecycle'?activityLifecycleTitle(new URLSearchParams(location.search).get('preset'),new URLSearchParams(location.search).get('next')):titles[action] ?? uiText('活動操作')} closeLabel="返回活動"
        className="activity-action-dialog kimi yj-dialog yj-dialog-wide" disablePointerDismissal
        onOpenChange={next => { if (!next) void navigate(savedReturn ?? overview.current.path, { replace: true }); }}>
        {open && <Outlet />}
      </Dialog>
    </ActivityActionContext.Provider>
  </ActivityOperationReturnContext.Provider>;
}
