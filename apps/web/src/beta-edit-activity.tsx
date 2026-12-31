import { useSession } from './shared';
import { ManagementEntry } from './beta-management-entry';
import { useParams } from 'react-router-dom';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaArrangementEditor } from './activity-drafts';
import { LegacyLocalGuard } from './legacy-local-guard';
import { betaActivities } from './beta-navigation';
import './beta-activities.css';

export default function BetaEditActivity(){
  const viewer=useSession().data;
  const {id=''}=useParams(),base=betaActivities+'/'+encodeURIComponent(id);
  return <BetaShell focusPage legacy={'/activities/'+encodeURIComponent(id)+'/arrangements'}>
    <div className="compose"><BetaBack to={base} label="編輯活動">返回活動</BetaBack>
      {viewer&&<ManagementEntry viewer={viewer} id={id}><LegacyLocalGuard><BetaArrangementEditor id={id}/></LegacyLocalGuard></ManagementEntry>}
    </div>
  </BetaShell>;
}
