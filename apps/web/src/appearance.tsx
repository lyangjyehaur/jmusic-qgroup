import { useEffect,useState } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';

import { createWebHttpClient } from './http';
import { useAppearance } from './appearance-preferences';
import { afterVisiblePageIdle } from './wallpaper-idle';
import {accountSessionQuery} from './page-session';
import {useGroupPage,usePageHttp} from './group-page-context';
export const appearanceQuery={queryKey:['appearance'],queryFn:({signal}:{signal:AbortSignal})=>createWebHttpClient().requestContract('GET /api/v2/appearance',{signal}),refetchOnWindowFocus:'always' as const};
export function useAppearanceQuery(){const page=useGroupPage(),mode=useQuery({...accountSessionQuery,select:viewer=>viewer.navigationMode??'single_group'}).data;return {...appearanceQuery,enabled:!!page||mode==='single_group',queryFn:({signal}:{signal:AbortSignal})=>page?page.client.http.requestContract('GET /api/v2/groups/:groupId/appearance',{params:{groupId:page.client.id},signal}):appearanceQuery.queryFn({signal})};}
type Frame={id:string;objectURL:string;portrait:boolean};
export function WallpaperLayer(){
  const appearanceQuery=useAppearanceQuery(),http=usePageHttp();
  const client=useQueryClient();
  useEffect(()=>{let channel:BroadcastChannel;try{channel=new BroadcastChannel('qgroup:appearance');channel.onmessage=()=>void client.invalidateQueries({queryKey:['appearance']});}catch{return;}return()=>channel.close();},[client]);
  const {value}=useAppearance(),manifest=useQuery({...appearanceQuery,enabled:value.wallpapers&&appearanceQuery.enabled}),[frames,setFrames]=useState<Frame[]>([]),[portrait,setPortrait]=useState(()=>innerHeight>=innerWidth);
  useEffect(()=>{const resize=()=>setPortrait(innerHeight>=innerWidth);window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[]);
  useEffect(()=>{
    setFrames([]);if(!value.wallpapers||!manifest.data?.items.length)return;
    const items=manifest.data.items,seconds=manifest.data.rotateSeconds,reduce=matchMedia('(prefers-reduced-motion: reduce)'),controller=new AbortController(),urls=new Set<string>();
    let timer:ReturnType<typeof setTimeout>|undefined,index=Math.floor(Math.random()*items.length),busy=false,failed=new Set<number>(),cancelIdle:()=>void=()=>{};
    const queue=(next:number)=>{cancelIdle();cancelIdle=afterVisiblePageIdle(()=>void show(next),controller.signal);};
    async function show(next:number){
      if(busy||controller.signal.aborted)return;busy=true;let objectURL='';
      try{
        const item=items[next]!,digest=item.digestURL?.split('/').at(-1);
        const response=digest?await http.requestRaw('GET /api/v2/appearance/walls/:id/image/:digest',{params:{id:item.id,digest},signal:controller.signal}):await http.requestRaw('GET /api/v2/appearance/walls/:id/image',{params:{id:item.id},signal:controller.signal,cache:'no-store'});
        const blob=await response.blob();if(controller.signal.aborted)return;
        objectURL=URL.createObjectURL(blob);urls.add(objectURL);
        const image=new Image();image.src=objectURL;
        let decodeTimer:ReturnType<typeof setTimeout>|undefined;
        let abort:()=>void=()=>{};
        try{await Promise.race([image.decode(),new Promise<never>((_,reject)=>{
          decodeTimer=setTimeout(()=>reject(Error('Image decode timeout')),6000);
          abort=()=>reject(Error('Image decode aborted'));controller.signal.addEventListener('abort',abort,{once:true});
        })]);}finally{clearTimeout(decodeTimer);controller.signal.removeEventListener('abort',abort);}
        if(controller.signal.aborted)return;
        setFrames(previous=>{const keep=previous.slice(-1);for(const frame of previous.slice(0,-1)){URL.revokeObjectURL(frame.objectURL);urls.delete(frame.objectURL);}return[...keep,{id:items[next]!.id,objectURL,portrait:image.naturalHeight>image.naturalWidth}];});index=next;failed.clear();
      }catch{failed.add(next);if(objectURL){URL.revokeObjectURL(objectURL);urls.delete(objectURL);}}
      finally{busy=false;const fallback=items.findIndex((_,i)=>!failed.has(i));if(failed.size&&fallback>=0&&!controller.signal.aborted)queue(fallback);else schedule();}
    }
    function schedule(){if(timer)clearTimeout(timer);if(!controller.signal.aborted&&!reduce.matches&&!document.hidden&&items.length>1)timer=setTimeout(()=>{const next=(index+1+Math.floor(Math.random()*(items.length-1)))%items.length;queue(next);},seconds*1000);}
    const changed=()=>{if(timer)clearTimeout(timer);if(!document.hidden&&!reduce.matches)schedule();};document.addEventListener('visibilitychange',changed);reduce.addEventListener('change',changed);queue(index);
    return()=>{controller.abort();cancelIdle();if(timer)clearTimeout(timer);document.removeEventListener('visibilitychange',changed);reduce.removeEventListener('change',changed);for(const url of urls)URL.revokeObjectURL(url);};
  },[http,value.wallpapers,manifest.data?.revision,manifest.data?.rotateSeconds]);
  if(!value.wallpapers||!frames.length)return null;
  return <div className="wallpaper-layer" aria-hidden="true">{frames.map((frame,index)=><div key={frame.objectURL} data-wallpaper-id={frame.id} className={'wallpaper-frame'+(index===frames.length-1?' current':'')+(frame.portrait!==portrait?' fit':'')} style={{backgroundImage:'url("'+frame.objectURL+'")'}}/>)}</div>;
}
