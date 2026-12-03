import type { BrowserContext } from '@playwright/test';
import { test, expect } from './fixtures';
const baseURL = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function switchGate(context: BrowserContext, enabled: boolean) {
  const session = await (await context.request.get('/api/v2/session')).json();
  const headers = { 'X-Account-Scope': session.scope, 'X-CSRF-Token': session.csrf, Origin: baseURL };
  const before = await (await context.request.get('/api/v2/admin/music-access', { headers })).json();
  expect((await context.request.post('/api/v2/admin/music-access', { headers: { ...headers, 'X-Admin-CSRF': before.adminCsrf }, data: { enabled, revision: before.revision, confirm: true } })).ok()).toBe(true);
}
async function login(context: BrowserContext, admin = false) {
  await context.addCookies([{ name: 'kanban_session', value: admin ? 'fixture-registration-admin' : 'fixture-alice', url: baseURL, httpOnly: true, sameSite: 'Lax' }]);
}
test('admin switch blocks browsing, guides a member through nonempty saving and preserves the signup deep link', async ({ page, context, browser }) => {
  const admin = await browser.newContext({ baseURL }); await login(admin, true);
  try {
    const control = await admin.newPage(); await control.goto('/admin/music-access');
    await expect(control.getByRole('button', { name: '開啟成分門檻', exact: true })).toBeDisabled();
    await control.getByRole('checkbox').check(); await control.getByRole('button', { name: '開啟成分門檻', exact: true }).click();
    await expect(control.getByRole('status')).toHaveText('成分必填：已開啟');
    const target = '/activities/listen/signup?from=bot#registration';
    await page.goto(target); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toBeVisible();
    await page.getByRole('link', { name: '登入並填寫成分', exact: true }).click();
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/welcome?' + new URLSearchParams({ returnTo: target }));
    await login(context); await page.goto(target);
    await page.getByRole('link', { name: '開始填寫成分', exact: true }).click();
    await expect(page.getByRole('button', { name: '略過設定', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '首次填寫成分', exact: true }).click();
    await expect(page.getByLabel('聯絡 QQ（選填）', { exact: true })).toHaveValue('');
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
    await page.getByRole('button', { name: '略過領域，選擇細分', exact: true }).click();
    await page.getByRole('button', { name: '選擇詞條後完成', exact: true }).click();
    await expect(page.getByText('請至少選擇一個領域或細分詞條，再保存成分。', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Aimer', exact: true }).click();
    await page.getByRole('button', { name: '保存基礎成分', exact: true }).click();
    await page.getByRole('button', { name: '完成並返回', exact: true }).click();
    await expect(page).toHaveURL(baseURL + target);
    await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toHaveCount(0);
    const viewer = await (await page.request.get('/api/v2/session')).json();
    expect((await page.request.get('/api/v2/activities/listen/registration', { headers: { 'X-Account-Scope': viewer.scope } })).ok()).toBe(true);
  } finally { await switchGate(admin, false); await admin.close(); }
});
test('turning the switch off restores browsing and skipping; malformed switch writes require a fresh read', async ({ page, context, browser }) => {
  const admin = await browser.newContext({ baseURL }); await login(admin, true); await switchGate(admin, true);
  try {
    await page.goto('/activities'); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toBeVisible();
    const control = await admin.newPage(); await control.goto('/admin/music-access');
    await control.route('**/api/v2/admin/music-access', async route => { if (route.request().method() !== 'POST') return route.continue(); const response = await route.fetch(); await route.fulfill({ response, body: '{' }); });
    await control.getByRole('checkbox').check(); await control.getByRole('button', { name: '關閉成分門檻', exact: true }).click();
    await expect(control.getByText('尚未確認修改結果，請重新讀取目前設定後核對。', { exact: true })).toBeVisible();
    await expect(control.getByRole('button', { name: '關閉成分門檻', exact: true })).toBeDisabled();
    await control.getByRole('button', { name: '重新讀取設定', exact: true }).click();
    await expect(control.getByRole('status')).toHaveText('成分必填：已關閉');
    await page.reload(); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toHaveCount(0);
    await login(context); await page.goto('/welcome'); await expect(page.getByRole('button', { name: '略過設定', exact: true })).toBeVisible();
  } finally { await switchGate(admin, false); await admin.close(); }
});
