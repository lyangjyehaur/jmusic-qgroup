import {expect,it} from 'vitest';
import {cardFaces} from './beta-card-faces';

it('shows recent confirmed signups without repeating the host, another face or prioritizing self',()=>{
  const people=Array.from({length:9},(_,i)=>({
    position:i+1,name:'p'+i,avatarUrl:'url'+i,status:i===8?'waiting' as const:'confirmed' as const,isGuest:false,isMe:i===0,
  }));
  people[5]!.avatarUrl='url6';
  const before=structuredClone(people);
  expect(cardFaces(people,'host','url7').map(p=>p.position)).toEqual([7,5,4,3]);
  expect(people).toEqual(before);
  expect(cardFaces([{...people[0]!,avatarUrl:''}],'p0')).toEqual([]);
});
