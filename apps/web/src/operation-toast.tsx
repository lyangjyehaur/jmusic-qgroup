import { BetaButton } from './beta-ui';
import { Check, CircleAlert, Info, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CloseIcon, IconButton, Toast } from 'yahha-ui';
import { uiText } from './language';
import { operationMessages, type OperationMessage } from './operation-message';
import './operation-toast.css';

function OperationToast({ message, beta }: { message: OperationMessage; beta:boolean }) {
  const [hovered, setHovered] = useState(false), [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const close = () => operationMessages.dismiss(message.id);
  useEffect(() => {
    if (message.tone !== 'success' || paused) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(() => operationMessages.dismiss(message.id), 4500);
    };
    schedule(); document.addEventListener('visibilitychange', schedule);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', schedule); };
  }, [message.id, message.tone, paused]);
  const SymbolIcon=message.tone==='success'?Check:message.tone==='error'?CircleAlert:Info;
  return <div className="operation-toast-item" data-tone={message.tone}
    onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    {beta?<><SymbolIcon aria-hidden="true" className="icon"/>
      <span className="operation-toast" role={message.tone==='error'?'alert':'status'}>{message.text}</span>
      <BetaButton variant="icon" aria-label="關閉提示" onClick={close}><X className="icon"/></BetaButton>
    </>:<><Toast open title={message.text} tone={message.tone} onClose={close} className="operation-toast"/>
    <IconButton variant="ghost" size="sm" aria-label={uiText('關閉提示')} title={uiText('關閉提示')} className="operation-toast-close" onClick={close}><CloseIcon size="sm"/></IconButton></>}
  </div>;
}

/** One stack, including inside modal focus/inert boundaries. No toast takes keyboard focus. */
export function OperationToasts() {
  const messages = useSyncExternalStore(operationMessages.subscribe, operationMessages.snapshot);
  const [host, setHost] = useState<Element | null>(null);
  const client = useQueryClient();
  useEffect(() => {
    let previous = client.getQueryData<{scope: string; musicEpoch?: number}>(['session']);
    return client.getQueryCache().subscribe(() => {
      const next = client.getQueryData<typeof previous>(['session']);
      if (previous && next && (previous.scope !== next.scope || previous.musicEpoch !== next.musicEpoch)) operationMessages.clear();
      if (next) previous = next;
    });
  }, [client]);
  useLayoutEffect(() => {
    const update = () => {
      // Base UI also marks action menus as dialogs. A toast inside one covers its actions.
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], dialog[open]')).filter(node =>
        !node.matches('.beta-workspace-popover') && !node.closest('[aria-hidden="true"], [inert], [hidden]'));
      setHost(dialogs.at(-1) ?? document.querySelector('.beta-app') ?? document.querySelector('.app-theme') ?? document.body);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-hidden', 'inert', 'open', 'hidden']});
    return () => observer.disconnect();
  }, []);
  const beta=!!host?.closest('.beta-app');
  const stack=useRef<HTMLDivElement>(null);
  const visible=messages.length>0;
  useLayoutEffect(() => {
    const el=stack.current;
    if(!beta||!el||!host)return;
    // Keep the close button in the modal's focus scope. The top layer escapes
    // the sheet's transform, clipping and scroll without moving focus.
    if(host.matches('[role="dialog"], dialog[open]')){
      if(typeof el.showPopover==='function'&&el.isConnected){
        el.setAttribute('popover','manual');
        el.showPopover();
      }else host.setAttribute('data-fixed-toast','');
    }
    const viewport=window.visualViewport;
    const sync=()=>{
      if(!viewport)return;
      el.style.setProperty('--toast-top',viewport.offsetTop+'px');
      el.style.setProperty('--toast-height',viewport.height+'px');
    };
    sync();
    viewport?.addEventListener('resize',sync);
    viewport?.addEventListener('scroll',sync);
    return ()=>{
      viewport?.removeEventListener('resize',sync);
      viewport?.removeEventListener('scroll',sync);
      el.removeAttribute('popover');
      host.removeAttribute('data-fixed-toast');
    };
  },[beta,host,visible]);
  useLayoutEffect(() => {
    if (beta || !(host instanceof HTMLElement) || !host.matches('[role="dialog"], dialog[open]')) return;
    // Wrapped titles and mobile safe areas can make the dialog header taller.
    const headers = Array.from(host.querySelectorAll<HTMLElement>(':scope > [class*="dialogTitle"], :scope > [class*="dialogClose"], :scope > [class*="dialogDescription"], :scope > header, :scope > h1, :scope > h2'));
    const update = () => {
      const origin = host.getBoundingClientRect().top + host.clientTop - host.scrollTop;
      const end = Math.max(0, ...headers.map(element => element.getBoundingClientRect().bottom - origin));
      const value = `${Math.ceil(end)}px`;
      if (host.style.getPropertyValue('--operation-toast-dialog-header-end') !== value) host.style.setProperty('--operation-toast-dialog-header-end', value);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host); headers.forEach(element => observer.observe(element));
    return () => { observer.disconnect(); host.style.removeProperty('--operation-toast-dialog-header-end'); };
  }, [host,beta]);
  return host && visible ? createPortal(<div ref={stack} className={beta?'beta-toasts':'kimi operation-toast-host'} aria-label={uiText('操作提示')}>{messages.map(message => <OperationToast key={message.id} message={message} beta={beta}/>)}</div>, host) : null;
}
