import type { ActivityRoster } from '@qgroup/contracts';
import type { z } from 'zod';

type Participant=z.infer<typeof ActivityRoster>['participants'][number];

/** Roster position follows signup order. Never rearrange the cached roster. */
export function cardFaces<T extends Pick<Participant,'position'|'name'|'avatarUrl'|'status'|'isGuest'>>(
  people:readonly T[], owner?:string, ownerAvatar?:string,
){
  const seen=new Set<string>();
  if(ownerAvatar)seen.add(ownerAvatar);
  return people.filter(p=>p.status==='confirmed')
    .sort((a,b)=>b.position-a.position)
    .filter(p=>{
      if(p.avatarUrl){
        if(seen.has(p.avatarUrl))return false;
        seen.add(p.avatarUrl);
      }else if(!p.isGuest&&p.name===owner)return false;
      return true;
    }).slice(0,4);
}
