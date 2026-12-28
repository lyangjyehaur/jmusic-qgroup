import { betaActivities } from './beta-navigation';
import { useBetaReturn } from './beta-return';

export function useCompanionReturn(id:string){
  return useBetaReturn(betaActivities+'/'+encodeURIComponent(id),'companion',id);
}
