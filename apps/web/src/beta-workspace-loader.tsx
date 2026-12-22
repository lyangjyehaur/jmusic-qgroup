import { createContext, useContext, useMemo, useEffect, useState, type ComponentType } from 'react';
import type { Viewer } from '@qgroup/contracts';
import { Avatar } from './beta-avatar';
import { Failure, LoadingNotice } from './shared';

type Props={eventId:string;viewer:Viewer};
// Reuse only the faces already visible to this viewer on the current activity.
const Faces=createContext<ReadonlyMap<string,string|undefined>>(new Map());
const RemovedPeople=createContext<ReadonlySet<string>>(new Set());
export function useRemovedWorkspacePeople(){return useContext(RemovedPeople);}
export function WorkspaceAvatar({person,size}:{person:{id:string;name:string};size:number}) {
  const faces=useContext(Faces);
  return <Avatar name={person.name} url={faces.get(person.id)} size={size}/>;
}
export function BetaWorkspaceLoader({kind,people,...props}:Props & {kind:'rooms'|'songs';people?:readonly {id:string;avatarUrl?:string;accessState?:string}[]}) {
  const faces=useMemo(()=>new Map(people?.map(p=>[p.id,p.avatarUrl])),[people]);
  const removed=useMemo(()=>new Set(people?.filter(p=>p.accessState==='removed').map(p=>p.id)),[people]);
  const [attempt,setAttempt]=useState(0),[result,setResult]=useState<{Component?:ComponentType<Props>;error?:Error}>({});
  useEffect(()=>{
    let active=true;
    const source=kind==='rooms'?import('./beta-activity-rooms').then(module=>module.default):import('./activity-playlist').then(module=>module.ActivityPlaylistSection);
    void source.then(Component=>{if(active)setResult({Component});},()=>{if(active)setResult({error:new Error(kind==='rooms'?'分房未能載入，請重新讀取。':'歌單未能載入，請重新讀取。')});});
    return ()=>{active=false;};
  },[kind,attempt]);
  if(result.error)return <Failure error={result.error} retry={()=>{setResult({});setAttempt(value=>value+1);}}/>;
  const Component=result.Component;
  return Component?<Faces.Provider value={faces}><RemovedPeople.Provider value={removed}><Component {...props}/></RemovedPeople.Provider></Faces.Provider>:<LoadingNotice>{kind==='rooms'?'正在載入分房…':'正在載入歌單…'}</LoadingNotice>;
}
