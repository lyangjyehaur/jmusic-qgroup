import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext) {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function appearance(page: Page, theme: string, density: string) {
  await page.evaluate(value => {
    const key = 'qgroup:appearance:v1', newValue = JSON.stringify(value);
    localStorage.setItem(key, newValue); window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  }, { theme, density, preset: 'pink', wallpapers: false });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}
for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) {
  test(`static and empty notices keep distinct signals at ${width}px ${theme}`, async ({ page, context }) => {
    await login(context); await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/songs'); await appearance(page, theme, theme === 'dark' ? 'compact' : 'comfortable');
    const empty = page.locator('.notice-empty').filter({ hasText: '尚未加入歌曲' });
    await expect(empty).toBeVisible(); await expect(empty.locator('[role], [aria-live], svg')).toHaveCount(0);
    await expect(empty).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(empty).toHaveCSS('font-size', '14px');
    await page.goto('/me/music/entries/new');
    const info = page.locator('.notice-info').filter({ hasText: '建立詞條會同時建立空白成分' });
    await expect(info).toBeVisible(); await expect(info.locator('[role], [aria-live]')).toHaveCount(0);
    await expect(info.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(info).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(info).toHaveCSS('font-size', '14px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
test('a delayed read announces loading and then yields to a quiet empty result', async ({ page, context }) => {
  await login(context); let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route('**/api/v2/me/songs', async route => { reached(); await pending; await route.continue(); });
  await page.goto('/me/songs'); await arrived;
  try {
    const loading = page.locator('.notice-loading').filter({ hasText: '正在讀取歌單' });
    await expect(loading.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    await expect(loading.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(loading.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' }); await expect(loading.locator('svg')).toHaveCSS('animation-name', 'none');
  } finally { release(); }
  await expect(page.locator('.notice-empty')).toBeVisible(); await expect(page.locator('.notice-loading')).toHaveCount(0);
});
test('error recovery stays keyboard accessible and returns the same URL without writing', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 320, height: 900 });
  let fail = true, writes = 0;
  page.on('request', request => { if (request.url().includes('/api/') && !['GET', 'HEAD'].includes(request.method())) writes++; });
  await page.route('**/api/v2/me/songs', route => fail ? route.fulfill({ status: 503, json: { code: 'SYNTHETIC', message: '歌單暫時無法讀取' } }) : route.continue());
  const path = '/me/songs?from=%2Factivities%2Flisten%3Fview%3Dsongs%23songs#original';
  await page.goto(path); const alert = page.getByRole('alert');
  await expect(alert).toHaveText('歌單暫時無法讀取'); await expect(alert).toHaveAttribute('aria-live', 'assertive');
  await expect(alert.locator('button,a,[role="alert"]')).toHaveCount(0);
  const retry = page.locator('.notice-error .notice-actions').getByRole('button', { name: '重新讀取', exact: true });
  await retry.focus(); await expect(retry).toBeFocused(); expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  fail = false; await retry.press('Enter'); await expect(page.locator('.notice-empty')).toBeVisible();
  await expect(alert).toHaveCount(0); await expect(page).toHaveURL(origin + path); expect(writes).toBe(0);
});
test('invalid filters use an error message with an operable reset action', async ({ page }) => {
  await page.goto('/activities?page=-1');
  const alert = page.getByRole('alert').filter({ hasText: '活動篩選條件無效' });
  await expect(alert).toBeVisible(); await expect(alert.getByRole('button')).toHaveCount(0);
  await page.locator('.notice-error').getByRole('button', { name: '重設篩選', exact: true }).click();
  await expect(page.getByRole('heading', { name: '活動', exact: true })).toBeVisible(); await expect(alert).toHaveCount(0);
});
test('permission guidance uses a persistent warning rather than an urgent error', async ({ page }) => {
  await page.goto('/login?returnTo=%2Fme%2Faccounts&mode=bind');
  const warning = page.locator('.notice-warning').filter({ hasText: '請先登入後再綁定 QQ' });
  await expect(warning).toBeVisible(); await expect(warning.locator('[role], [aria-live]')).toHaveCount(0);
  await expect(warning.locator('svg')).toHaveAttribute('aria-hidden', 'true');
});
