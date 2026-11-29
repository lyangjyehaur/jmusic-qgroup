import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';

export type OperationTone = 'success' | 'info' | 'error';
export type OperationMessageSetter = (value: SetStateAction<string>, tone?: OperationTone) => void;
export type OperationMessage = { owner: symbol; id: number; text: string; tone: OperationTone };
let messages: OperationMessage[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const publish = () => { for (const listener of listeners) listener(); };
export const operationMessages = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  snapshot: () => messages,
  dismiss(id: number) { messages = messages.filter(message => message.id !== id); publish(); },
  clear() { messages = []; publish(); },
};
function removeOwner(owner: symbol, keepSuccess = false) {
  const next = messages.filter(message => message.owner !== owner || keepSuccess && message.tone === 'success');
  if (next.length !== messages.length) { messages = next; publish(); }
}

/** Keep form state intact when feedback is dismissed; pending payloads never depend on a timer. */
export function useOperationMessage(): [string, OperationMessageSetter] {
  const [message, setValue] = useState('');
  const owner = useRef(Symbol()), current = useRef(''), active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; removeOwner(owner.current, true); };
  }, []);
  const setMessage = useCallback<OperationMessageSetter>((value, tone = 'info') => {
    if (!active.current) return;
    const next = typeof value === 'function' ? value(current.current) : value;
    current.current = next; setValue(next);
    if (next) {
      messages = [...messages.filter(message => message.owner !== owner.current && !(tone === 'success' && message.tone === tone && message.text === next)),
        { owner: owner.current, id: ++nextId, text: next, tone }];
      publish();
    } else removeOwner(owner.current);
  }, []);
  return [message, setMessage];
}
