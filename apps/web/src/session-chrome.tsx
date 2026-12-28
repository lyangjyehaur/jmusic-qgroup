import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, type Location } from './router';
import { ChevronDown } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { useSession, usePageSessionQuery } from './shared';
import { announceAccountChange, observeAccountChange } from './account-session';
import { Avatar, PopupMenu } from './kimi-ui';
import { AdminEntry } from './admin-entry';
import { InboxLink } from './inbox-link';
import { authHttp, loginLink } from './auth-session';
import { Failure, LoadingNotice } from './shared';
import { errorText, uiText } from './language';
import { OnboardingReminder, OnboardingAnimeContinuation, onboardingQuery } from './onboarding-reminder';
import { MusicAccessBoundary } from './music-access';
import {useGroupPage} from './group-page-context';
import {GroupSwitcher} from './group-switcher';
import { QQReauthReminder } from './qq-profile';
import { betaLoginLink, isBetaPath, activityTask } from './beta-navigation';
import { PageLoading } from './page-loading';
const JoinLogin = lazy(() => import('./beta-auth').then(module => ({ default: module.BetaLogin })));
const GroupRestriction = lazy(() => import('./group-restriction'));
const BetaGroupRestriction = lazy(() => import('./beta-access').then(module => ({ default: module.BetaGroupRestriction })));

export const selectSessionScope = (viewer: Viewer) => viewer.scope;
export const selectShellIdentity = (viewer: Viewer) => ({
  scope: viewer.scope, authenticated: viewer.authenticated,
  nickname: viewer.authenticated ? viewer.nickname : uiText('訪客'),
  avatarUrl: viewer.authenticated ? viewer.qq.avatarUrl : undefined,
});

/** One session timer; consumers select data without creating another timer. */
export function SessionMaintenance() {
  const sessionQuery=usePageSessionQuery();
  const { data: scope } = useQuery({ ...sessionQuery, select: selectSessionScope, refetchInterval: 5000 });
  const client = useQueryClient(), previousScope = useRef<string | undefined>(undefined);
  useEffect(() => observeAccountChange(() => {
    void client.invalidateQueries({ queryKey: ['music-catalog'] });
    void client.invalidateQueries({ queryKey: ['music-trend'] });
    void client.fetchQuery({ ...sessionQuery, staleTime: 0 }).then(next => {
      client.removeQueries({ queryKey: ['private'], predicate: q => q.queryKey[1] !== next.scope });
      return client.invalidateQueries({ queryKey: ['private', next.scope] });
    }).catch(() => { /* Session boundaries display failures and keep authorization checks. */ });
  }), [client]);
  useEffect(() => {
    if (!scope) return;
    if (previousScope.current && previousScope.current !== scope) client.removeQueries({ queryKey: ['private', previousScope.current] });
    previousScope.current = scope;
  }, [scope, client]);
  return null;
}
export function GroupAccessBoundary({children}: {children: ReactNode}) {
  const sessionQuery=usePageSessionQuery();
  const session = useSession(), client = useQueryClient(), [error,setError] = useState(''), [denied,setDenied] = useState<'pending'|'unavailable'|null>(null), [busy,setBusy] = useState(false), [checkResult,setCheckResult] = useState('');
  const location = useLocation(), returnTo = location.pathname + location.search + location.hash;
  const access = session.data?.groupAccess;
  const restricted = denied !== null || !!session.data?.blocked || access?.mode === 'enforce' && !access.allowed;
  const path = location.pathname;
  const beta = isBetaPath(path);
  const recovery = /^\/(?:beta\/)?(?:login|auth|admin)(?:\/|$)/.test(path) || /^\/(?:privacy|admin)(?:\/|$)/.test(path) || path === '/me/privacy' || !session.data?.blocked&&session.data?.navigationMode==='group_isolated';
  useEffect(() => {
    const block = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail?.code !== 'GROUP_ACCESS_REQUIRED') return;
      if (event.detail.scope !== undefined && event.detail.scope !== session.data?.scope) return;
      setDenied(event.detail.status === 503 ? 'unavailable' : 'pending');
      void client.invalidateQueries({queryKey:sessionQuery.queryKey});
    };
    window.addEventListener('qgroup:panel-blocked',block);
    return () => window.removeEventListener('qgroup:panel-blocked',block);
  },[client,session.data?.scope]);
  useEffect(() => {
    // React Query preserves the data object when a successful recheck is equal.
    // A failed recheck must keep the fence; only a new successful result clears it.
    if (session.isSuccess && !session.isFetching && !session.data.blocked && (!access || access.mode !== 'enforce' || access.allowed)) setDenied(null);
  },[session.data,session.dataUpdatedAt,session.isSuccess,session.isFetching,access]);
  useEffect(() => {
    if (!restricted) return;
    const predicate = (query: {queryKey: readonly unknown[]}) => query.queryKey[0] !== 'session' && !query.queryKey.some(key => typeof key === 'string' && /^(?:qq-|admin)/.test(key));
    void client.cancelQueries({predicate}).then(()=>client.removeQueries({predicate}));
  },[restricted,client]);
  if (session.isPending) return beta ? <PageLoading message="正在確認存取資格…"/> : <LoadingNotice>正在確認存取資格…</LoadingNotice>;
  if (session.error && !recovery && !restricted) return <Failure error={session.error} retry={()=>void session.refetch()}/>;
  // Keep the task URL through QQ authorization, without mounting private activity queries.
  const task=activityTask(location);
  if (task && (restricted || !['申報付款','核對出席','現場補錄','確認安排'].includes(task)) && !session.data?.authenticated && !session.data?.blocked && !denied &&
      (!restricted || access?.state === 'login_required') && !session.error) {
    return <Suspense fallback={<PageLoading message="正在確認帳號…"/>}><JoinLogin task={task}/></Suspense>;
  }
  if (!restricted || recovery) return <>{children}</>;
  const state = access?.state && access.state !== 'allowed' ? access.state : denied ?? 'pending';
  async function retry() {
    setError(''); setCheckResult('');
    const checked = await session.refetch();
    if (checked.error) { setError(errorText(checked.error)); return; }
    const next = checked.data?.groupAccess;
    if (!next || next.allowed) return;
    const results = {
      login_required: uiText('請先完成 QQ 登入。'), qq_required: uiText('目前帳號仍未綁定 QQ。'),
      pending: uiText('已重新核對，群組資格仍未確認。'), removed: uiText('已重新核對，仍未確認重新入群。'),
      unavailable: uiText('群組核對仍暫時無法使用，請稍後再試。'), conflict: uiText('身分衝突仍待管理員處理。'),
    };
    if (next.state !== 'allowed') setCheckResult(results[next.state]);
  }
  async function logout() {
    if (!session.data?.authenticated || busy) return;
    setBusy(true); setError('');
    try {
      await authHttp(session.data).requestContract('POST /api/v2/auth/logout',{body:{confirm:true}});
      announceAccountChange(true); client.clear(); window.location.replace(beta ? betaLoginLink(returnTo) : loginLink(returnTo));
    } catch (failure) { setError(errorText(failure instanceof Error ? failure : Error('登出失敗，請重試'))); }
    finally { setBusy(false); }
  }
  const Restriction = beta ? BetaGroupRestriction : GroupRestriction;
  return <Suspense fallback={beta ? <PageLoading message="正在載入群組資格…"/> : <main className="main"><LoadingNotice>正在載入群組資格…</LoadingNotice></main>}>
    <Restriction state={state} viewer={session.data!} returnTo={returnTo} checking={session.isFetching} busy={busy}
      retry={()=>void retry()} logout={()=>void logout()} error={error} checkResult={checkResult} />
  </Suspense>;
}
export function SidebarAccount() {
  const sessionQuery=usePageSessionQuery();
  const { data } = useQuery({ ...sessionQuery, select: selectShellIdentity });
  const name = data?.nickname ?? uiText('訪客');
  return <Link className="sidebar-account" to="/me"><Avatar user={{ name, avatar: name.slice(0, 1), color: 'var(--moss)', avatarUrl: data?.avatarUrl }} size="sm"/><span><strong>{name}</strong><small>{data?.authenticated ? '帳號與設定' : '登入或註冊'}</small></span></Link>;
}
export function ShellInbox() {
  const { data } = useSession();
  return <InboxLink key={data?.scope ?? 'guest'} viewer={data?.authenticated ? data : undefined}/>;
}
export function ShellAccountMenu() {
  const session = useSession(), [open, setOpen] = useState(false);
  const name = session.data?.authenticated ? session.data.nickname : uiText('訪客');
  return <><GroupSwitcher/><PopupMenu className="shell-menu account-menu" label="帳號選單" heading={name} onOpenChange={setOpen} title={<><Avatar user={{ name, avatar: name.slice(0, 1), color: 'var(--moss)', avatarUrl: session.data?.authenticated ? session.data.qq.avatarUrl : undefined }} size="sm"/><span className="viewer">{name}</span><ChevronDown size={14}/></>}><div className="shell-popover"><Link to="/me">帳號與設定</Link><Link to="/me/music">編輯我的成分</Link><Link to="/welcome">成分填寫引導</Link>{open && session.isSuccess && <AdminEntry key={session.data.scope} viewer={session.data}/>}</div></PopupMenu></>;
}
/** Session changes update reminders/gates while the route element stays stable. */
export function SessionPageContent({ location, children }: { location: Location; children: ReactNode }) {
  const page=useGroupPage(),session = useSession(), viewer = (!page||page.mode==='member')&&session.data?.authenticated ? session.data : undefined;
  const reminderPage = location.pathname === '/' || location.pathname === '/activities' || /^\/activities\/[^/]+$/.test(location.pathname);
  const qqReminderPage = ['/', '/activities', '/me'].includes(location.pathname) && !location.search && !location.hash;
  const reminder = useQuery({ ...onboardingQuery(viewer), enabled: !!viewer && reminderPage });
  const pending = session.isPending && (reminderPage || qqReminderPage) || !!viewer && reminderPage && reminder.isPending;
  if(session.error)return <Failure error={session.error} retry={()=>void session.refetch()}/>;
  return <MusicAccessBoundary pending={pending}>{viewer && qqReminderPage && <QQReauthReminder key={viewer.scope} viewer={viewer} returnTo={location.pathname}/>} {viewer && reminderPage && <OnboardingReminder viewer={viewer} returnTo={location.pathname + location.search + location.hash}/>} {(location.pathname.startsWith('/anime') || location.pathname === '/me/anime') && <OnboardingAnimeContinuation/>}{children}</MusicAccessBoundary>;
}
