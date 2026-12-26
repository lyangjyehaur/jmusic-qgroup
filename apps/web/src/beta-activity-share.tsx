import { useBetaReturn } from './beta-return';
import { ArrowLeft } from 'lucide-react';
import { useLocation, useParams } from './router';
import { BetaShell } from './beta-shell';
import { BetaButton } from './beta-ui';
import { betaActivities } from './beta-navigation';
import { betaShareReturn } from './beta-share-navigation';
import { ActivityShareContent } from './activity-access';
import { Failure, LoadingNotice, useSession } from './shared';
import './beta-activity-share.css';

export default function BetaActivityShare(){
  const {id=''}=useParams(),location=useLocation(),session=useSession();
  const base=betaActivities+'/'+encodeURIComponent(id),from=betaShareReturn(location.state?.betaShareFrom,base);
  const back=useBetaReturn(from,'share');
  return <BetaShell focusPage legacy={'/activities/'+encodeURIComponent(id)+'/share'+location.search}>
    <div className="beta-share">
      <div className="row top"><BetaButton variant="quiet" onClick={back}><ArrowLeft className="icon"/>回到活動</BetaButton><h1>分享活動</h1></div>
      {session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:session.data?<ActivityShareContent beta key={session.data.scope+':'+id} viewer={session.data} id={id}/>:<LoadingNotice>正在確認帳號…</LoadingNotice>}
    </div>
  </BetaShell>;
}
