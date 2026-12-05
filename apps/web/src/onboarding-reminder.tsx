import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { Onboarding } from '@qgroup/contracts';
import type { Member } from './member-access';
import { authHttp } from './auth-session';
import { scopedHttp } from './http';
import { useSession } from './shared';
import { Button } from './kimi-ui';
import { ActionLink } from './action-link';
import { ListMusic } from 'lucide-react';
import { errorText, uiText } from './language';
import { onboardingPath } from './onboarding-path';
import './onboarding.css';
const failureText = (error: unknown) => error instanceof Error ? errorText(error) : uiText('操作失敗，請重試。');
type State = z.infer<typeof Onboarding>;
export const onboardingQuery = (viewer: Member | undefined) => ({ queryKey: ['private', viewer?.scope, 'onboarding', viewer?.musicEpoch], queryFn: () => scopedHttp(viewer!.scope).requestContract('GET /api/v2/me/onboarding', {}), enabled: !!viewer, refetchOnWindowFocus: 'always' as const });
export function OnboardingReminder({ viewer, returnTo }: { viewer: Member; returnTo: string }) {
  const query = useQuery(onboardingQuery(viewer));
  // Saved terms satisfy the reminder even when the wizard still has optional steps.
  if (!query.data || query.data.profile?.selections.length || query.data.status === 'completed' || query.data.status === 'skipped' || query.data.reminder === 'dismissed' || query.data.reminder === 'snoozed' && query.data.reminderAfter && Date.parse(query.data.reminderAfter) > Date.now()) return null;
  return <ReminderActions key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} state={query.data} returnTo={returnTo}/>;
}
function ReminderActions({ viewer, state, returnTo }: { viewer: Member; state: State; returnTo: string }) {
  const client = useQueryClient(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function remind(reminder: 'snoozed' | 'dismissed') {
    if (busy) return; setBusy(true); setError('');
    try {
      const next = await authHttp(viewer).requestContract('POST /api/v2/me/onboarding', { body: { command: 'reminder', reminder, revision: state.revision, musicEpoch: viewer.musicEpoch }, requestId: crypto.randomUUID(), requestScope: viewer.scope });
      client.setQueryData(onboardingQuery(viewer).queryKey, next);
    } catch (error) { setError(failureText(error)); void client.invalidateQueries({ queryKey: onboardingQuery(viewer).queryKey }); } finally { setBusy(false); }
  }
  return <aside className="onboarding-reminder" aria-label="成分填寫提醒" aria-busy={busy}>
    <div className="onboarding-reminder-content"><ListMusic size={18} aria-hidden="true"/><p>{state.status === 'in_progress' ? '成分尚未填完。' : '尚未填寫成分。'}</p></div>
    <div className="onboarding-reminder-actions"><ActionLink variant="secondary" size="sm" to={onboardingPath(returnTo)}>{state.status === 'in_progress' ? '繼續填寫成分' : '開始填寫成分'}</ActionLink><Button variant="text" size="sm" disabled={busy} onClick={() => void remind('snoozed')}>稍後提醒</Button><Button variant="text" size="sm" disabled={busy} onClick={() => void remind('dismissed')}>不再提醒</Button></div>
    {error && <p className="onboarding-reminder-error" role="alert">{error}</p>}
  </aside>;
}
export function OnboardingAnimeContinuation() {
  const session = useSession(), viewer = session.data?.authenticated ? session.data : null;
  const query = useQuery({ queryKey: ['private', viewer?.scope, 'onboarding', viewer?.musicEpoch], queryFn: () => scopedHttp(viewer!.scope).requestContract('GET /api/v2/me/onboarding', {}), enabled: !!viewer });
  if (query.data?.step !== 'anime') return null;
  return <aside className="onboarding-reminder" aria-label="成分引導返回"><Link to="/welcome">返回成分引導，完成並返回原頁面</Link></aside>;
}

