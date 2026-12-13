import type { BrowserContext } from '@playwright/test';
import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext, account = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + account, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
test('does not mount panel functions when account status cannot be confirmed', async ({ page, context }) => {
  await login(context);
  await context.route('**/api/v2/session', route => route.abort());
  await page.goto('/me/music');
  await expect(page.getByRole('button', { name: '重新確認狀態', exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '保存我的成分', exact: true })).toHaveCount(0);
  await context.unroute('**/api/v2/session');
  await page.getByRole('button', { name: '重新確認狀態', exact: true }).click();
  await expect(page.getByRole('button', { name: '保存我的成分', exact: true })).toBeVisible();
});
test('administrator blocks and unblocks an existing music page across devices', async ({ page, context, browser }) => {
  const admin = await browser.newContext({ baseURL: origin });
  await login(admin, 'registration-admin'); await login(context);
  const adminPage = await admin.newPage();
  try {
    await page.goto('/me/music'); await expect(page.getByRole('button', { name: '保存我的成分', exact: true })).toBeVisible();
    await adminPage.goto('/admin/users/alice');
    await adminPage.getByRole('checkbox', { name: '確認拉黑此帳號', exact: true }).check();
    await adminPage.getByRole('button', { name: '拉黑帳號', exact: true }).click();
    await expect(adminPage.getByText('已拉黑 · 版本 1', { exact: true })).toBeVisible();
    // Existing pages learn of the restriction from any rejected panel request.
    await page.locator('.side-nav').getByRole('link', { name: '活動', exact: true }).click();
    await expect(page.getByRole('heading', { name: '帳號已被拉黑', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '保存我的成分', exact: true })).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
    const second = await context.newPage(); await second.goto('/activities');
    await expect(second.getByRole('heading', { name: '帳號已被拉黑', exact: true })).toBeVisible();
    const denied = await context.request.get('/api/v2/me/music'); expect(denied.status()).toBe(403);
    await adminPage.getByRole('checkbox', { name: '確認解除拉黑此帳號', exact: true }).check();
    await adminPage.getByRole('button', { name: '解除拉黑', exact: true }).click();
    await expect(adminPage.getByText('正常 · 版本 2', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '重新確認狀態', exact: true }).click();
    await expect(page.getByRole('navigation', { name: '主要導覽', exact: true })).toBeVisible();
    await expect(page).toHaveURL(origin + '/activities');
    await page.goto('/me/music');
    await expect(page.getByRole('button', { name: '保存我的成分', exact: true })).toBeVisible();
  } finally { await admin.close(); }
});
test('blocked users can log out from the restriction screen', async ({ page, context, browser }) => {
  await login(context);
  const admin = await browser.newContext({ baseURL: origin }); await login(admin, 'registration-admin');
  try {
    const viewer = await (await admin.request.get('/api/v2/session')).json();
    const headers = { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf };
    const access = await (await admin.request.get('/api/v2/admin/session', { headers })).json();
    expect((await admin.request.post('/api/v2/admin/users/alice/blacklist', { headers: { ...headers, 'X-Admin-CSRF': access.adminCsrf, 'Idempotency-Key': crypto.randomUUID() }, data: { blocked: true, revision: 0, confirm: true } })).ok()).toBe(true);
    await page.goto('/people'); await expect(page.getByRole('heading', { name: '帳號已被拉黑', exact: true })).toBeVisible();
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByRole('button', { name: '重新確認狀態', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '登出', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await context.route('**/api/v2/session', route => route.abort());
    await page.getByRole('button', { name: '重新確認狀態', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('heading', { name: '帳號已被拉黑', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await context.unroute('**/api/v2/session');
    await page.getByRole('button', { name: '登出', exact: true }).click();
    await expect(page).toHaveURL(origin + '/login');
    expect((await (await context.request.get('/api/v2/session')).json()).authenticated).toBe(false);
  } finally { await admin.close(); }
});
test('a lost blacklist acknowledgement retries the original durable operation after reload', async ({ page, context }) => {
  await login(context, 'registration-admin'); await page.goto('/admin/users/alice');
  const keys: string[] = [];
  await context.route('**/api/v2/admin/users/alice/blacklist', async route => {
    keys.push(route.request().headers()['idempotency-key']!);
    const response = await route.fetch();
    await route.fulfill(keys.length === 1 ? { response, body: '{' } : { response });
  });
  await page.getByRole('checkbox', { name: '確認拉黑此帳號', exact: true }).check();
  await page.getByRole('button', { name: '拉黑帳號', exact: true }).click();
  await expect(page.getByRole('button', { name: '確認修改結果', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '確認修改結果', exact: true }).click();
  await expect(page.getByText('已拉黑 · 版本 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '確認修改結果', exact: true })).toHaveCount(0);
  expect(keys).toHaveLength(2); expect(keys[1]).toBe(keys[0]);
});
