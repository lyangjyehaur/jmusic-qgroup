import { CalendarDays, Disc3, UserRound, UsersRound } from 'lucide-react';

export const betaActivities = '/beta/activities';
export const betaDrafts = betaActivities + '/drafts';
export const betaLogin = '/beta/login';
export const betaRegister = '/beta/register';
export const betaAuthConfirm = '/beta/auth/confirm';
export const isBetaPath = (path: string) => path === '/beta' || path.startsWith('/beta/');
export const isJoinPage = ({pathname, search, hash}: Pick<Location, 'pathname'|'search'|'hash'>) =>
  /^(?:\/g\/g_[a-f0-9]{32})?\/beta\/activities\/(?!new$|drafts$|participation$)[a-zA-Z0-9_-]{1,80}$/.test(pathname) && search === '?view=join' && !hash;
export const betaLoginLink = (returnTo: string) => betaLogin + '?returnTo=' + encodeURIComponent(returnTo);
export const betaRegisterLink = (returnTo: string) => betaRegister + '?returnTo=' + encodeURIComponent(returnTo);

const BETA_AUTH_KEY = 'qgroup:beta:auth-return';
export function markBetaAuthReturn() {
  try { sessionStorage.setItem(BETA_AUTH_KEY, '1'); } catch { /* Storage may be restricted in private browsing. */ }
}
export function peekBetaAuthReturn() {
  try { return sessionStorage.getItem(BETA_AUTH_KEY) === '1'; } catch { return false; }
}
export function clearBetaAuthReturn() {
  try { sessionStorage.removeItem(BETA_AUTH_KEY); } catch { /* Ignore storage cleanup errors. */ }
}

// A detail tab (or drafts page) adds a history entry. Keep Back one step
// at a time in the browser, but let the labelled return button reach the source.
export function betaChildState(state:{betaFrom?:string;betaSteps?:number}|null) {
  if(!state?.betaFrom)return null;
  return {...state,betaSteps:(state.betaSteps??1)+1};
}

const interests = [
  { key:'music', label:'音樂' },
  { key:'anime', label:'番劇' },
  { key:'games', label:'遊戲' },
] as const;
type Module = 'activities' | 'people' | 'me' | typeof interests[number]['key'];

// Enable a destination only when its Beta route exists. An interest opens
// directly, without an extra landing page or a dependency on the music route.
export function betaNavigation(enabled:readonly Module[]) {
  const categories=interests.filter(item=>enabled.includes(item.key))
    .map(item=>({...item,to:'/beta/interests/'+item.key}));
  const destinations=[
    {key:'activities',label:'活動',icon:CalendarDays,to:betaActivities},
    {key:'interests',label:'興趣',icon:Disc3,to:categories[0]?.to},
    {key:'people',label:'同好',icon:UsersRound,to:'/beta/people'},
    {key:'me',label:'我的',icon:UserRound,to:'/beta/me'},
  ] as const;
  const primary=destinations.flatMap(({to,...item})=>
    to && (item.key==='interests'||enabled.includes(item.key)) ? [{...item,to}] : []);
  return {primary,categories};
}

export const betaMenu=betaNavigation(['activities','music','anime','people','me']);
