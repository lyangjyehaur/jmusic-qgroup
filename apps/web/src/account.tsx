import './kimi/generated/account.css';
import './kimi/generated/music.css';
import { Link, useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, Surface } from 'yahha-ui';
import { Failure, LoadingNotice, PageIntro, usePageSessionQuery } from './shared';
import { KimiProfileEditor as ProfileEditor } from './kimi-music-editor';
import { useMusicWorkspace } from './music-selection';
import { loginLink } from './auth-session';
export { KimiMePage as MyPage } from './kimi-me';
export function MyMusic() {
  const sessionQuery=usePageSessionQuery();
  const location = useLocation();
  const workspace = useMusicWorkspace();
  const session = useQuery(sessionQuery);
  if (session.isPending) return <LoadingNotice>正在確認帳號…</LoadingNotice>;
  if (session.error) return <Failure error={session.error} retry={() => void session.refetch()} />;
  if (!session.data.authenticated) return <><PageIntro title="我的成分" /><Surface><EmptyState title="登入後才能保存成分" description={session.data.qqEnabled || session.data.nameRegistrationEnabled ? undefined : '目前沒有可用的登入方式。'} action={<Link to={loginLink(location.pathname + location.search + location.hash)}>登入</Link>} /><Link to="/me/music/recover">找回成分</Link></Surface></>;
  if (workspace.state === 'error') return <Failure error={workspace.error} retry={workspace.retry} />;
  if (workspace.state !== 'ready') return <LoadingNotice>正在讀取你的成分…</LoadingNotice>;
  return <ProfileEditor selection={workspace.selection} />;
}
