import { useLayoutEffect, useRef } from 'react';

/** Follow an inline action through replacement and temporary Base UI locks. */
export function useBetaActionFocus(enabled: boolean, ready: boolean) {
  const pending = useRef<{ target: () => HTMLElement | null; source: Element | null } | null>(null);
  useLayoutEffect(() => {
    if (!enabled || !ready || !pending.current) return;
    const request = pending.current;
    const frame = requestAnimationFrame(() => {
      if (pending.current !== request) return;
      pending.current = null;
      const active = document.activeElement;
      // A user may open another control while a request is in flight.
      if (active !== document.body && active !== request.source) return;
      const target = request.target();
      if (target?.isConnected && !target.matches(':disabled,[aria-disabled="true"]')) {
        target.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  });
  return (target: () => HTMLElement | null) => {
    if (enabled) pending.current = { target, source: pending.current?.source ?? document.activeElement };
  };
}
