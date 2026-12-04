import type { Viewer } from '@qgroup/contracts';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createWebHttpClient } from './http';
import { sessionQuery } from './shared';
import { announceAccountChange } from './account-session';
import { onboardingPath } from './onboarding-path';

export const authHeaders = (viewer: Viewer) => ({ 'Content-Type': 'application/json', 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf });
export const authHttp = (viewer: Viewer) => createWebHttpClient({ context: () => ({ scope: viewer.scope, csrf: viewer.csrf }) });
export const loginLink = (returnTo: string) => '/login?returnTo=' + encodeURIComponent(returnTo);
export function localReturn(value: string | null) { return value?.startsWith('/') && !value.startsWith('//') && !/[\\\x00-\x20]/.test(value) ? value : '/'; }
export function useAccountChange() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async (returnTo: string, logout = false, message?: string, welcome = false) => {
    announceAccountChange(logout);
    const next = await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
    queryClient.removeQueries({ queryKey: ['private'], predicate: query => query.queryKey[1] !== next.scope });
    navigate(welcome && returnTo !== '/welcome' && !returnTo.startsWith('/welcome?') && !returnTo.startsWith('/me/music/recover') ? onboardingPath(returnTo) : localReturn(returnTo), { replace: true, state: message ? { accountMessage: message } : null });
  };
}
