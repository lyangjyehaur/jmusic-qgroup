import { betaConditionsNotification } from './beta-roster-navigation';

/** A notice selects a page only; authority and current state stay with its API. */
export function betaNotificationDestination(eventId: string, kind: string) {
  const base = '/beta/activities/' + encodeURIComponent(eventId);
  if (kind==='claim_requested') return base + '/claims';
  if (['event_finished','settlement_updated'].includes(kind)) return base + '?view=settlement';
  if (['event_cancelled','finance_updated','finance_closed','finance_reopened'].includes(kind)) return base + '?view=finance';
  if (['withdrawal_request','withdrawal_decision'].includes(kind)) return base + '?view=roster';
  if (['promoted','removed'].includes(kind)) return base + '#participants';
  return betaConditionsNotification(eventId, kind);
}

/** Switching versions keeps the notification's page, preset and exact target. */
export function betaActivityLegacyDestination(pathname: string, search: string, hash: string) {
  const base = pathname.slice(5);
  const query = new URLSearchParams(search), view = query.get('view');
  let suffix = '';
  if (!view&&['formation','finish'].includes(query.get('preset')??'')) suffix='/lifecycle';
  if (view === 'finance' || view === 'history') suffix = '/' + view;
  if (view === 'settlement') {
    suffix = '/settlement' + (query.get('edit') === '1' ? '/edit' : '');
    query.delete('edit');
  }
  if (view === 'roster') {
    const mode = query.get('mode');
    suffix = '/' + (mode === 'signup' || mode === 'attendance' || mode === 'conditions' ? mode : 'registration');
    query.delete('mode');
  }
  if (suffix) query.delete('view');
  return base + suffix + (query.size ? '?' + query : '') + hash;
}
