const retries = new Map<string, Promise<void>>();
function retryStylesheet(original: HTMLLinkElement) {
  const pending = retries.get(original.href);
  if (pending) return pending;
  const stylesheet = original.cloneNode(false) as HTMLLinkElement;
  const attempt = new Promise<void>((resolve, reject) => {
    stylesheet.addEventListener('load', () => resolve(), { once: true });
    stylesheet.addEventListener('error', () => { stylesheet.remove(); reject(Error('頁面樣式未能載入，請重新整理後重試。')); }, { once: true });
    document.head.append(stylesheet);
  });
  retries.set(original.href, attempt);
  void attempt.catch(() => { if (retries.get(original.href) === attempt) retries.delete(original.href); });
  return attempt;
}

/** Vite remembers failed preload dependencies. Retry the failed CSS itself
 * before letting a later page load reuse that dependency entry. */
export function withRecoverablePageStyles<T>(load: () => Promise<T>) {
  const failed = new Map<string, HTMLLinkElement>();
  return async () => {
    await Promise.all([...failed.values()].map(retryStylesheet));
    failed.clear();
    const existing = new Set(document.querySelectorAll('link[rel=stylesheet]'));
    const capture = (event: Event) => {
      if (event.target instanceof HTMLLinkElement && event.target.rel === 'stylesheet' && !existing.has(event.target)) failed.set(event.target.href, event.target);
    };
    document.addEventListener('error', capture, true);
    try { return await load(); }
    catch (error) { for (const stylesheet of failed.values()) stylesheet.remove(); throw error; }
    finally { document.removeEventListener('error', capture, true); }
  };
}
