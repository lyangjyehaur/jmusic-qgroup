import { test, expect } from './fixtures';

test.use({ musicMatches: true, inboxExamples: true });
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(page: import('@playwright/test').Page) {
  await page.context().addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  await page.setViewportSize({ width: 390, height: 844 });
}

test('late route CSS precedes the shared overrides without changing the retained list', async ({ page }) => {
  await login(page); await page.goto('/activities');
  await expect(page.locator('.activity-row').first()).toBeVisible();
  const before = await page.locator('.activity-row').first().evaluate(el => ({ padding: getComputedStyle(el).padding, width: el.getBoundingClientRect().width }));
  await page.getByRole('navigation', { name: '手機主要導覽', exact: true }).getByRole('link', { name: '音樂', exact: true }).click();
  await expect(page.locator('.term-row').first()).toBeVisible();
  const order = await page.evaluate(() => [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(link => new URL(link.href).pathname));
  const shared = order.findIndex(path => /\/index-[^/]+\.css$/.test(path));
  const vendor = order.findIndex(path => path.includes('qgroup-vendor-pages'));
  expect(vendor).toBeGreaterThanOrEqual(0); expect(vendor).toBeLessThan(shared);
  expect(order.slice(shared + 1).filter(path => !path.includes('index-'))).toEqual([]);
  await page.getByRole('navigation', { name: '手機主要導覽', exact: true }).getByRole('link', { name: '活動', exact: true }).click();
  await expect(page.locator('.activity-row').first()).toBeVisible();
  expect(await page.locator('.activity-row').first().evaluate(el => ({ padding: getComputedStyle(el).padding, width: el.getBoundingClientRect().width }))).toEqual(before);
});

test('a cold inbox keeps tab and panel geometry after vendor controls finish loading', async ({ page }) => {
  await login(page); await page.goto('/inbox');
  await expect(page.locator('.inbox-page')).toBeVisible();
  const styles = await page.locator('.inbox-page .yj-tabs-panel:not([hidden])').evaluate(el => ({ padding: getComputedStyle(el).padding }));
  expect(styles.padding).toBe('24px 0px 0px');
  const inactive = page.locator('.inbox-page .tab:not([data-active])').first();
  expect(await inactive.evaluate(el => getComputedStyle(el).color)).toBe(await page.locator('.inbox-page').evaluate(el => {
    const probe = document.createElement('span'); probe.style.color = 'var(--muted)'; el.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value;
  }));
});

test('shared form buttons retain their padding after the lazy editor loads', async ({ page }) => {
  await login(page); await page.goto('/activities/new');
  const toggle = page.locator('.advanced-toggle'); await expect(toggle).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await toggle.evaluate(el => ({ padding: getComputedStyle(el).padding, display: getComputedStyle(el).display }))).toEqual({ padding: '0px', display: 'flex' });
  }
});

test('settings link colours follow hover and the current route', async ({ page }) => {
  await login(page); await page.goto('/me?tab=settings');
  const link = page.locator('.me-link-list a[href="/me/app"]'); await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute('aria-current', 'page');
  const colors = await link.evaluate(el => {
    const probe = document.createElement('span'); el.append(probe);
    probe.style.color = 'var(--ink)'; const ink = getComputedStyle(probe).color;
    probe.style.color = 'var(--moss)'; const accent = getComputedStyle(probe).color; probe.remove(); return { ink, accent };
  });
  await page.mouse.move(0, 0); await expect.poll(() => link.evaluate(el => getComputedStyle(el).color)).toBe(colors.ink);
  await link.hover(); await expect.poll(() => link.evaluate(el => getComputedStyle(el).color)).toBe(colors.accent);
  await page.mouse.move(0, 0); await expect.poll(() => link.evaluate(el => getComputedStyle(el).color)).toBe(colors.ink);
  await page.goto('/me/app'); await expect(page.locator('.me-settings-nav a[href="/me/app"]')).toHaveAttribute('aria-current', 'page');
});
