import { Plus, X } from 'lucide-react';
import { BetaInput, BetaTextarea } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { uiText } from './language';

type Guest={name:string;note:string;payerKind:'manager'|'self'};

export function CompanionFields({person,index,disabled,change,prefix='signup'}:{prefix?:string;person:Guest;index:number;disabled:boolean;change:(patch:Partial<Guest>)=>void}){
  return <div className="beta-guest-fields">
    <label>稱呼<BetaInput id={prefix+'-name-'+index} autoComplete="off" required maxLength={48} value={person.name}
      disabled={disabled} onChange={e=>change({name:e.target.value})}/></label>
    <div className="row"><span>付款方式</span>
      <BetaSelect label="付款方式" value={person.payerKind} disabled={disabled}
        options={[[ 'manager',uiText('由我付款') ],['self',uiText('同行自行付款')]]} onChange={payerKind=>change({payerKind})}/>
    </div>
    <details open={!!person.note||undefined}>
      <summary><Plus className="icon" aria-hidden/><X className="icon" aria-hidden/>公開備註</summary>
      <BetaTextarea aria-label="公開備註" rows={2} id={prefix+'-note-'+index} maxLength={200}
        value={person.note} disabled={disabled} onChange={e=>change({note:e.target.value})}/>
    </details>
  </div>;
}
