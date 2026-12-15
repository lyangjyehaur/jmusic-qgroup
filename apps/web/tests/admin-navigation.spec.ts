import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const menu = (page: Page) => page.locator('.menu-popover .shell-popover');
async function login(context: BrowserContext, user = 'registration-admin') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin }]);
}
async function headers(context: BrowserContext) {
  const viewer = await (await context.request.get('/api/v2/session')).json();
  const access = await (await context.request.get('/api/v2/admin/session', { headers: { 'X-Account-Scope': viewer.scope } })).json();
  return { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf, 'X-Admin-CSRF': access.adminCsrf, 'Idempotency-Key': crypto.randomUUID() };
}
async function open(page: Page) { await page.getByRole('button', { name: '帳號選單', exact: true }).click(); await expect(menu(page)).toBeVisible(); }

for (const user of ['guest', 'alice', 'registration-admin']) test(`management entry checks ${user} only when the account menu opens`, async ({ page, context }) => {
  if (user !== 'guest') await login(context, user);
  const calls: string[] = [];
  page.on('request', request => { if (request.url().endsWith('/api/v2/admin/session')) calls.push(request.headers()['x-account-scope']!); });
  await page.goto('/activities?category=all#navigation'); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(calls).toEqual([]); await open(page);
  await expect.poll(() => calls.length).toBe(1);
  await expect(menu(page).getByText('正在確認管理權限…')).toHaveCount(0);
  await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(user === 'registration-admin' ? 1 : 0);
  expect(calls[0]).toBe((await (await context.request.get('/api/v2/session')).json()).scope);
  await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: '帳號選單', exact: true })).toBeFocused();
});

for (const width of [320, 390, 1440]) test(`management navigation preserves every destination and the original URL at ${width}px`, async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width, height: 932 });
  const source = '/activities?category=all&tag=live#navigation';
  await page.goto(source); await open(page);
  const entry = menu(page).getByRole('link', { name: '管理', exact: true }); await expect(entry).toBeVisible();
  expect((await entry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await entry.focus(); await page.keyboard.press('Enter');
  const back = page.getByRole('link', { name: '返回原頁面', exact: true }); await expect(back).toHaveAttribute('href', source);
  await expect(page.getByText('所有管理入口', { exact: true })).toHaveCount(0);
  const destinations = new Set<string>();
  const groups = [
    ['成員／權限', ['/admin/access','/admin/users','/admin/blocked-visits','/admin/registration','/admin/music-access','/admin/music']],
    ['活動與內容', ['/activities','/time-polls','/admin/music-entries','/admin/shouts','/admin/appearance']],
    ['隱私審核', ['/admin/privacy','/admin/music-reset']],
    ['備份紀錄', ['/admin/backups']],
    ['QQ bot', ['/admin/bot','/admin/bot/deliveries']],
  ] as const;
  for (const [label, expected] of groups) {
    await page.getByRole('tab', { name: label, exact: true }).click();
    const links = page.locator('.admin-content-grid a'); await expect(links).toHaveCount(expected.length);
    const hrefs = await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')!)); expect(hrefs).toEqual(expected);
    hrefs.forEach(href => { expect(destinations.has(href)).toBe(false); destinations.add(href); });
    await expect(back).toHaveAttribute('href', source); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(destinations.size).toBe(16); await back.click(); await expect(page).toHaveURL(origin + source);
});

test('management tabs and member filtering preserve unrelated query keys and hashes', async ({ page, context }) => {
  await login(context);
  const source = '/activities/listen?invite=kept&action=join#roster';
  await page.goto('/admin?tab=invalid&returnTo=' + encodeURIComponent(source) + '&marker=kept#members');
  await expect(page.getByRole('tab', { name: '成員／權限', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('搜尋使用者', { exact: true }).fill('Alice'); await page.locator('.admin-directory-search').getByRole('button', { name: '搜尋', exact: true }).click();
  await expect(page.locator('.admin-members-table tbody tr')).toHaveCount(1);
  for (const label of ['活動與內容', '成員／權限']) {
    await page.getByRole('tab', { name: label, exact: true }).click();
    const url = new URL(page.url()); expect(url.searchParams.get('returnTo')).toBe(source); expect(url.searchParams.get('marker')).toBe('kept'); expect(url.searchParams.get('search')).toBe('Alice'); expect(url.hash).toBe('#members');
  }
});

test('reopening never displays cached authority while a new check is pending or denied', async ({ page, context }) => {
  await login(context); await page.goto('/activities'); await open(page); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v2/admin/session', async route => { await pending; await route.fulfill({ status: 403, json: { code: 'ADMIN_REQUIRED', message: '需要管理員權限' } }); });
  await open(page); await expect(menu(page).getByText('正在確認管理權限…')).toBeVisible(); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
  release(); await expect(menu(page).getByText('正在確認管理權限…')).toHaveCount(0); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
});

test('failed authority reads stay hidden and recover from the account menu', async ({ page, context }) => {
  await login(context); await page.goto('/activities'); await page.route('**/api/v2/admin/session', route => route.abort()); await open(page);
  await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
  const retry = menu(page).getByRole('button', { name: '重試確認管理權限', exact: true }); await expect(retry).toBeVisible();
  await page.unroute('**/api/v2/admin/session'); await retry.focus(); await page.keyboard.press('Enter'); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toBeVisible();
});

test('role grants and revocations are rechecked without changing the member account scope', async ({ page, context, browser }) => {
  const manager = await browser.newContext({ baseURL: origin });
  try {
    await login(manager); await login(context, 'bob'); await page.goto('/activities'); await open(page);
    await expect(menu(page).getByText('正在確認管理權限…')).toHaveCount(0); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0); await page.keyboard.press('Escape');
    const scope = (await (await context.request.get('/api/v2/session')).json()).scope;
    expect((await manager.request.post('/api/v2/admin/users/bob/role', { headers: await headers(manager), data: { isAdmin: true, revision: 0, confirm: true } })).ok()).toBe(true);
    await open(page); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toBeVisible(); await page.keyboard.press('Escape');
    expect((await manager.request.post('/api/v2/admin/users/bob/role', { headers: await headers(manager), data: { isAdmin: false, revision: 1, confirm: true } })).ok()).toBe(true);
    await open(page); await expect(menu(page).getByText('正在確認管理權限…')).toHaveCount(0); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
    expect((await (await context.request.get('/api/v2/session')).json()).scope).toBe(scope);
  } finally { await manager.close(); }
});

test('rescue authority remains independent and disappears after rescue logout', async ({ page, context }) => {
  await login(context, 'alice'); const viewer = await (await context.request.get('/api/v2/session')).json();
  expect((await context.request.post('/api/v2/admin/login', { headers: { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf }, data: { key: 'synthetic-admin-rescue-' + 'x'.repeat(32), confirm: true } })).ok()).toBe(true);
  await page.goto('/activities'); await open(page); await menu(page).getByRole('link', { name: '管理', exact: true }).click();
  await expect(page.getByText('管理授權：救援憑證（1 小時）', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: '確認登出救援管理，保留目前會員登入', exact: true }).check(); await page.getByRole('button', { name: '登出管理', exact: true }).click();
  await expect(page.getByLabel('管理救援憑證', { exact: true })).toBeVisible(); await open(page); await expect(menu(page).getByText('正在確認管理權限…')).toHaveCount(0); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
  expect((await (await context.request.get('/api/v2/session')).json()).scope).toBe(viewer.scope);
});

test('account administrator logout removes the entry and member authorization', async ({ page, context }) => {
  await login(context); await page.goto('/admin');
  await page.getByRole('checkbox', { name: '確認登出此裝置的全部帳號與管理授權，其他裝置不受影響', exact: true }).check(); await page.getByRole('button', { name: '登出管理', exact: true }).click();
  await expect(page.getByLabel('管理救援憑證', { exact: true })).toBeVisible(); await open(page); await expect(menu(page).getByText('正在確認管理權限…')).toHaveCount(0); await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
  expect((await (await context.request.get('/api/v2/session')).json()).authenticated).toBe(false);
});

test('denied management login retains the full original management URL', async ({ page }) => {
  const task = '/admin?tab=bot&returnTo=%2Factivities%3Fcategory%3Dall%23navigation#delivery';
  await page.goto(task); await expect(page.getByLabel('管理救援憑證', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '會員登入', exact: true })).toHaveAttribute('href', '/login?returnTo=' + encodeURIComponent(task));
});

test('a delayed authority response cannot restore the entry after switching accounts', async ({ page, context }) => {
  await login(context); await page.goto('/activities');
  let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; });
  let first = true;
  await page.route('**/api/v2/admin/session', async route => {
    const response = await route.fetch();
    if (first) { first = false; await pending; }
    try { await route.fulfill({ response }); } catch { /* The old scope request is cancelled. */ }
  });
  await open(page); await expect(menu(page).getByText('正在確認管理權限…')).toBeVisible();
  await login(context, 'alice');
  await page.evaluate(() => { const channel = new BroadcastChannel('qgroup:rebuild:session'); channel.postMessage('refresh'); channel.close(); });
  await expect(page.locator('.sidebar-account strong')).toHaveText('小青');
  release(); await expect(menu(page).getByText('正在確認管理權限…')).toHaveCount(0);
  await expect(menu(page).getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
});

test('an authorized rescue guest can discover management without a member account', async ({ page, context }) => {
  await page.goto('/activities'); const viewer = await (await context.request.get('/api/v2/session')).json();
  expect(viewer.authenticated).toBe(false);
  expect((await context.request.post('/api/v2/admin/login', { headers: { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf }, data: { key: 'synthetic-admin-rescue-' + 'x'.repeat(32), confirm: true } })).ok()).toBe(true);
  await open(page); await menu(page).getByRole('link', { name: '管理', exact: true }).click();
  await expect(page.getByText('管理授權：救援憑證（1 小時）', { exact: true })).toBeVisible();
  expect((await (await context.request.get('/api/v2/session')).json()).authenticated).toBe(false);
});
