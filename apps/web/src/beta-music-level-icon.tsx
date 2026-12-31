import { Heart, Headphones, Music, Music2 } from 'lucide-react';

export function MusicLevelIcon({level}:{level:number|undefined}) {
  const Icon=level===4?Heart:level===3?Headphones:level===2?Music:Music2;
  return <Icon aria-hidden="true" size={15} strokeWidth={1.8} fill={level===4?'currentColor':'none'}/>;
}
