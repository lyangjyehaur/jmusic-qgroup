import { useLayoutEffect, useRef } from 'react';

// Move with page scroll distance, clamping overscroll at either boundary.
// Only transform and opacity change; scrolling never re-renders the shell.
export function useBetaDock(pathname:string) {
  const ref=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(!ref.current)return;
    const dock=ref.current;
    const mobile=window.matchMedia('(max-width:730px)');
    const reducedMotion=window.matchMedia('(prefers-reduced-motion:reduce)');
    let last=0,offset=0,distance=1,frame=0;
    function position(){
      return Math.max(0,Math.min(window.scrollY,document.documentElement.scrollHeight-window.innerHeight));
    }
    function paint(){
      const progress=mobile.matches&&!reducedMotion.matches?offset/distance:0;
      dock.style.setProperty('--beta-dock-progress',String(progress));
      dock.toggleAttribute('data-hidden',progress===1);
    }
    function reveal(){
      offset=0;
      last=position();
      paint();
    }
    function resize(){
      distance=Math.max(1,dock.offsetHeight+(parseFloat(getComputedStyle(dock).bottom)||0)+12);
      offset=Math.min(offset,distance);
      last=position();
      paint();
    }
    function reset(){
      resize();
      reveal();
    }
    function measure(){
      frame=0;
      const y=position(),delta=Math.max(40,y)-Math.max(40,last);
      last=y;
      if(!mobile.matches || reducedMotion.matches || y<=40 || dock.querySelector(':focus-visible')){reveal();return;}
      offset=Math.max(0,Math.min(distance,offset+delta));
      paint();
    }
    function scroll(){if(mobile.matches&&!frame)frame=requestAnimationFrame(measure);}
    reset();
    const observer=new ResizeObserver(resize);
    observer.observe(dock);
    dock.addEventListener('focusin',reveal);
    mobile.addEventListener('change',reset);
    reducedMotion.addEventListener('change',reveal);
    window.addEventListener('scroll',scroll,{passive:true});
    window.addEventListener('resize',resize);
    return ()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      dock.removeEventListener('focusin',reveal);
      mobile.removeEventListener('change',reset);
      reducedMotion.removeEventListener('change',reveal);
      window.removeEventListener('scroll',scroll);
      window.removeEventListener('resize',resize);
      dock.style.removeProperty('--beta-dock-progress');
      dock.removeAttribute('data-hidden');
    };
  },[pathname]);
  return ref;
}
