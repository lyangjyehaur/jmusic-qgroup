export const UI_VERSION_KEY = 'qgroup:ui-version:v1';

/** Only an explicit version switch changes this browser's preference. */
export function rememberUiVersion(version: 'beta' | 'legacy') {
  try {
    if (version === 'beta') localStorage.setItem(UI_VERSION_KEY, 'beta');
    else localStorage.removeItem(UI_VERSION_KEY);
  } catch { /* Restricted storage must not prevent navigation. */ }
}

export function uiVersionSwitch(version: 'beta' | 'legacy') {
  return (event: { button: number; defaultPrevented: boolean }) => {
    if (!event.defaultPrevented && (event.button === 0 || event.button === 1)) rememberUiVersion(version);
  };
}

/** Browse entry only: leave deep links, callbacks and unfinished operations intact. */
export function preferredBetaEntry(pathname: string, search: string, hash: string): string | null {
  if (hash) return null;
  const group = /^(\/g\/g_[a-f0-9]{32})(\/.*)?$/.exec(pathname);
  const path = group ? group[2] ?? '/' : pathname;
  if (path !== '/' && path !== '/activities' && path !== '/activities/') return null;
  const params = new URLSearchParams(search);
  const allowed = new Set(['q', 'status', 'period', 'page']);
  for (const key of params.keys()) if (!allowed.has(key) || params.getAll(key).length !== 1) return null;
  if (params.has('page') && params.get('page') !== '1') return null;
  const period = params.get('period') ?? 'upcoming';
  if (period !== 'upcoming' && period !== 'history') return null;
  if ((params.get('q')?.length ?? 0) > 100) return null;
  const status = params.get('status') ?? 'all';
  const statuses = period === 'history'
    ? ['all', 'ended', 'unformed', 'cancelled', 'archived']
    : ['all', 'open', 'full', 'paused', 'ongoing'];
  if (!statuses.includes(status)) return null;
  params.delete('page');
  params.delete('period');
  if (period === 'history') params.set('tab', 'past');
  return (group?.[1] ?? '') + '/beta/activities' + (params.size ? '?' + params.toString() : '');
}

/** A new document gets the matching Beta shell; SPA legacy fallbacks remain usable. */
export function redirectPreferredUi(): boolean {
  try {
    if (localStorage.getItem(UI_VERSION_KEY) !== 'beta') return false;
    const target = preferredBetaEntry(location.pathname, location.search, location.hash);
    if (!target) return false;
    location.replace(target);
    return true;
  } catch { return false; }
}
