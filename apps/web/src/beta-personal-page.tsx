import type { ReactNode } from 'react';
import { MemberAccess, type Member } from './member-access';
import { BetaBack, BetaShell } from './beta-shell';
import { betaMe, betaPersonalReturn } from './beta-personal-navigation';
import { useLocation } from './router';
import './beta-personal.css';
import './beta-personal-page.css';

export function BetaPersonalPage({title, legacy, action, children, fallback=betaMe}:{
  title:string; legacy:string; action?:ReactNode; fallback?:string; children:(viewer:Member)=>ReactNode;
}) {
  const location=useLocation();
  const from=betaPersonalReturn(location.state?.betaFrom, fallback);
  return <BetaShell focusPage legacy={legacy}>
    <div className="beta-personal beta-personal-page">
      <BetaBack to={from===location.pathname?betaMe:from} label={null}>返回</BetaBack>
      {action?<div className="row beta-personal-heading"><h1>{title}</h1>{action}</div>:<h1>{title}</h1>}
      <MemberAccess>{viewer=><div className="beta-personal-body" key={viewer.scope}>{children(viewer)}</div>}</MemberAccess>
    </div>
  </BetaShell>;
}
