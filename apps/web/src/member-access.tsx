import {pageBinding} from './page-binding';
import { uiText } from './language';
import type { ReactNode } from 'react';
import { Link, useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import { type Viewer } from '@qgroup/contracts';
import { loginLink } from './auth-session';
import { betaMyMusic } from './beta-personal-navigation';
import { betaLoginLink, isBetaPath } from './beta-navigation';
import { createWebHttpClient } from './http';
import { Failure, LoadingNotice, WarningNotice, useSession } from './shared';
export type Member = Extract<Viewer, { authenticated: true }>;
export function MemberAccess({ children }: { children: (viewer: Member) => ReactNode }) {
  const session = useSession(); const location = useLocation();
  if (session.isPending) return <LoadingNotice>正在確認帳號…</LoadingNotice>;
  if (session.error) return <Failure error={session.error} retry={() => void session.refetch()} />;
  if (!session.data.authenticated) {
    const returnTo = location.pathname + location.search + location.hash;
    if (isBetaPath(location.pathname)) {
      return <div className="beta-gate-inline"><section className="sheet beta-gate">
        <h2>請先登入</h2>
        <p className="beta-gate-help">{location.pathname==='/beta/people'?'登入後即可查看同好推薦。':location.pathname==='/beta/welcome'?'登入後即可繼續成分設定。':'登入後即可繼續操作並保留本機草稿。'}</p>
        <div className="beta-gate-actions"><Link className="btn" to={betaLoginLink(returnTo)}>前往登入</Link></div>
      </section></div>;
    }
    return <WarningNotice>請先<Link to={loginLink(returnTo)}>登入</Link>。</WarningNotice>;
  }
  return children(session.data);
}
export function MusicMemberAccess({ children, purpose = uiText('查看同好成分'), heading = true }: { children: (viewer: Member) => ReactNode; purpose?: string; heading?: boolean }) {
  return <MemberAccess>{viewer => <MusicGate key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} purpose={purpose} heading={heading}>{children}</MusicGate>}</MemberAccess>;
}
function MusicGate({ viewer, children, purpose, heading }: { viewer: Member; children: (viewer: Member) => ReactNode; purpose: string; heading: boolean }) {
  const location=useLocation();
  const http=(pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer.scope})}));
  const profile = useQuery({ queryKey: ['private', viewer.scope, 'music', viewer.musicEpoch], queryFn: () => http.requestContract('GET /api/v2/me/music', {}) });
  if (profile.isPending) return <LoadingNotice>正在確認成分…</LoadingNotice>;
  if (profile.error) return <Failure error={profile.error} retry={() => void profile.refetch()} />;
  if (!profile.data && location.pathname.startsWith('/beta/interests/music/')) {
    return <p>保存我的成分後即可查看同樣喜歡的成員。</p>;
  }
  if (!profile.data && location.pathname.startsWith('/beta/')) {
    return <div className="beta-discovery">{heading&&<h1>同好</h1>}
      <p>先選擇喜歡的音樂，就能看到有共同喜好的成員。</p>
      <Link className="btn" to={betaMyMusic} state={{betaFrom:location.pathname+location.search}}>設定我的成分</Link>
    </div>;
  }
  if (!profile.data) return <WarningNotice>請先<Link to="/me/music">保存成分</Link>，再{purpose}。</WarningNotice>;
  return children(viewer);
}
