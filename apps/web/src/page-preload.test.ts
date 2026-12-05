import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { memoizePageLoad } from './page-preload';
import { prefetchRoute } from './route-prefetch';

describe('intent page loads', () => {
  it('shares pending and resolved loads, then retries a rejected intent', async () => {
    const load = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue({ default: 'page' });
    const preload = memoizePageLoad(load), first = preload();
    expect(preload()).toBe(first); await expect(first).rejects.toThrow('offline');
    const retry = preload(); expect(retry).not.toBe(first);
    await expect(retry).resolves.toEqual({ default: 'page' }); expect(preload()).toBe(retry);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('matches new before detail, shares parent code, and never renders a guard', async () => {
    const render = vi.fn(() => null);
    const parent = Object.assign(() => null, { preload: vi.fn().mockResolvedValue({}) });
    const detail = Object.assign(() => null, { preload: vi.fn().mockResolvedValue({}) });
    const create = Object.assign(() => null, { preload: vi.fn().mockResolvedValue({}) });
    const unrelated = Object.assign(() => null, { preload: vi.fn().mockResolvedValue({}) });
    const routes = [{ element: createElement(parent), children: [
      { path: 'activities/:id', element: createElement(detail) },
      { path: 'activities/new', element: createElement(render, {}, createElement(create)) },
      { path: 'music', element: createElement(unrelated) },
    ] }];
    await prefetchRoute(routes, '/activities/new');
    expect(parent.preload).toHaveBeenCalledTimes(1); expect(create.preload).toHaveBeenCalledTimes(1);
    expect(detail.preload).not.toHaveBeenCalled(); expect(unrelated.preload).not.toHaveBeenCalled(); expect(render).not.toHaveBeenCalled();
    await prefetchRoute(routes, '/missing'); expect(parent.preload).toHaveBeenCalledTimes(1);
  });
});
