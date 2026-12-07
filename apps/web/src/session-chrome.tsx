import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, type Location } from './router';
import { ChevronDown } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { useSession, usePageSessionQuery, Failure } from './shared';
import { observeAccountChange } from './account-session';
import { Avatar, PopupMenu } from './kimi-ui';
import { AdminEntry } from './admin-entry';
import { InboxLink } from './inbox-link';
import { uiText } from './language';
import { OnboardingReminder, OnboardingAnimeContinuation, onboardingQuery } from './onboarding-reminder';
import { MusicAccessBoundary } from './music-access';
import {useGroupPage} from './group-page-context';
import {GroupSwitcher} from './group-switcher';
import { QQReauthReminder } from './qq-profile';

export const selectSessionScope = (viewer: Viewer) => viewer.scope;
export const selectShellIdentity = (viewer: Viewer) => ({
  scope: viewer.scope, authenticated: viewer.authenticated,
  nickname: viewer.authenticated ? viewer.nickname : uiText('訪客'),
  avatarUrl: viewer.authenticated ? viewer.qq.avatarUrl : undefined,
});

/** One session timer; consumers select data without creating another timer. */
export function SessionMaintenance() {
  const sessionQuery=usePageSessionQuery();
  const { data: scope } = useQuery({ ...sessionQuery, select: selectSessionScope, refetchInterval: 30000 });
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
