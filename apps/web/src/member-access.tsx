import {pageBinding} from './page-binding';
import { uiText } from './language';
import type { ReactNode } from 'react';
import { Link, useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import { type Viewer } from '@qgroup/contracts';
import { loginLink } from './auth-session';
import { createWebHttpClient } from './http';
import { Failure, LoadingNotice, WarningNotice, useSession } from './shared';
export type Member = Extract<Viewer, { authenticated: true }>;
export function MemberAccess({ children }: { children: (viewer: Member) => ReactNode }) {
  const session = useSession(); const location = useLocation();
  if (session.isPending) return <LoadingNotice>正在確認帳號…</LoadingNotice>;
  if (session.error) return <Failure error={session.error} retry={() => void session.refetch()} />;
  if (!session.data.authenticated) return <WarningNotice>請先<Link to={loginLink(location.pathname + location.search)}>登入</Link>。</WarningNotice>;
  return children(session.data);
}
export function MusicMemberAccess({ children, purpose = uiText('查看同好成分') }: { children: (viewer: Member) => ReactNode; purpose?: string }) {
  return <MemberAccess>{viewer => <MusicGate key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} purpose={purpose}>{children}</MusicGate>}</MemberAccess>;
}
function MusicGate({ viewer, children, purpose }: { viewer: Member; children: (viewer: Member) => ReactNode; purpose: string }) {
  const http=(pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer.scope})}));
  const profile = useQuery({ queryKey: ['private', viewer.scope, 'music', viewer.musicEpoch], queryFn: () => http.requestContract('GET /api/v2/me/music', {}) });
  if (profile.isPending) return <LoadingNotice>正在確認成分…</LoadingNotice>;
  if (profile.error) return <Failure error={profile.error} retry={() => void profile.refetch()} />;
  if (!profile.data) return <WarningNotice>請先<Link to="/me/music">保存成分</Link>，再{purpose}。</WarningNotice>;
  return children(viewer);
}
