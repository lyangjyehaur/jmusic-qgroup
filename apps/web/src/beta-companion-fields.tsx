import { ChevronDown } from 'lucide-react';
import { BetaInput, BetaTextarea } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { uiText } from './language';
import './beta-companion-fields.css';

type Guest={name:string;note:string;payerKind:'manager'|'self'};

export function CompanionFields({person,index,disabled,change,prefix='signup',inline=false}:{
  prefix?:string;inline?:boolean;person:Guest;index:number;disabled:boolean;change:(patch:Partial<Guest>)=>void;
}){
  return <div className="beta-guest-fields">
    <label>{inline?'同行稱呼':'稱呼'}<BetaInput id={prefix+'-name-'+index} autoComplete="off" required maxLength={48} value={person.name}
      autoFocus={inline&&!person.name} disabled={disabled} onChange={e=>change({name:e.target.value})}/></label>
    <details open={!!person.note||person.payerKind==='self'||undefined}>
      <summary>{person.payerKind==='manager'?'由我付款':'同行自行付款'} · 公開備註<ChevronDown className="icon" aria-hidden/></summary>
      <div className="row"><span>付款方式</span>
        <BetaSelect label="付款方式" value={person.payerKind} disabled={disabled}
          options={[[ 'manager',uiText('由我付款') ],['self',uiText('同行自行付款')]]} onChange={payerKind=>change({payerKind})}/>
      </div>
      <label>公開備註<BetaTextarea rows={2} id={prefix+'-note-'+index} maxLength={100}
        value={person.note} disabled={disabled} onChange={e=>change({note:e.target.value})}/></label>
    </details>
  </div>;
}
