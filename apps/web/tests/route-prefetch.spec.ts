import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function ready(page: Page, context: BrowserContext) {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  await page.addInitScript(() => localStorage.setItem('qgroup:appearance:v1', JSON.stringify({ theme: 'light', wallpapers: false })));
  await page.goto('/activities'); await expect(page.locator('.activity-row').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
}
for (const trigger of ['hover', 'focus', 'touch'] as const) test(`${trigger} warms only the target code without API, guard or draft work`, async ({ page, context }) => {
  if (trigger === 'touch') await page.setViewportSize({ width: 390, height: 844 });
  await ready(page, context);
  const assets: string[] = [], api: string[] = [];
  page.on('request', request => { const path = new URL(request.url()).pathname; if (path.startsWith('/assets/')) assets.push(path); if (path.startsWith('/api/')) api.push(path); });
  const before = await page.evaluate(() => indexedDB.databases());
  const styles = () => page.locator('main').evaluate(root => [...root.querySelectorAll('*')].filter(node => node.getClientRects().length).map(node => { const css = getComputedStyle(node); return [node.tagName, css.display, css.color, css.backgroundColor, css.fontSize, css.padding, css.margin, css.gap, Math.round(node.getBoundingClientRect().width)]; }));
  const originalStyles = await styles();
  const link = page.locator('a[href="/music"]').filter({ visible: true }).first();
  if (trigger === 'hover') await link.hover(); else if (trigger === 'focus') await link.focus(); else await link.dispatchEvent('touchstart');
  await expect.poll(() => assets.some(path => /\/music-selection-[^/]+\.js$/.test(path))).toBe(true);
  await page.waitForLoadState('networkidle');
  expect(api).toEqual([]); expect(await page.evaluate(() => indexedDB.databases())).toEqual(before);
  expect(await styles()).toEqual(originalStyles);
  expect(await page.evaluate(() => document.documentElement.classList.contains('music-workspace-active'))).toBe(false);
  expect(assets.some(path => /activity-workspace-|legacy-local-/.test(path))).toBe(false);
  const warmed = [...assets];
  await link.focus(); await link.dispatchEvent('touchstart'); await page.waitForTimeout(250);
  expect(assets).toEqual(warmed); expect(api).toEqual([]); expect(new Set(assets).size).toBe(assets.length);
  await link.click(); await expect(page).toHaveURL('/music'); await expect(page.locator('.term-row').first()).toBeVisible();
  expect(assets.filter(path => /\/music-selection-[^/]+\.js$/.test(path))).toHaveLength(1);
});
test('a link to new activity does not mount the legacy guard or preload a detail page', async ({ page, context }) => {
  await ready(page, context);
  const assets: string[] = [], api: string[] = [];
  page.on('request', request => { const path = new URL(request.url()).pathname; if (path.startsWith('/assets/')) assets.push(path); if (path.startsWith('/api/')) api.push(path); });
  const before = await page.evaluate(() => indexedDB.databases());
  // The current create action is a button; this isolated link tests route matching.
  await page.evaluate(() => { const link = document.createElement('a'); link.href = '/activities/new'; link.textContent = '預取測試'; link.id = 'prefetch-create-example'; document.body.append(link); });
  await page.locator('#prefetch-create-example').focus();
  await expect.poll(() => assets.some(path => /\/activity-drafts-[^/]+\.js$/.test(path))).toBe(true);
  await page.waitForLoadState('networkidle'); expect(api).toEqual([]);
  expect(assets.some(path => /\/legacy-local-[A-Za-z0-9_-]{8}\.js$|\/activity-workspace-[^/]+\.js$/.test(path))).toBe(false);
  expect(await page.evaluate(() => document.documentElement.classList.contains('music-workspace-active'))).toBe(false);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual(before);
});
test('a failed intent stylesheet is retried before navigation uses its page', async ({ page, context }) => {
  await ready(page, context); let attempts = 0;
  await page.route('**/assets/workspace-*.css', async route => { attempts++; if (attempts === 1) await route.abort('failed'); else await route.continue(); });
  const link = page.locator('a[href="/music"]').filter({ visible: true }).first();
  await link.focus(); await expect.poll(() => attempts).toBe(1); await page.waitForLoadState('networkidle');
  await link.click(); await expect(page).toHaveURL('/music'); await expect(page.locator('.term-row').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].filter(link => /\/workspace-[^/]+\.css$/.test(link.href)).some(link => { try { return !!link.sheet?.cssRules.length; } catch { return false; } }))).toBe(true);
  expect(attempts).toBe(2);
});
test('external, download, new-window, unknown, same-page and data-saving links do not prefetch', async ({ page, context }) => {
  await ready(page, context);
  const assets: string[] = [], api: string[] = [];
  page.on('request', request => { const path = new URL(request.url()).pathname; if (path.startsWith('/assets/')) assets.push(path); if (path.startsWith('/api/')) api.push(path); });
  await page.evaluate(() => {
    for (const attributes of [{ href: 'https://example.invalid/music' }, { href: '/music', download: '' }, { href: '/music', target: '_blank' }, { href: '/music', rel: 'external' }, { href: '/unknown-entry' }, { href: '/activities?period=history#list' }]) {
      const link = document.createElement('a'); for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value);
      link.textContent = '測試連結'; document.body.append(link); link.focus();
    }
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
  });
  await page.locator('a[href="/music"]').filter({ visible: true }).first().focus();
  await page.waitForTimeout(300); expect(assets).toEqual([]); expect(api).toEqual([]);
});
