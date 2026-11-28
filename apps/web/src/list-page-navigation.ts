import { useEffect, useRef } from 'react';

/** Page changes reveal the replacement list; initial loads and filters keep their position. */
export function useListPageNavigation(page: number, ready: boolean) {
  const list = useRef<HTMLElement>(null), shownPage = useRef(page);
  useEffect(() => {
    if (!ready || shownPage.current === page) return;
    shownPage.current = page;
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView({ block: 'start' });
  }, [page, ready]);
  return list;
}
