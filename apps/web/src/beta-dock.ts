import { useLayoutEffect, useRef } from 'react';

// Measure travel from the last reversal, ignoring iOS overscroll. No React
// render or layout change is needed for each scroll event.
export function useBetaDock(pathname:string) {
  const ref=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(!ref.current)return;
    const dock=ref.current;
    const mobile=window.matchMedia('(max-width:730px)');
    let last=0,travel=0,frame=0;
    function position(){
      return Math.max(0,Math.min(window.scrollY,document.documentElement.scrollHeight-window.innerHeight));
    }
    function reveal(){
      dock.removeAttribute('data-hidden');
      last=position();
      travel=0;
    }
    function measure(){
      frame=0;
      const y=position(),delta=y-last;
      last=y;
      if(y<=40 || dock.querySelector(':focus-visible')){reveal();return;}
      if(delta*travel<0)travel=0;
      travel+=delta;
      if(travel<=-10)reveal();
      else if(y>72&&travel>=32){
        dock.setAttribute('data-hidden','');
        travel=0;
      }
    }
    function scroll(){if(mobile.matches&&!frame)frame=requestAnimationFrame(measure);}
    reveal();
    dock.addEventListener('focusin',reveal);
    mobile.addEventListener('change',reveal);
    window.addEventListener('scroll',scroll,{passive:true});
    return ()=>{
      cancelAnimationFrame(frame);
      dock.removeEventListener('focusin',reveal);
      mobile.removeEventListener('change',reveal);
      window.removeEventListener('scroll',scroll);
    };
  },[pathname]);
  return ref;
}
