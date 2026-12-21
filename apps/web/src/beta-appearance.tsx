import { Link, useLocation } from 'react-router-dom';
import { useAppearance } from './appearance-preferences';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton, BetaSegments } from './beta-ui';
import { betaAppearance, betaMe, betaPersonalReturn } from './beta-personal-navigation';
import { useBetaListPosition } from './beta-list-navigation';
import './beta-settings.css';

const themes=['system','light','dark'] as const;
export default function BetaAppearance(){
  const prefs=useAppearance(),location=useLocation();
  useBetaListPosition(true,'appearance');
  const from=betaPersonalReturn(location.state?.betaFrom);
  return <BetaShell focusPage legacy="/me/appearance"><div className="beta-personal beta-settings">
    <BetaBack to={from===betaAppearance?betaMe:from} label={null}>返回</BetaBack><h1>外觀</h1>
    <section className="sheet beta-settings-section" aria-label="明暗模式">
      <h2>明暗模式</h2>
      <BetaSegments label="明暗模式" options={['跟隨系統','淺色','深色']} index={themes.indexOf(prefs.value.theme)} onSelect={index=>prefs.change({theme:themes[index]})}/>
      <p className="beta-settings-hint">立即套用，偏好保存在這個瀏覽器。</p>
    </section>
    {prefs.error && <div className="beta-settings-notice" role="alert"><p>{prefs.error}</p><div className="beta-settings-actions">
      <BetaButton onClick={prefs.retry}>重試保存偏好</BetaButton><BetaButton variant="secondary" onClick={prefs.repair}>保全原偏好後保存</BetaButton>
    </div></div>}
    <Link to="/me/appearance" className="beta-personal-link" state={{betaFrom:betaAppearance}}><span>更多外觀設定</span><span className="beta-personal-link-tail"><small>舊版</small></span></Link>
    <p className="beta-settings-hint">主題色、壁紙與資訊密度。</p>
  </div></BetaShell>;
}
