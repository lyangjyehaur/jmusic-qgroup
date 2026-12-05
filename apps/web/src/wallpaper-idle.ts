/** Wait for visible page content before giving an image network/decoding work.
 * Embedded browsers without requestIdleCallback keep the same readiness checks. */
export function afterVisiblePageIdle(work: () => void, signal: AbortSignal) {
  let stopped = false, idle: number | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  const ready = () => {
    const main = document.querySelector('main');
    return !!main && !document.hidden && ![...main.querySelectorAll('.page-loading,.notice-loading,[aria-busy=true]')].some(element => !element.closest('[inert]') && element.getClientRects().length);
  };
  const clear = () => {
    if (idle !== undefined) window.cancelIdleCallback(idle);
    clearTimeout(timer); idle = undefined; timer = undefined;
  };
  const stop = () => {
    if (stopped) return;
    stopped = true; clear(); observer.disconnect();
    document.removeEventListener('visibilitychange', changed); signal.removeEventListener('abort', stop);
  };
  const run = () => {
    idle = undefined; timer = undefined;
    if (stopped || signal.aborted || !ready()) return;
    stop(); work();
  };
  const changed = () => {
    if (stopped || signal.aborted) return;
    if (!ready()) { clear(); return; }
    if (idle !== undefined || timer !== undefined) return;
    if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run);
    else timer = setTimeout(run, 200);
  };
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-busy'] });
  document.addEventListener('visibilitychange', changed); signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop(); else changed();
  return stop;
}
