/** Late route styles occupy the same position as the original early imports.
 * Retained rules keep their existing layer; other rules keep their original
 * specificity. Move links before they load, so retained content cannot flash. */
export function bootstrapPageStyleOrder() {
  const selector = 'link[rel="stylesheet"],style[data-vite-dev-id]';
  const initial = [...document.head.querySelectorAll<HTMLElement>(selector)];
  const anchor = initial.find(element => !element.hasAttribute('data-vendor-shell'));
  if (!anchor) return;
  const seen = new WeakSet<HTMLElement>(initial), pages: HTMLElement[] = [];
  const vendor = (element: HTMLElement) => (element.getAttribute('href') ?? element.dataset.viteDevId ?? '').includes('qgroup-vendor-pages');
  const arrange = () => {
    for (const element of document.head.querySelectorAll<HTMLElement>(selector)) {
      if (seen.has(element)) continue;
      seen.add(element);
      pages.push(element);
    }
    // Stable order within the page styles; vendor rules precede app overrides.
    for (const element of [...pages.filter(vendor), ...pages.filter(element => !vendor(element))]) {
      if (element.isConnected) document.head.insertBefore(element, anchor);
    }
  };
  // New imports (including retained recovery editors) use Vite's normal loader.
  // This observer changes placement only, never requests, caching or ownership.
  const observer = new MutationObserver(records => {
    if (records.some(record => [...record.addedNodes].some(node => node instanceof HTMLElement && node.matches(selector) && !seen.has(node)))) arrange();
  });
  observer.observe(document.head, { childList: true });
}
