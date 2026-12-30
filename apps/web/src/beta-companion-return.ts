import { useBetaReturn } from './beta-return';
import { useLocation } from './router';
import { activityViewQuery } from './beta-activity-navigation';

// Browser history only determines the return path, never whether to show a sheet.
export function useRegistrationReturn(id:string){
  const {state,pathname,search}=useLocation();
  const fromList=state?.rosterPanel===id&&state.rosterSearch===search;
  const overview=activityViewQuery(new URLSearchParams(search),'overview').toString();
  const fallback=pathname+(overview?'?'+overview:'')+'#participants';
  return useBetaReturn(fromList?state.betaFrom:fallback,fromList?'page':'companion',id);
}
