import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { hasSavedMusicSelections, NewcomerContent } from './newcomer';

function render(state: Parameters<typeof NewcomerContent>[0]['state']) {
  return renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(NewcomerContent, { state })));
}

describe('newcomer onboarding', () => {
  it('does not treat an initialized empty profile as saved selections', () => {
    expect(hasSavedMusicSelections(null)).toBe(false);
    expect(hasSavedMusicSelections({ selections: [] })).toBe(false);
    expect(hasSavedMusicSelections({ selections: [{ entryId: 'sub-2', level: 3 }] })).toBe(true);
  });

  it('returns guests to the welcome page after login', () => {
    const html = render({ kind: 'guest', loginAvailable: true });
    expect(html).toContain('登入並繼續');
    expect(html).toContain('/login?returnTo=%2Fwelcome');
  });

  it('sends newcomers without a profile to the editor', () => {
    const html = render({ kind: 'profile', saved: false, dirty: false, selectedCount: 0 });
    expect(html).toContain('開始填寫成分');
    expect(html).toContain('/me/music?from=%2Fwelcome');
    expect(html).not.toContain('href="/people"');
  });

  it('offers the people directory only after a profile has been saved', () => {
    const html = render({ kind: 'profile', saved: true, dirty: false, selectedCount: 3 });
    expect(html).toContain('成分已保存');
    expect(html).toContain('href="/people"');
  });
});
