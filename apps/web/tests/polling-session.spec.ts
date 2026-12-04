import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext, account = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + account, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
function reads(page: Page) {
  const paths: string[] = [], writes: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return;
    if (request.method() === 'GET') paths.push(path); else writes.push(path);
  });
  return { paths, writes };
}
async function advance(page: Page, seconds: number) {
  for (let remaining = seconds; remaining > 0; remaining -= 10) {
    await page.clock.fastForward(Math.min(10, remaining) * 1000);
    await page.waitForLoadState('networkidle');
  }
}

test('catalog stays cached through a minute of idle and repeated route returns, while session stays fresh', async ({ page, context }) => {
  await login(context); await page.clock.install(); const traffic = reads(page);
  await page.goto('/music'); await expect(page.getByRole('button', { name: '選取Aimer', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle'); traffic.paths.length = 0;
  await advance(page, 61);
  expect(traffic.paths.filter(p => p === '/api/v2/music/catalog')).toHaveLength(0);
  expect(traffic.paths.filter(p => p === '/api/v2/session')).toHaveLength(2);
  traffic.paths.length = 0;
  for (let i = 0; i < 3; i++) {
    await page.locator('.side-nav').getByRole('link', { name: '活動', exact: true }).click();
    await expect(page.locator('.activity-row').first()).toBeVisible();
    await page.locator('.side-nav').getByRole('link', { name: '音樂', exact: true }).click();
    await expect(page.getByRole('button', { name: '選取Aimer', exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  expect(traffic.paths.filter(p => p === '/api/v2/music/catalog')).toHaveLength(0);
  expect(traffic.writes).toEqual([]);
});

for (const path of ['/music?explorer=popular&q=Aimer', '/activities?status=all#saved', '/me#saved']) {
  test(`retained ${path} pauses data polling without losing the return URL`, async ({ page, context }) => {
    await login(context); await page.clock.install(); const traffic = reads(page);
    await page.goto(path); await page.waitForLoadState('networkidle');
    await page.getByRole('link', { name: '全站搜尋', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible(); await page.waitForLoadState('networkidle');
    traffic.paths.length = 0; await advance(page, 121);
    const paused = ['/api/v2/music/catalog', '/api/v2/activities', '/api/v2/me/activities', '/api/v2/me/participation'];
    expect(traffic.paths.filter(p => paused.includes(p))).toEqual([]);
    await page.getByRole('button', { name: '返回原頁', exact: true }).click();
    await expect(page).toHaveURL(origin + path);
    expect(traffic.writes).toEqual([]);
  });
}

test('the retained activity pauses detail refresh while an operation is open and restores it on return', async ({ page, context }) => {
  await login(context); await page.clock.install(); const traffic = reads(page);
  await page.goto('/activities/listen?source=bot#rooms');
  await expect(page.getByRole('region', { name: '包間安排', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '同行／代報名', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.waitForLoadState('networkidle');
  traffic.paths.length = 0; await advance(page, 61);
  expect(traffic.paths.filter(p => p === '/api/v2/activities/listen/rooms/overview' || p === '/api/v2/activities/listen/roster')).toEqual([]);
  await page.getByRole('button', { name: '返回活動', exact: true }).click();
  await expect(page).toHaveURL(origin + '/activities/listen?source=bot#rooms');
  await advance(page, 61);
  expect(traffic.paths.some(p => p === '/api/v2/activities/listen/rooms/overview')).toBe(true);
  expect(traffic.writes).toEqual([]);
});

test('the session timer updates account identity inside a retained dialog and drops old account data', async ({ page, context }) => {
  await login(context); await page.clock.install();
  await page.goto('/activities'); await expect(page.locator('.sidebar-account')).toContainText('小青');
  await page.getByRole('link', { name: '全站搜尋', exact: true }).click(); await expect(page.getByRole('dialog')).toBeVisible();
  await login(context, 'bob'); await advance(page, 31);
  await expect(page.locator('.sidebar-account')).toContainText('小白');
  await page.getByRole('button', { name: '返回原頁', exact: true }).click();
  await expect(page.locator('.sidebar-account')).not.toContainText('小青');
});
