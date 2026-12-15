import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, type Location } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { useSession, sessionQuery } from './shared';
import { observeAccountChange } from './account-session';
import { Avatar, PopupMenu } from './kimi-ui';
import { AdminEntry } from './admin-entry';
import { InboxLink } from './inbox-link';
import { authHttp, loginLink } from './auth-session';
import { Button } from './kimi-ui';
import { Failure, LoadingNotice, WarningNotice } from './shared';
import { uiText } from './language';
import { OnboardingReminder, OnboardingAnimeContinuation, onboardingQuery } from './onboarding-reminder';
import { MusicAccessBoundary } from './music-access';
import { QQReauthReminder } from './qq-profile';

export const selectSessionScope = (viewer: Viewer) => viewer.scope;
export const selectShellIdentity = (viewer: Viewer) => ({
  scope: viewer.scope, authenticated: viewer.authenticated,
  nickname: viewer.authenticated ? viewer.nickname : uiText('訪客'),
  avatarUrl: viewer.authenticated ? viewer.qq.avatarUrl : undefined,
});

/** One session timer; consumers select data without creating another timer. */
export function SessionMaintenance() {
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
  useEffect(() => {
    const refresh = () => { void client.invalidateQueries({queryKey:['session']}); };
    window.addEventListener('qgroup:panel-blocked',refresh);
    return () => window.removeEventListener('qgroup:panel-blocked',refresh);
  },[client]);
  return null;
}
export function GroupAccessBoundary({children}: {children: ReactNode}) {
  const session = useSession(), client = useQueryClient(), [error,setError] = useState(''), [denied,setDenied] = useState(false);
  const access = session.data?.groupAccess;
  const restricted = denied || !!session.data?.blocked || access?.mode === 'enforce' && !access.allowed;
  const path = window.location.pathname;
  const recovery = /^\/(?:login|auth|privacy|admin)(?:\/|$)/.test(path) || path === '/me/privacy';
  useEffect(() => {
    const block = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.code === 'GROUP_ACCESS_REQUIRED') setDenied(true);
    };
    window.addEventListener('qgroup:panel-blocked',block);
    return () => window.removeEventListener('qgroup:panel-blocked',block);
  },[]);
  useEffect(() => {
    if (session.data && !session.data.blocked && (!access || access.mode !== 'enforce' || access.allowed)) setDenied(false);
  },[session.data,access]);
  useEffect(() => {
    if (!restricted) return;
    const predicate = (query: {queryKey: readonly unknown[]}) => query.queryKey[0] !== 'session' && !query.queryKey.some(key => typeof key === 'string' && /^(?:qq-|admin)/.test(key));
    void client.cancelQueries({predicate}).then(()=>client.removeQueries({predicate}));
  },[restricted,client]);
  if (session.isPending) return <LoadingNotice>正在確認存取資格…</LoadingNotice>;
  if (session.error && !recovery) return <Failure error={session.error} retry={()=>void session.refetch()}/>;
  if (!restricted || recovery) return <>{children}</>;
  const text = session.data?.blocked ? '此帳號已被拉黑，無法使用面板及成分功能。請聯絡管理員。' : access?.state === 'removed' ? '已離開群組，面板存取已取消。' : access?.state === 'unavailable' ? '暫時無法核對群組資格，請稍後重新整理。' : access?.state === 'login_required' || access?.state === 'qq_required' ? '請使用入群的 QQ 帳號登入。' : '群組資格尚未確認。入群後請重新整理；若 bot 曾斷線，可在群內向 bot 發送消息以重新核對。';
  return <main className="main"><WarningNotice>{text}</WarningNotice><Link className="button button-primary" to={loginLink(path)}>QQ 登入</Link><Button variant="secondary" onClick={()=>void session.refetch()}>重新核對</Button>{session.data?.authenticated && <Button variant="secondary" onClick={()=>{void authHttp(session.data!).requestContract('POST /api/v2/auth/logout',{body:{confirm:true}}).then(()=>{client.clear();window.location.reload();}).catch(failure=>setError(failure instanceof Error?failure.message:'登出失敗'));}}>登出</Button>}<Link className="back" to="/admin">管理員入口</Link>{error && <p role="alert">{error}</p>}</main>;
}
export function SidebarAccount() {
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
  return <PopupMenu className="shell-menu account-menu" label="帳號選單" heading={name} onOpenChange={setOpen} title={<><Avatar user={{ name, avatar: name.slice(0, 1), color: 'var(--moss)', avatarUrl: session.data?.authenticated ? session.data.qq.avatarUrl : undefined }} size="sm"/><span className="viewer">{name}</span><ChevronDown size={14}/></>}><div className="shell-popover"><Link to="/me">帳號與設定</Link><Link to="/me/music">編輯我的成分</Link><Link to="/welcome">成分填寫引導</Link>{open && session.isSuccess && <AdminEntry key={session.data.scope} viewer={session.data}/>}</div></PopupMenu>;
}
/** Session changes update reminders/gates while the route element stays stable. */
export function SessionPageContent({ location, children }: { location: Location; children: ReactNode }) {
  const session = useSession(), viewer = session.data?.authenticated ? session.data : undefined;
  const reminderPage = location.pathname === '/' || location.pathname === '/activities' || /^\/activities\/[^/]+$/.test(location.pathname);
  const qqReminderPage = ['/', '/activities', '/me'].includes(location.pathname) && !location.search && !location.hash;
  const reminder = useQuery({ ...onboardingQuery(viewer), enabled: !!viewer && reminderPage });
  const pending = session.isPending && (reminderPage || qqReminderPage) || !!viewer && reminderPage && reminder.isPending;
  return <MusicAccessBoundary pending={pending}>{viewer && qqReminderPage && <QQReauthReminder key={viewer.scope} viewer={viewer} returnTo={location.pathname}/>} {viewer && reminderPage && <OnboardingReminder viewer={viewer} returnTo={location.pathname + location.search + location.hash}/>} {(location.pathname.startsWith('/anime') || location.pathname === '/me/anime') && <OnboardingAnimeContinuation/>}{children}</MusicAccessBoundary>;
}
