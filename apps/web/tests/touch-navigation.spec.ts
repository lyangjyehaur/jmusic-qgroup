import { test, expect } from './fixtures';
import type { Locator, Page } from '@playwright/test';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test.use({ hasTouch: true });

async function target(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = (await locator.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const boxes = await page.locator('.topbar a, .topbar button').filter({ visible: true }).evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
  for (const a of boxes) {
    expect(a.left).toBeGreaterThanOrEqual(0);
    expect(a.right).toBeLessThanOrEqual((page.viewportSize())!.width);
    for (const b of boxes) if (a !== b) expect(Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 0 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 0).toBe(true);
  }
}

for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) test(`navigation targets remain reachable in ${theme} at ${width}px`, async ({ page, context }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  await page.setViewportSize({ width, height: 932 });
  const source = '/activities?category=all#navigation';
  let writes = 0;
  page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
  await page.goto(source);
  for (const density of ['comfortable', 'compact']) {
    await page.evaluate(value => { const key = 'qgroup:appearance:v1', newValue = JSON.stringify(value); localStorage.setItem(key, newValue); window.dispatchEvent(new StorageEvent('storage', { key, newValue })); }, { theme, density, preset: 'pink', wallpapers: false });
    await expect(page.locator('html')).toHaveAttribute('data-density', density);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const action of await page.locator('.topbar a, .topbar button').filter({ visible: true }).all()) await target(action);
    for (const action of await page.locator(width <= 768 ? '.mobile-dock a' : '.side-nav a').all()) await target(action);
    await fits(page);
  }
  // Tap in the added lower edge of the search target, outside its former 40px box.
  const search = page.getByRole('link', { name: '全站搜尋', exact: true });
  const box = (await search.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 2);
  await expect(page.getByLabel('搜尋活動、詞條或成分稱呼')).toBeVisible();
  const close = page.getByRole('button', { name: '返回原頁', exact: true }); await target(close); await close.click();
  await expect(page).toHaveURL(source);
  const account = page.getByRole('button', { name: '帳號選單', exact: true }); await account.click();
  const links = page.locator('.menu-popover .shell-popover > a'); await expect(links).toHaveCount(3);
  for (const link of await links.all()) await target(link);
  await page.keyboard.press('Escape'); await expect(account).toBeFocused();
  await page.goto('/activities/listen');
  const aside = page.locator('.detail-aside'); await expect(aside).toBeVisible();
  for (const link of await aside.locator('section > a').all()) await target(link);
  await expect(aside.locator('section').first()).toHaveCSS('padding-top', width <= 768 ? '12px' : '16px');
  const more = page.getByRole('button', { name: '更多活動操作', exact: true }); await more.click();
  for (const link of await page.locator('.menu-popover .activity-menu > a').all()) await target(link);
  await page.keyboard.press('Escape'); await expect(more).toBeFocused();
  for (const link of await page.getByRole('navigation', { name: '活動內容', exact: true }).getByRole('link').all()) if (width <= 768) await target(link);
  const consent = page.locator('.self-signup-consent a'); await expect(consent).toBeVisible();
  if (width <= 768) {
    await target(consent); await consent.scrollIntoViewIfNeeded();
    const consentBox = (await consent.boundingBox())!;
    await page.touchscreen.tap(consentBox.x + consentBox.width / 2, consentBox.y + consentBox.height - 2);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: '返回活動', exact: true }).click();
  }
  await fits(page); expect(writes).toBe(0);
});

test.describe('music controls', () => {
  test.use({ musicMatches: true });
  for (const width of [320, 390, 768]) test(`selection actions keep their full hit areas at ${width}px`, async ({ page, context }) => {
    await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
    await page.setViewportSize({ width, height: 932 });
    let writes = 0; page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
    await page.goto('/me/music'); await expect(page.locator('.selection-row').first()).toBeVisible();
    for (const button of await page.locator('button').filter({ visible: true }).all()) await target(button);
    const overlaps = await page.locator('.selection-row').evaluateAll(rows => rows.flatMap(row => {
      const select = row.querySelector('.yj-trigger')?.getBoundingClientRect(), remove = row.querySelector('.remove-selection')?.getBoundingClientRect();
      if (!select || !remove) return ['missing selection control'];
      return Math.min(select.right, remove.right) > Math.max(select.left, remove.left) && Math.min(select.bottom, remove.bottom) > Math.max(select.top, remove.top) ? ['overlapping hit areas'] : [];
    }));
    expect(overlaps).toEqual([]); await fits(page);
    const toggle = page.locator('.selection-group-toggle').first(); await toggle.click(); await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click(); await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.goto('/me/songs'); await expect(page.getByRole('button', { name: '新增歌曲', exact: true })).toBeVisible();
    for (const button of await page.locator('button').filter({ visible: true }).all()) await target(button);
    expect(writes).toBe(0);
  });
});
