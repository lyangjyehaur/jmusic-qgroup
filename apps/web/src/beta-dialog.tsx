import { createContext, useContext, type ReactNode, type RefObject } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';

// Portal into the themed shell, outside animated pages and disabled fieldsets.
export const BetaSurface = createContext<RefObject<HTMLDivElement|null>|null>(null);

export function BetaDialog({title, children, onClose, closeLabel, footer, locked=false,returnFocus}:{
  title:string; children:ReactNode; onClose:()=>void; closeLabel:string; footer?:ReactNode; locked?:boolean;returnFocus?:RefObject<HTMLElement|null>;
}) {
  const container=useContext(BetaSurface);
  return <Dialog.Root open disablePointerDismissal onOpenChange={(open,details)=>{
    if(locked)details.cancel();
    else if(!open)onClose();
  }}>
    <Dialog.Portal container={container}>
      <Dialog.Backdrop className="beta-backdrop"/>
      <Dialog.Popup className="beta-dialog" finalFocus={returnFocus}>
        <div className="row">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close className="quiet circle" aria-label={closeLabel} disabled={locked}><X className="icon"/></Dialog.Close>
        </div>
        <div className="beta-dialog-body">{children}</div>
        {footer&&<div className="beta-dialog-actions">{footer}</div>}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}
