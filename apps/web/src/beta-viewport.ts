import { useLayoutEffect, type RefObject } from 'react';

// Mobile webviews may resize either viewport, or move the visual viewport
// over an unchanged page. Never scroll the page when a modal owns the field.
export function useBetaViewport(surface:RefObject<HTMLElement|null>){
  useLayoutEffect(()=>{
    if(!surface.current)return;
    const root=surface.current;
    const mobile=window.matchMedia('(max-width:730px)');
    const viewport=window.visualViewport;
    let frame=0,rest=window.innerHeight;
    function sync(){
      frame=0;
      const field=document.activeElement;
      const editing=field instanceof HTMLElement&&root.contains(field)&&
        field.matches('textarea,input:not([type=checkbox],[type=radio],[type=file],[readonly]),[contenteditable=true]');
      const height=viewport?.height??window.innerHeight;
      if(!editing)rest=window.innerHeight;
      if(!mobile.matches||!editing||viewport&&viewport.scale>1.05){
        root.removeAttribute('data-typing');
        root.style.removeProperty('--keyboard-gap');
        return;
      }
      const top=viewport?.offsetTop??0;
      const gap=Math.max(0,window.innerHeight-height-top);
      const raised=Math.max(gap,rest-height)>96;
      root.toggleAttribute('data-typing',raised);
      root.style.setProperty('--keyboard-gap',gap+'px');
      if(!raised)return;
      const rect=field.getBoundingClientRect();
      if(rect.height>height-32)return;
      if(rect.y<top+8||rect.bottom>top+height-12){
        field.scrollIntoView({block:'center',behavior:'instant'});
      }
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(sync);}
    root.addEventListener('focusin',schedule);
    root.addEventListener('focusout',schedule);
    viewport?.addEventListener('resize',schedule);
    window.addEventListener('resize',schedule);
    mobile.addEventListener('change',schedule);
    schedule();
    return ()=>{
      cancelAnimationFrame(frame);
      root.removeEventListener('focusin',schedule);
      root.removeEventListener('focusout',schedule);
      viewport?.removeEventListener('resize',schedule);
      window.removeEventListener('resize',schedule);
      mobile.removeEventListener('change',schedule);
      root.removeAttribute('data-typing');
      root.style.removeProperty('--keyboard-gap');
    };
  },[surface]);
}
