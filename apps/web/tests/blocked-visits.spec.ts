import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test('administrator queries blocked visits, filters types and keeps history after unblocking', async ({ page, context, browser }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-registration-admin', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  const member = await browser.newContext({ baseURL: origin });
  await member.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  try {
    await page.goto('/admin/users/alice');
    await page.getByRole('checkbox', { name: '確認拉黑此帳號', exact: true }).check();
    await page.getByRole('button', { name: '拉黑帳號', exact: true }).click();
    await expect(page.getByText('已拉黑 · 版本 1', { exact: true })).toBeVisible();
    expect((await member.request.get('/api/v2/me/music?code=must-not-be-stored')).status()).toBe(403);
    expect((await member.request.get('/api/v2/me/music?code=another-secret')).status()).toBe(403);
    expect((await member.request.get('/api/v2/session')).status()).toBe(200);
    const panel = page.locator('#blocked-visits');
    await expect(panel).toContainText('紀錄持續保留，不按期限或筆數淘汰');
    await panel.getByRole('button', { name: '重新整理紀錄', exact: true }).click();
    await expect(panel.getByText('功能訪問被拒絕', { exact: true }).last()).toBeVisible();
    await expect(panel.getByText('GET /api/v2/me/music', { exact: true })).toBeVisible();
    await expect(panel.getByText('重查受限狀態', { exact: true }).last()).toBeVisible();
    await expect(panel.getByText('2', { exact: true })).toBeVisible();
    await expect(panel).not.toContainText('must-not-be-stored');
    await panel.getByLabel('訪問類型').click(); await page.getByRole('option', { name: '重查受限狀態', exact: true }).click();
    await panel.getByRole('button', { name: '查詢', exact: true }).click();
    await expect(panel.getByText('GET /api/v2/me/music', { exact: true })).toHaveCount(0);
    await expect(panel.getByText('GET /api/v2/session', { exact: true })).toBeVisible();
    await panel.getByLabel('開始日期').fill('2026-12-15'); await panel.getByLabel('結束日期').fill('2026-12-13');
    await panel.getByRole('button', { name: '查詢', exact: true }).click(); await expect(panel.getByRole('alert')).toHaveText('請核對開始與結束日期。');
    await page.getByRole('checkbox', { name: '確認解除拉黑此帳號', exact: true }).check(); await page.getByRole('button', { name: '解除拉黑', exact: true }).click();
    await expect(page.getByText('正常 · 版本 2', { exact: true })).toBeVisible();
    await panel.getByLabel('開始日期').fill(''); await panel.getByLabel('結束日期').fill(''); await panel.getByLabel('訪問類型').click(); await page.getByRole('option', { name: '全部', exact: true }).click();
    await panel.getByRole('button', { name: '查詢', exact: true }).click(); await expect(panel.getByText('GET /api/v2/me/music', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await member.close(); }
});
