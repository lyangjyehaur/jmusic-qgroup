import { useRef, useState } from 'react';
import { Copy, MessageCircle } from 'lucide-react';
import { BetaButton } from './beta-ui';
import { BetaDialog } from './beta-dialog';

export function BetaContact({qq}:{qq:string}) {
  const [message,setMessage]=useState('');
  async function copy() {
    try { await navigator.clipboard.writeText(qq); setMessage('已複製'); }
    catch { setMessage('無法複製，請手動選取號碼。'); }
  }
  return <div className="discovery-contact">
    <span>{qq}</span>
    <BetaButton variant="quiet" onClick={copy}><Copy className="icon"/>複製 QQ</BetaButton>
    {message&&<small role="status">{message}</small>}
  </div>;
}

export function MemberContact({name,qq}:{name:string;qq:string}) {
  const [open,setOpen]=useState(false), trigger=useRef<HTMLButtonElement>(null);
  return <>
    <BetaButton ref={trigger} variant="icon" aria-label={'聯絡 '+name} onClick={()=>setOpen(true)}>
      <MessageCircle className="icon" aria-hidden="true"/>
    </BetaButton>
    {open&&<BetaDialog title={name} closeLabel="關閉聯絡方式" onClose={()=>setOpen(false)} returnFocus={trigger}>
      <BetaContact qq={qq}/>
    </BetaDialog>}
  </>;
}
