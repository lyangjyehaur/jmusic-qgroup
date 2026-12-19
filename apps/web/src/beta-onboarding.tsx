import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BetaBack, BetaShell } from './beta-shell';
import { WelcomePage } from './onboarding';
import { onboardingReturn } from './onboarding-path';
import './beta-access.css';
import './beta-onboarding.css';

export default function BetaWelcome() {
  const [params]=useSearchParams();
  const location=useLocation(),navigate=useNavigate();
  const returnTo=onboardingReturn(params.get('returnTo')??'/beta/activities');
  const rosterReturn=/^\/beta\/activities\/[^/?#]+(?:\?[^#]*)?#participant-.+/.test(returnTo);
  return <BetaShell focusPage legacy={'/welcome?'+new URLSearchParams({returnTo})}>
    <BetaBack to={returnTo} label="成分設定">返回</BetaBack>
    <div className="beta-onboarding"><WelcomePage returnAfterMusic={rosterReturn} onReturn={(destination,scope)=>{
      if(location.state?.betaFrom===destination&&location.state?.betaRosterReturn===scope)void navigate(-1);
      else void navigate(destination,{replace:true});
    }}/></div>
  </BetaShell>;
}
