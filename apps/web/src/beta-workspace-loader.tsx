import { useEffect, useState, type ComponentType } from 'react';
import type { Viewer } from '@qgroup/contracts';
import { Failure, LoadingNotice } from './shared';

type Props={eventId:string;viewer:Viewer};
export function BetaWorkspaceLoader({kind,...props}:Props & {kind:'rooms'|'songs'}) {
  const [attempt,setAttempt]=useState(0),[result,setResult]=useState<{Component?:ComponentType<Props>;error?:Error}>({});
  useEffect(()=>{
    let active=true;
    const source=kind==='rooms'?import('./beta-activity-rooms').then(module=>module.default):import('./activity-playlist').then(module=>module.ActivityPlaylistSection);
    void source.then(Component=>{if(active)setResult({Component});},()=>{if(active)setResult({error:new Error(kind==='rooms'?'分房未能載入，請重新讀取。':'歌單未能載入，請重新讀取。')});});
    return ()=>{active=false;};
  },[kind,attempt]);
  if(result.error)return <Failure error={result.error} retry={()=>{setResult({});setAttempt(value=>value+1);}}/>;
  const Component=result.Component;
  return Component?<Component {...props}/>:<LoadingNotice>{kind==='rooms'?'正在載入分房…':'正在載入歌單…'}</LoadingNotice>;
}
