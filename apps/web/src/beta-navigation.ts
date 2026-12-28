import { CalendarDays, Disc3, UserRound, UsersRound } from 'lucide-react';

export const betaActivities = '/beta/activities';
export const betaDrafts = betaActivities + '/drafts';
export const betaLogin = '/beta/login';
export const betaRegister = '/beta/register';
export const betaAuthConfirm = '/beta/auth/confirm';
export const isBetaPath = (path: string) => path === '/beta' || path.startsWith('/beta/');
export const isJoinPage = ({pathname, search, hash}: Pick<Location, 'pathname'|'search'|'hash'>) =>
  /^(?:\/g\/g_[a-f0-9]{32})?\/beta\/activities\/(?!new$|drafts$|participation$)[a-zA-Z0-9_-]{1,80}$/.test(pathname) && search === '?view=join' && !hash;
export function activityTask(location:Pick<Location,'pathname'|'search'|'hash'>) {
  if(isJoinPage(location))return '報名';
  const path=location.pathname.replace(/^\/g\/g_[a-f0-9]{32}\//,'/');
  const q=new URLSearchParams(location.search);
  if(path==='/beta/inbox'&&q.has('event')&&q.get('tab')==='todo')return '查看待辦';
  if(path==='/beta/activities/new'&&q.has('copyFrom'))return '再辦一次';
  if(!/^\/beta\/activities\/[a-zA-Z0-9_-]{1,80}(?:\/(?:edit|claims|invitations))?$/.test(path))return '';
  if(path.endsWith('/edit'))return '編輯活動';
  if(path.endsWith('/claims'))return '認領代報';
  if(path.endsWith('/invitations'))return '管理邀請';
  const preset=q.get('preset');
  if(q.get('view')==='finance'&&preset==='report')return '申報付款';
  if(q.get('view')!=='roster')return '';
  if(q.get('mode')==='conditions')return '確認安排';
  if(q.get('mode')==='attendance')return preset==='onsite'?'現場補錄':'核對出席';
  if(q.get('mode')==='signup')return preset==='party'?'新增同行':preset==='tentative'?'登記待確認':'';
  return preset==='withdraw'?'退出報名':'';
}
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
