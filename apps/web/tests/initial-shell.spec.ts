import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

async function hold(page: Page, pattern: RegExp) {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(pattern, async route => { await pending; await route.continue(); });
  return release;
}
async function geometry(page: Page, prefix: string) {
  return page.locator(prefix).evaluate(root => Object.fromEntries(['sidebar', 'topbar', 'main', 'page', 'mobile-dock'].map(name => {
    const element = root.querySelector('.' + name)!;
    const box = element.getBoundingClientRect(), style = getComputedStyle(element);
    // Loading reserves space below the content; compare the shared frame.
    return [name, { x: box.x, y: box.y, width: box.width, height: name === 'main' || name === 'page' ? undefined : box.height, display: style.display, paddingInline: name === 'page' ? style.paddingInline : undefined }];
  })));
}

for (const width of [320, 430, 769, 1440]) for (const density of ['comfortable', 'default', 'compact']) {
  test(`pre-JS frame matches the mounted shell at ${width}px with ${density} density`, async ({ page }) => {
    await page.setViewportSize({ width, height: 932 });
    await page.addInitScript(value => localStorage.setItem('qgroup:appearance:v1', JSON.stringify(value)), { theme: 'dark', preset: 'blue', density, wallpapers: false });
    await page.addInitScript(()=>localStorage.setItem("qgroup:ui-version:v1","legacy"));
    const releaseIndex = await hold(page, /\/assets\/index-[\w-]+\.js$/);
    const releaseSession = await hold(page, /\/api\/v2\/session(?:\?|$)/);
    const errors: string[] = [], violations: string[] = [], writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url()); });
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => (window as unknown as { violations: string[] }).violations.push(event.violatedDirective)));
    await page.addInitScript(() => { (window as unknown as { violations: string[] }).violations = []; });
    await page.goto('/activities', { waitUntil: 'commit' });
    try {
      await expect(page.locator('#initial-shell')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.locator('html')).toHaveAttribute('data-density', density);
      await expect(page.locator('#initial-shell button,#initial-shell a,#initial-shell input')).toHaveCount(0);
      await expect(page.locator('#initial-shell .initial-legacy [role=status]')).toContainText('正在載入');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const before = await geometry(page, '#initial-shell');
      const color = await page.locator('meta[name=theme-color]').getAttribute('content');
      releaseIndex();
      await expect(page.locator('#initial-shell')).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: '正在確認入口…' })).toBeVisible();
      releaseSession();
      await expect(page.getByRole('heading', { name: '活動', exact: true })).toBeVisible();
      const after = await geometry(page, '.app-shell');
      expect(after).toEqual(before);
      await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', color!);
      if (width <= 768) { await expect(page.locator('.sidebar')).toBeHidden(); await expect(page.locator('.mobile-dock')).toBeVisible(); }
      violations.push(...await page.evaluate(() => (window as unknown as { violations: string[] }).violations));
    } finally { releaseIndex(); releaseSession(); }
    await expect(page.getByRole('region', { name: '頁面載入中', exact: true })).toHaveCount(0);
    expect(errors).toEqual([]); expect(violations).toEqual([]); expect(writes).toEqual([]);
  });
}

test('the no-script shell gives an actionable fallback', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 430, height: 932 }, baseURL: `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}` });
  try {
    const page = await context.newPage(); await page.goto('/activities');
    const message = page.locator('.initial-legacy noscript .language-hant');
    await expect(message).toContainText('請啟用 JavaScript');
    await expect(message).toBeVisible();
    expect((await message.boundingBox())!.y).toBeLessThan(932);
    await expect(page.locator('#initial-shell .sidebar')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await context.close(); }
});
