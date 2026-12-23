import { createContext, useContext, useMemo, useEffect, useState, type ComponentType } from 'react';
import type { Viewer } from '@qgroup/contracts';
import { Avatar } from './beta-avatar';
import { Failure, LoadingNotice } from './shared';
import { useQuery } from '@tanstack/react-query';
import { scopedHttp } from './http';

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
  const access=useQuery({queryKey:['private',props.viewer.scope,'activity-roster',props.eventId,'access'],enabled:kind==='rooms',staleTime:30000,refetchInterval:60000,
    queryFn:({signal})=>scopedHttp(props.viewer).requestContract('GET /api/v2/activities/:id/roster',{params:{id:props.eventId},query:{includeAccess:'1'},signal})});
  const removed=useMemo(()=>{
    const current=new Set(people?.map(p=>p.id));
    return new Set((access.data?.participants??people??[]).filter(p=>current.has(p.id)&&p.accessState==='removed').map(p=>p.id));
  },[people,access.data]);
  const [attempt,setAttempt]=useState(0),[result,setResult]=useState<{Component?:ComponentType<Props>;error?:Error}>({});
  useEffect(()=>{
    let active=true;
    const source=kind==='rooms'?import('./beta-activity-rooms').then(module=>module.default):import('./activity-playlist').then(module=>module.ActivityPlaylistSection);
    void source.then(Component=>{if(active)setResult({Component});},()=>{if(active)setResult({error:new Error(kind==='rooms'?'分房未能載入，請重新讀取。':'歌單未能載入，請重新讀取。')});});
    return ()=>{active=false;};
  },[kind,attempt]);
  if(result.error)return <Failure error={result.error} retry={()=>{setResult({});setAttempt(value=>value+1);}}/>;
  const Component=result.Component;
  return <>{kind==='rooms'&&access.error&&<Failure error={access.error} retry={()=>void access.refetch()}/>}{Component?<Faces.Provider value={faces}><RemovedPeople.Provider value={removed}><Component {...props}/></RemovedPeople.Provider></Faces.Provider>:<LoadingNotice>{kind==='rooms'?'正在載入分房…':'正在載入歌單…'}</LoadingNotice>}</>;
}
