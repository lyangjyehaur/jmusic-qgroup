import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';
import { useSheetDrag } from './beta-sheet-drag';
import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';

// Portal into the themed shell, outside animated pages and disabled fieldsets.
export const BetaSurface = createContext<RefObject<HTMLDivElement|null>|null>(null);

export function BetaDialog({title, heading, children, onClose, closeLabel, footer, locked=false,returnFocus,className}:{
  title:string; heading?:ReactNode; children:ReactNode; onClose:()=>void; closeLabel:string; footer?:ReactNode; locked?:boolean;returnFocus?:RefObject<HTMLElement|null>;className?:string;
}) {
  const container=useContext(BetaSurface);
  // A dialog restored with the page can mount before the shell's ref is attached.
  // Explicit null keeps the portal waiting instead of falling back to document.body.
  const [portalContainer,setPortalContainer]=useState<HTMLElement|null|undefined>(null);
  useEffect(()=>{setPortalContainer(container?container.current:undefined);},[container]);
  const [popup,setPopup]=useState<HTMLDivElement|null>(null);
  const drag=useSheetDrag(popup,locked);
  useLayoutEffect(()=>{
    const viewport=window.visualViewport,el=popup;
    if(!viewport||!el)return;
    // On mobile the layout viewport may still include the software keyboard.
    const sync=()=>{
      el.toggleAttribute('data-short',viewport.height<440);
      el.style.setProperty('--beta-visible-height',viewport.height+'px');
      el.style.setProperty('--beta-visible-top',viewport.offsetTop+'px');
    };
    sync();
    viewport.addEventListener('resize',sync);
    viewport.addEventListener('scroll',sync);
    return ()=>{viewport.removeEventListener('resize',sync);viewport.removeEventListener('scroll',sync);};
  },[popup]);
  return <Dialog.Root open disablePointerDismissal onOpenChange={(open,details)=>{
    if(locked)details.cancel();
    // Select portals share the themed shell. Escape belongs to the open select
    // even when its keyboard focus has not moved off the trigger yet.
    else if(!open&&details.reason==='escape-key'&&container?.current?.querySelector('.beta-options[data-open]'))details.cancel();
    else if(!open)onClose();
  }}>
    <Dialog.Portal container={portalContainer}>
      <Dialog.Backdrop className="beta-backdrop"/>
      <Dialog.Popup ref={setPopup} aria-busy={locked||undefined} className={['beta-dialog',className].filter(Boolean).join(' ')} finalFocus={returnFocus}>
        <div className="row beta-dialog-heading" {...drag}>
          <Dialog.Title className={heading?'sr-only':undefined}>{title}</Dialog.Title>
          {heading}
          <Dialog.Close className="quiet circle" aria-label={closeLabel} disabled={locked}><X className="icon"/></Dialog.Close>
        </div>
        <div className="beta-dialog-body">{children}</div>
        {footer&&<div className="beta-dialog-actions">{footer}</div>}
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}
