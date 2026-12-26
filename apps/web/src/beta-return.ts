import {useCallback} from 'react';
import {useLocation,useNavigate} from './router';

// A labelled return can skip workspace tabs. A direct link or a fresh tab
// has no in-app entry to pop, even if the browser restored location state.
export function useBetaReturn(to:string,kind:'page'|'share'|'companion'='page',eventId?:string){
  const navigate=useNavigate(),{state}=useLocation();
  return useCallback(()=>{
    const matched=kind==='share'?state?.betaShareFrom===to:
      kind==='companion'?!!eventId&&state?.companionFrom===eventId:state?.betaFrom===to;
    const steps=kind==='page'&&Number.isSafeInteger(state?.betaSteps)&&state.betaSteps>0?state.betaSteps:1;
    const index=window.history.state?.idx;
    if(matched&&Number.isSafeInteger(index)&&index>=steps)void navigate(-steps);
    else void navigate(to,{replace:true});
  },[to,kind,eventId,state,navigate]);
}
