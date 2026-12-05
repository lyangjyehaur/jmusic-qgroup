import { Children, isValidElement, type ReactNode } from 'react';
import { matchRoutes, type RouteObject } from 'react-router-dom';

/** Inspect existing route elements without rendering providers or guards. */
export function prefetchRoute(routes: RouteObject[], pathname: string) {
  const loads = new Set<() => Promise<unknown>>();
  const collect = (node: ReactNode) => {
    Children.forEach(node, child => {
      if (!isValidElement<{ children?: ReactNode }>(child)) return;
      const component = child.type as { preload?: () => Promise<unknown> };
      if (typeof component.preload === 'function') loads.add(component.preload);
      collect(child.props.children);
    });
  };
  for (const match of matchRoutes(routes, pathname) ?? []) collect(match.route.element);
  return Promise.all([...loads].map(load => load()));
}

/** Only explicit link intent warms code/CSS. No route mount, API or bulk crawl. */
export function bootstrapRoutePrefetch(routes: RouteObject[]) {
  const intent = (event: Event) => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    if (typeof PointerEvent !== 'undefined' && event instanceof PointerEvent && event.pointerType === 'touch') return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType ?? '')) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link || link.hasAttribute('download') || link.target && link.target !== '_self' || link.relList.contains('external')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname === location.pathname) return;
    void prefetchRoute(routes, url.pathname).catch(() => { /* The actual page load retains its normal recovery boundary. */ });
  };
  const events = ['pointerover', 'focusin', 'touchstart'] as const;
  for (const event of events) document.addEventListener(event, intent, { passive: true });
  return () => { for (const event of events) document.removeEventListener(event, intent); };
}
