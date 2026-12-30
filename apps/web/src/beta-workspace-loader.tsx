import { createContext, useContext, useMemo, useEffect, useState, type ComponentType } from 'react';
import type { ActivityView, Viewer } from '@qgroup/contracts';
import { Avatar } from './beta-avatar';
import { Failure, LoadingNotice } from './shared';
import { useQuery } from '@tanstack/react-query';
import { scopedHttp } from './http';

type Props={eventId:string;hasPlaylist?:boolean;viewer:Viewer;capabilities?:ActivityView['capabilities']};
// Reuse only the faces already visible to this viewer on the current activity.
const Self=createContext<string|undefined>(undefined);
export function useWorkspaceSelf(){return useContext(Self);}
const Faces=createContext<ReadonlyMap<string,string|undefined>>(new Map());
const RemovedPeople=createContext<ReadonlySet<string>>(new Set());
export function useRemovedWorkspacePeople(){return useContext(RemovedPeople);}
export function WorkspaceAvatar({person,size}:{person:{id:string;name:string};size:number}) {
  const faces=useContext(Faces);
  return <Avatar name={person.name} url={faces.get(person.id)} size={size}/>;
}
const loaders = {
  rooms: () => import('./beta-activity-rooms').then(module => module.default),
  songs: () => import('./activity-playlist').then(module => module.ActivityPlaylistSection),
  settlement: () => import('./beta-activity-settlement').then(module => module.default),
  finance: () => import('./beta-activity-finance').then(module => module.default),
  history: () => import('./beta-activity-history').then(module => module.default),
  roster: () => import('./beta-activity-roster').then(module => module.default),
};

export function BetaWorkspaceLoader({kind,people,...props}:Props & {kind:keyof typeof loaders;people?:readonly {id:string;avatarUrl?:string;isMe?:boolean;accessState?:string}[]}) {
  const faces=useMemo(()=>new Map(people?.map(p=>[p.id,p.avatarUrl])),[people]);
  const access=useQuery({queryKey:['private',props.viewer.scope,'activity-roster',props.eventId,'access','connections',props.viewer.authenticated?props.viewer.musicEpoch:0],enabled:kind==='rooms',staleTime:30000,refetchInterval:60000,
    queryFn:({signal})=>scopedHttp(props.viewer).requestContract('GET /api/v2/activities/:id/roster',{params:{id:props.eventId},query:{includeAccess:'1',...(props.viewer.authenticated?{connections:'1' as const}:{})},signal})});
  const removed=useMemo(()=>{
    const current=new Set(people?.map(p=>p.id));
    return new Set((access.data?.participants??people??[]).filter(p=>current.has(p.id)&&p.accessState==='removed').map(p=>p.id));
  },[people,access.data]);
  const [attempt,setAttempt]=useState(0),[result,setResult]=useState<{Component?:ComponentType<Props>;error?:Error}>({});
  useEffect(()=>{
    let active=true;
    const source=loaders[kind]();
    const label={rooms:'分房',songs:'歌單',settlement:'結算',finance:'收付款',history:'活動歷史',roster:'活動資料'}[kind];
    void source.then(Component=>{if(active)setResult({Component});},()=>{if(active)setResult({error:new Error(label+'未能載入，請重新讀取。')});});
    return ()=>{active=false;};
  },[kind,attempt]);
  if(result.error)return <Failure error={result.error} retry={()=>{setResult({});setAttempt(value=>value+1);}}/>;
  const Component=result.Component;
  return <>{kind==='rooms'&&access.error&&<Failure error={access.error} retry={()=>void access.refetch()}/>}{Component?<Faces.Provider value={faces}><RemovedPeople.Provider value={removed}><Self.Provider value={people?.find(p=>p.isMe)?.id}><Component {...props} hasPlaylist={kind==='rooms'&&access.isSuccess&&access.data.hasPlaylist}/></Self.Provider></RemovedPeople.Provider></Faces.Provider>:<LoadingNotice>正在載入{{rooms:'分房',songs:'歌單',settlement:'結算',finance:'收付款',history:'活動歷史',roster:'活動資料'}[kind]}…</LoadingNotice>}</>;
}
