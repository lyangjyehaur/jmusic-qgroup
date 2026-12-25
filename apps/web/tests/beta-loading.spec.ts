import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

async function hold(page: Page, pattern: RegExp) {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(pattern, async route => { await pending; await route.continue(); });
  return release;
}

for (const width of [320, 390, 768, 1440]) for (const theme of ['light', 'dark']) {
  test(`Beta cold load and account check use the same theme at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(theme => localStorage.setItem('qgroup:appearance:v1', JSON.stringify({ theme, preset: 'blue', density: 'default', wallpapers: false })), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const releaseIndex = await hold(page, /\/assets\/index-[\w-]+\.js$/);
    const releaseSession = await hold(page, /\/api\/v2\/session(?:\?|$)/);
    const errors: string[] = [], writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url()); });
    await page.goto('/beta/me/anime', { waitUntil: 'commit' });
    try {
      const initial = page.locator('#initial-shell .initial-beta');
      await expect(initial).toBeVisible();
      await expect(page.locator('#initial-shell .initial-legacy')).toBeHidden();
      await expect(initial.getByRole('status')).toContainText('正在載入頁面');
      const background = await initial.evaluate(node => getComputedStyle(node).backgroundColor);
      await expect(initial.getByRole('group', { name: '頁面內容' })).toHaveAttribute('aria-busy', 'true');
      releaseIndex();
      await expect(page.locator('#initial-shell')).toHaveCount(0);
      await expect(page.locator('.beta-app')).toBeVisible();
      await expect(page.locator('.beta-loading')).toBeVisible();
      expect(await page.locator('.beta-app').evaluate(node => getComputedStyle(node).backgroundColor)).toBe(background);
      expect(await page.locator('.beta-loading-shape').first().evaluate(node => getComputedStyle(node).animationName)).toBe('none');
      await expect(page.locator('.kimi-shell,.page-loading')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } finally { releaseIndex(); releaseSession(); }
    await expect(page.getByRole('heading', { name: '我的番劇', exact: true })).toBeVisible();
    await expect(page.locator('.beta-loading')).toHaveCount(0);
    expect(errors).toEqual([]); expect(writes).toEqual([]);
    await page.unrouteAll({ behavior: 'wait' });
  });
}

test('Beta page download keeps a Beta shell without mounting personal controls', async ({ page }) => {
  const release = await hold(page, /\/assets\/beta-my-anime-[\w-]+\.js$/);
  await page.goto('/beta/me/anime', { waitUntil: 'domcontentloaded' });
  try {
    await expect(page.locator('.beta-loading')).toBeVisible();
    await expect(page.locator('.beta-header')).toHaveCount(1);
    await expect(page.locator('.page-loading,.kimi-shell')).toHaveCount(0);
    await expect(page.getByRole('searchbox', { name: '搜尋我的番劇' })).toHaveCount(0);
  } finally { release(); }
  await expect(page.getByRole('heading', { name: '我的番劇', exact: true })).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
});

test('Beta sharing download preserves the arrangement query when switching to legacy',async({page})=>{
  const release=await hold(page,/\/assets\/beta-activity-share-[\w-]+\.js$/);
  await page.goto('/beta/activities/listen/share?kind=conditions',{waitUntil:'domcontentloaded'});
  try{
    await expect(page.locator('.beta-loading')).toBeVisible();const legacy=page.getByRole('link',{name:'舊版',exact:true});await expect(legacy).toHaveAttribute('href','/activities/listen/share?kind=conditions');await legacy.click();await expect(page).toHaveURL('/activities/listen/share?kind=conditions');await expect(page.getByLabel('安排摘要',{exact:true})).toBeVisible();
  }finally{release();}
  await page.unrouteAll({behavior:'wait'});
});
