import { CalendarDays, Disc3, UserRound, UsersRound } from 'lucide-react';

export const betaActivities = '/beta/activities';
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

export const betaMenu=betaNavigation(['activities']);
