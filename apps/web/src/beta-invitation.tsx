import {useState,type ReactNode} from 'react';
import {Check,Copy} from 'lucide-react';
import {BetaPersonalPage} from './beta-personal-page';
import {BetaButton} from './beta-ui';
import {LegacyLocalGuard} from './legacy-local-guard';
import {MemberAccess,type Member} from './member-access';
import {BetaDialog} from './beta-dialog';
import {useBetaReturn} from './beta-return';
import {betaPersonalReturn} from './beta-personal-navigation';
import {Link,useHref,useLocation,useParams} from './router';
import './beta-invitation.css';

export function InvitationPage({title,children}:{title:string;children:(viewer:Member)=>ReactNode}){
  const location=useLocation(),{id='',token}=useParams();
  const from=betaPersonalReturn(location.state?.betaFrom,'/beta/activities/'+encodeURIComponent(id)+'#participants');
  const close=useBetaReturn(from);
  // Only the manager sees activity details. Token links render their limited preview alone.
  if(!token)return <BetaDialog title={title} onClose={close} closeLabel="關閉" className="beta-invite-dialog">
    <MemberAccess>{viewer=><LegacyLocalGuard key={viewer.scope+id}>
      <div className="beta-invitation">{children(viewer)}</div>
    </LegacyLocalGuard>}</MemberAccess>
  </BetaDialog>;
  return <BetaPersonalPage title={title} legacy={location.pathname.slice(5)+location.search}>
    {viewer=><LegacyLocalGuard><div className="beta-invitation">{children(viewer)}</div></LegacyLocalGuard>}
  </BetaPersonalPage>;
}

export function PrivateLink({to,label}:{to:string;label:string}){
  const href=useHref(to),location=useLocation();
  const url=new URL(href,window.location.origin).href;
  const [result,setResult]=useState<'copied'|'manual'>();
  async function copy(){
    try{await navigator.clipboard.writeText(url);setResult('copied');}
    catch{setResult('manual');}
  }
  return <div className="private-link">
    <div className="row">
      <Link className="quiet" to={to} state={{betaFrom:location.pathname+location.search}}>{label}</Link>
      <BetaButton variant="secondary" onClick={()=>void copy()}>
        {result==='copied'?<Check className="icon"/>:<Copy className="icon"/>}
        <span aria-live="polite">{result==='copied'?'已複製':'複製連結'}</span>
      </BetaButton>
    </div>
    {result==='manual'&&<label>請手動複製連結<input readOnly value={url} onFocus={e=>e.target.select()}/></label>}
  </div>;
}
