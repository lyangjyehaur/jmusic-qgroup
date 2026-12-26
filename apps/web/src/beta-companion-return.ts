import { useCallback } from 'react';
import { useLocation, useNavigate } from './router';
import { betaActivities } from './beta-navigation';

export function useCompanionReturn(id:string){
  const navigate=useNavigate(),location=useLocation();
  return useCallback(()=>{
    if(location.state?.companionFrom===id)void navigate(-1);
    else void navigate(betaActivities+'/'+encodeURIComponent(id),{replace:true,state:location.state});
  },[navigate,location.state,id]);
}
