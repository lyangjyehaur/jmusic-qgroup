import { legacyNavigation } from '../../../packages/domain/src/legacy-navigation';
import { betaFinanceDestination } from './beta-finance-navigation';
import { betaRosterDestination } from './beta-roster-navigation';

export const UI_VERSION_KEY = 'qgroup:ui-version:v1';

// Direct tasks have their own focused entry even in a new QQ webview.
// Reading links and ordinary /activities pages still honor the browser choice.
const botTasks = new Set(['join','party','tentative','withdraw','conditions','attendance','report','onsite','invite','claim','copy','manage','todos']);
const reviewedActions = new Set(['detail','finance','settlement',...botTasks]);
const positiveInteger = (value: string) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
const singleQuery = (query: URLSearchParams, allowed: readonly string[]) => [...query.keys()].every(key => allowed.includes(key) && query.getAll(key).length === 1);
function preferredAction(group: string, event: string, action: string) {
  if (!reviewedActions.has(action) || ['new','drafts','participation'].includes(event)) return null;
  const entry = legacyNavigation('/', '?' + new URLSearchParams({event, action}), '');
  if (entry?.kind !== 'redirect') return null;
  const url = new URL(entry.to, 'https://navigation.invalid');
  if (action === 'copy' || action === 'invite' || action === 'claim') return group + '/beta' + entry.to;
  if (action === 'manage') return group + '/beta/activities/' + event + '/edit';
  if (action === 'todos') return group + '/beta/inbox?tab=todo&event=' + event;
  const target = preferredBetaEntry(group + url.pathname, url.search, url.hash);
  // Only the bot's explicit join action opens the focused sheet. Keep /signup
  // available for full forms, pending operations and explicit party presets.
  return target && action === 'join' ? group + '/beta/activities/' + event + '?view=join' : target;
}

/** Only an explicit version switch changes this browser's preference. */
export function rememberUiVersion(version: 'beta' | 'legacy') {
  try {
    localStorage.setItem(UI_VERSION_KEY, version);
  } catch { /* Restricted storage must not prevent navigation. */ }
}

export function uiVersionSwitch(version: 'beta' | 'legacy') {
  return (event: { button: number; defaultPrevented: boolean }) => {
    if (!event.defaultPrevented && (event.button === 0 || event.button === 1)) rememberUiVersion(version);
  };
}

/** Reviewed reading entries only; callbacks and unfinished operations keep their routes. */
export function preferredBetaEntry(pathname: string, search: string, hash: string): string | null {
  const group = /^(\/g\/g_[a-f0-9]{32})(\/.*)?$/.exec(pathname);
  const path = group ? group[2] ?? '/' : pathname;
  const prefix = group?.[1] ?? '';
  const rootQuery = new URLSearchParams(search);
  // Frozen bot URLs retain their original action semantics and resource ID.
  if ((path === '/' || path === '/index.html') && rootQuery.has('event')) {
    if (hash || !singleQuery(rootQuery, ['event','action'])) return null;
    return preferredAction(prefix, rootQuery.get('event')!, rootQuery.get('action') ?? 'detail');
  }
  if (!search && !hash) {
    const reading = new Map([
      ['/index.html','/activities'], ['/music','/interests/music'], ['/anime','/interests/anime'],
      ['/people','/people'], ['/people/anime','/people?tab=anime'], ['/me','/me'], ['/live','/live'], ['/inbox','/inbox'],
    ]).get(path.replace(/\/$/, ''));
    if (reading) return prefix + '/beta' + reading;
  }
  const detail = /^\/activities\/([^/]+)(\/(?:share|conditions|finance|settlement|signup|registration|attendance))?\/?$/.exec(path);
  if (detail) {
    let id: string;
    try { id = decodeURIComponent(detail[1]!); } catch { return null; }
    if (!id || id.length > 80 || /[\\/\u0000-\u0020]/.test(id) || ['new', 'participation', 'drafts', '.', '..'].includes(id) || encodeURIComponent(id) !== detail[1]) return null;
    const query = new URLSearchParams(search);
    if (!detail[2] && query.has('action')) {
      if (hash || !singleQuery(query, ['action'])) return null;
      return preferredAction(prefix, id, query.get('action')!);
    }
    if (detail[2] && detail[2] !== '/share') {
      const action = detail[2].slice(1);
      const allowed = action === 'conditions' ? ['person','page'] : action === 'settlement' ? ['version'] : ['preset'];
      if (!singleQuery(query, allowed)) return null;
      if (query.has('person') && !/^[A-Za-z0-9_-]{1,80}$/.test(query.get('person')!)) return null;
      if (['page','version'].some(key => query.has(key) && !positiveInteger(query.get(key)!))) return null;
      const presets: Record<string, readonly string[]> = {signup:['party','tentative'],registration:['withdraw'],attendance:['onsite'],finance:['report']};
      if (query.has('preset') && !presets[action]?.includes(query.get('preset')!)) return null;
      if (hash && !(action === 'finance' && /^(?:#finance-operation|#finance-entry-[A-Za-z0-9_-]{1,80})$/.test(hash))) return null;
      const original = prefix + path.replace(/\/$/, '') + (query.size ? '?' + query : '') + hash;
      return action === 'finance' || action === 'settlement' ? betaFinanceDestination(original) : betaRosterDestination(original);
    }
    if (detail[2] === '/share') {
      if (hash || [...query.keys()].some(key => key !== 'kind') || query.getAll('kind').length > 1 || query.has('kind') && !['activity', 'conditions'].includes(query.get('kind')!)) return null;
    } else {
      if (hash && hash !== '#participants' || [...query.keys()].some(key => key !== 'view') || query.getAll('view').length > 1 || query.has('view') && !['overview', 'rooms', 'songs', 'members'].includes(query.get('view')!)) return null;
      if (query.get('view') === 'overview' || query.get('view') === 'members') query.delete('view');
      // The original participant anchor selects the overview even with a saved tab.
      if (hash === '#participants') query.delete('view');
    }
    return (group?.[1] ?? '') + '/beta/activities/' + detail[1] + (detail[2] ?? '') + (query.size ? '?' + query.toString() : '') + hash;
  }
  if (hash) return null;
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

/** Use the same decision before the first paint and when the router starts. */
export function preferredUiTarget(): string | null {
  const {pathname,search='',hash=''}=location;
  const target=preferredBetaEntry(pathname,search,hash);
  if(!target)return null;
  const action=new URLSearchParams(search).get('action');
  if(action && botTasks.has(action))return target;
  try { if(localStorage.getItem(UI_VERSION_KEY)==='legacy')return null; }
  catch { /* Restricted webviews still use the default interface. */ }
  return target;
}

/** A new document gets the matching Beta shell; SPA legacy fallbacks remain usable. */
export function redirectPreferredUi(): boolean {
  try {
    const target=preferredUiTarget();
    if(!target)return false;
    location.replace(target);
    return true;
  } catch { return false; }
}
