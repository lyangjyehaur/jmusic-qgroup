import type { Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';

// The shell and the management gate share one scope-bound authority read.
export const adminSessionQuery = (viewer: Viewer) => ({
  queryKey: ['private', viewer.scope, 'admin-session'],
  queryFn: ({ signal }: { signal: AbortSignal }) => scopedHttp(viewer.scope).requestContract('GET /api/v2/admin/session', { signal }),
  retry: false,
  refetchOnMount: 'always' as const,
  refetchOnWindowFocus: 'always' as const,
  refetchInterval: 30000,
});
