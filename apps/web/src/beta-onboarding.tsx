import { useSearchParams } from 'react-router-dom';
import { BetaBack, BetaShell } from './beta-shell';
import { WelcomePage } from './onboarding';
import { onboardingReturn } from './onboarding-path';
import './beta-access.css';
import './beta-onboarding.css';

export default function BetaWelcome() {
  const [params]=useSearchParams();
  const returnTo=onboardingReturn(params.get('returnTo')??'/beta/activities');
  return <BetaShell focusPage legacy={'/welcome?'+new URLSearchParams({returnTo})}>
    <BetaBack to={returnTo} label="成分設定">返回</BetaBack>
    <div className="beta-onboarding"><WelcomePage/></div>
  </BetaShell>;
}
