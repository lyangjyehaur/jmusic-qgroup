import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const positions=new Map<string,{y:number;href:string|undefined;index:number;returnId?:string}>();
function matchingLinks(href:string){
  const url=new URL(href);
  if(url.origin!==location.origin)return [];
  // The group-aware router has already encoded the base path on the anchor.
  const selector=[url.href,url.pathname+url.search+url.hash].map(value=>'.beta-app a[href="'+CSS.escape(value)+'"]').join(',');
  const exact=Array.from(document.querySelectorAll<HTMLAnchorElement>(selector));
  return exact.length?exact:Array.from(document.querySelectorAll<HTMLAnchorElement>('.beta-app a')).filter(a=>a.href===href);
}

export function returningToClaimLink(scope:string,locationKey:string){
  const href=positions.get(scope+':'+locationKey)?.href;
  return !!href&&new URL(href).pathname.endsWith('/claims');
}

export function hasBetaListPosition(scope:string,locationKey:string){
  return positions.has(scope+':'+locationKey);
}

export function useBetaListPosition(ready:boolean,scope:string,waitForLink=false){
  const location=useLocation(),navigation=useNavigationType(),key=scope+':'+location.key;
  const returning=navigation==='POP'&&hasBetaListPosition(scope,location.key);
  useLayoutEffect(()=>{
    if(!ready)return;
    const saved=positions.get(key);
    const restore=()=>{if(saved){
      const link=saved.href?matchingLinks(saved.href)[saved.index]:null;
      const details=link?.closest('details');
      if(details)details.open=true;
      window.scrollTo(0,saved.y);
      (link??(saved.returnId?document.getElementById(saved.returnId):null))?.focus({preventScroll:true});
    }};
    // A closed popover unmounts its links. Restore its trigger as soon as it exists.
    const targetReady=()=>saved?.href&&(matchingLinks(saved.href)[saved.index]||
      (saved.returnId&&document.getElementById(saved.returnId)));
    // On the personal page the roster must authorize shortcuts afresh.
    // Stop waiting as soon as the user interacts or the saved link returns.
    const root=waitForLink&&saved?.href&&document.querySelector('.beta-app main');
    if(root&&saved?.href&&!targetReady()){
      const events=['pointerdown','keydown','wheel','touchstart'];
      const stop=()=>{
        observer.disconnect();
        window.clearTimeout(timer);
        for(const event of events)window.removeEventListener(event,stop,true);
      };
      const observer=new MutationObserver(()=>{
        if(!targetReady())return;
        stop();
        const active=document.activeElement;
        if(!active||active===document.body||active===root)restore();
      });
      const timer=window.setTimeout(stop,8000);
      for(const event of events)window.addEventListener(event,stop,{capture:true,passive:true});
      observer.observe(root,{childList:true,subtree:true});
      window.scrollTo(0,saved.y);
      return stop;
    }
    restore();
    // A leave dialog may finish its focus cleanup after the destination mounts.
    let frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>{
      const active=document.activeElement;
      if(active===document.body||active?.id==='main'||!active?.isConnected)restore();
    });});
    return ()=>cancelAnimationFrame(frame);
  },[ready,key,waitForLink]);

  // Cards can already be clicked while another section is loading. Capture
  // the departing link immediately, then wait for the list to restore it.
  useLayoutEffect(()=>{
    let target:{href:string;index:number;returnId?:string}|undefined;
    const capture=(event:MouseEvent)=>{
      if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      const link=event.target instanceof Element?event.target.closest<HTMLAnchorElement>('a'):null;if(link?.closest('.beta-app')&&link.target!=='_blank')target={returnId:link.dataset.returnFocus,href:link.href,index:matchingLinks(link.href).indexOf(link)};};
    document.addEventListener('click',capture,true);
    return ()=>{
      document.removeEventListener('click',capture,true);
      positions.delete(key);
      if(positions.size>=40)positions.delete(positions.keys().next().value!);
      const active=document.activeElement;
      positions.set(key,{returnId:target?.returnId,y:window.scrollY,href:target?.href??(active instanceof HTMLAnchorElement?active.href:undefined),index:target?.index??(active instanceof HTMLAnchorElement?matchingLinks(active.href).indexOf(active):0)});
    };
  },[key]);
  return returning;
}
