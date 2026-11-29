import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CloseIcon, IconButton, Toast } from 'yahha-ui';
import { uiText } from './language';
import { operationMessages, type OperationMessage } from './operation-message';
import './operation-toast.css';

function OperationToast({ message }: { message: OperationMessage }) {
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
  return <div className="operation-toast-item" data-tone={message.tone}
    onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <Toast open title={message.text} tone={message.tone} onClose={close} className="operation-toast"/>
    <IconButton variant="ghost" size="sm" aria-label={uiText('關閉提示')} title={uiText('關閉提示')} className="operation-toast-close" onClick={close}><CloseIcon size="sm"/></IconButton>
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
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], dialog[open]')).filter(node => !node.closest('[aria-hidden="true"], [inert], [hidden]'));
      setHost(dialogs.at(-1) ?? document.querySelector('.app-theme') ?? document.body);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-hidden', 'inert', 'open', 'hidden']});
    return () => observer.disconnect();
  }, []);
  return host && messages.length ? createPortal(<div className="kimi operation-toast-host" aria-label={uiText('操作提示')}>{messages.map(message => <OperationToast key={message.id} message={message}/>)}</div>, host) : null;
}
