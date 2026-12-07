import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { TabNavigation } from './kimi-ui';
import { uiText } from './language';

export function ActivityBrowseTabs({ value, onChange, compact = false }: { value: string; onChange?: (value: string) => void; compact?: boolean }) {
  const location = useLocation();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = root.current?.querySelector<HTMLElement>('.yj-tabs-list');
    if (!list) return;
    function revealSelected() {
      const selected = list!.querySelector<HTMLElement>('[aria-current="page"]');
      if (!selected) return;
      const frame = list!.getBoundingClientRect(), tab = selected.getBoundingClientRect();
      if (tab.right > frame.right) list!.scrollLeft += tab.right - frame.right + 8;
      else if (tab.left < frame.left) list!.scrollLeft += tab.left - frame.left - 8;
    }
    // The first ResizeObserver delivery follows layout. Reading immediately
    // during mount would force the entire newly rendered list to lay out.
    const observer = new ResizeObserver(revealSelected);
    observer.observe(list);
    return () => observer.disconnect();
  }, [value]);
  function destination(nextValue: string) {
    if (nextValue === 'stats') return '/activities/participation';
    if (nextValue === 'polls') return '/time-polls';
    const browsingList = location.pathname === '/activities' || location.pathname === '/me/activities';
    const next = new URLSearchParams(browsingList ? location.search : ''); next.delete('page'); next.delete('status');
    if (nextValue === 'past') next.set('period', 'history'); else next.delete('period');
    return (nextValue === 'mine' ? '/me/activities' : '/activities') + (next.size ? '?' + next : '');
  }
  return <div className="activity-browse-tabs" ref={root}><TabNavigation label="活動篩選" value={value} onChange={onChange} items={[
    { value: 'all', to: destination('all'), label: uiText('近期活動') }, { value: 'mine', to: destination('mine'), label: uiText('我的活動') },
    { value: 'past', to: destination('past'), label: uiText('往期') }, ...(compact ? [] : [{ value: 'polls', to: destination('polls'), label: uiText('時間投票') },
    { value: 'stats', to: destination('stats'), label: uiText('參與統計') },
    ]),
  ]}/></div>;
}
