import { createContext, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export const BetaSurface = createContext(false);

export function BetaDialog({title, children, onClose, closeLabel, footer, locked=false}:{
  title:string; children:ReactNode; onClose:()=>void; closeLabel:string; footer?:ReactNode; locked?:boolean;
}) {
  const ref=useRef<HTMLDialogElement>(null);
  const heading=useId();
  useLayoutEffect(()=>{
    const element=ref.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  return <dialog className="beta-dialog" ref={ref} aria-labelledby={heading}
    onCancel={e=>{e.preventDefault();if(!locked)onClose();}}>
    <div className="row"><h2 id={heading}>{title}</h2>
      <button type="button" className="quiet circle" aria-label={closeLabel} disabled={locked} onClick={onClose}><X className="icon"/></button>
    </div>
    <div className="beta-dialog-body">{children}</div>
    {footer&&<div className="beta-dialog-actions">{footer}</div>}
  </dialog>;
}
