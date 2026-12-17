import {pageBinding} from './page-binding';
import type { Viewer } from '@qgroup/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from './router';
import { ApiError } from './api-errors';
import { adminSessionQuery } from './admin-access';
import { Button } from './kimi-ui';
import { LoadingNotice } from './notices';

export function AdminEntry({ viewer }: { viewer: Viewer }) {
  const location = useLocation();
  const enabled=viewer.navigationMode!=='group_isolated'||!!pageBinding(viewer)&&viewer.authenticated&&viewer.administrator;
  const access = useQuery({ ...adminSessionQuery(viewer), enabled, refetchInterval: false });
  if(!enabled)return null;
  if (access.isFetching || access.isPending) return <LoadingNotice>正在確認管理權限…</LoadingNotice>;
  if (access.error instanceof ApiError && [401, 403].includes(access.error.status)) return null;
  if (access.error) return <Button variant="secondary" onClick={() => void access.refetch()}>重試確認管理權限</Button>;
  const source = location.pathname + location.search + location.hash;
  return <Link to={location.pathname.startsWith('/admin') ? '/admin' : '/admin?returnTo=' + encodeURIComponent(source)}>管理</Link>;
}
