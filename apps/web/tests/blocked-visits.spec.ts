import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test('unified administrator history lists all blocked accounts and retains unblocked history with navigable filters', async ({ page, context, browser }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-registration-admin', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  const member = await browser.newContext({ baseURL: origin }), second = await browser.newContext({ baseURL: origin });
  await member.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  await second.addCookies([{ name: 'kanban_session', value: 'fixture-bob', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  try {
    for (const id of ['alice', 'bob']) {
      await page.goto('/admin/users/' + id);
      await page.getByRole('checkbox', { name: '確認拉黑此帳號', exact: true }).check();
      await page.getByRole('button', { name: '拉黑帳號', exact: true }).click();
      await expect(page.getByText('已拉黑 · 版本 1', { exact: true })).toBeVisible();
    }
    expect((await member.request.get('/api/v2/me/music?code=must-not-be-stored')).status()).toBe(403);
    expect((await member.request.get('/api/v2/me/music?code=another-secret')).status()).toBe(403);
    expect((await member.request.get('/api/v2/session')).status()).toBe(200);
    expect((await second.request.get('/api/v2/me/music')).status()).toBe(403);
    await page.goto('/admin'); await page.getByRole('link', { name: '拉黑訪問紀錄', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/blocked-visits$/);
    const panel = page.locator('#blocked-visits');
    await expect(panel).toContainText('永久保留');
    await expect(panel.getByRole('link', { name: '小青', exact: true }).first()).toBeVisible();
    await expect(panel.getByRole('link', { name: '小白', exact: true }).first()).toBeVisible();
    await expect(panel.getByText('2', { exact: true })).toBeVisible();
    await expect(panel).not.toContainText('must-not-be-stored');
    await panel.getByLabel('搜尋帳號').fill('小青'); await panel.getByRole('button', { name: '查詢', exact: true }).click();
    await expect(panel.getByRole('link', { name: '小白', exact: true })).toHaveCount(0);
    await panel.getByLabel('搜尋帳號').fill('missing-account'); await panel.getByRole('button', { name: '查詢', exact: true }).click();
    await expect(panel).toContainText('沒有符合條件的訪問紀錄');
    await page.goBack(); await expect(panel.getByLabel('搜尋帳號')).toHaveValue('小青');
    await expect(panel.getByRole('link', { name: '小青', exact: true }).first()).toBeVisible();
    await panel.getByLabel('訪問類型').click(); await page.getByRole('option', { name: '重查受限狀態', exact: true }).click();
    await panel.getByRole('button', { name: '查詢', exact: true }).click();
    await expect(panel.getByText('GET /api/v2/me/music', { exact: true })).toHaveCount(0);
    await expect(panel.getByText('GET /api/v2/session', { exact: true })).toBeVisible();
    await panel.getByLabel('開始日期').fill('2026-12-15'); await panel.getByLabel('結束日期').fill('2026-12-13');
    await panel.getByRole('button', { name: '查詢', exact: true }).click(); await expect(panel.getByRole('alert')).toHaveText('請核對帳號、訪問類型與開始／結束日期。');
    await page.goto('/admin/users/alice');
    await page.getByRole('checkbox', { name: '確認解除拉黑此帳號', exact: true }).check(); await page.getByRole('button', { name: '解除拉黑', exact: true }).click();
    await expect(page.getByText('正常 · 版本 2', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: '此帳號訪問紀錄', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/blocked-visits\?userId=alice$/);
    await expect(panel.getByText('GET /api/v2/me/music', { exact: true })).toBeVisible();
    await expect(panel).toContainText('已解除拉黑');
    await expect(panel.getByRole('link', { name: '小白', exact: true })).toHaveCount(0);
    await panel.getByRole('button', { name: '查看全部紀錄', exact: true }).click();
    await expect(panel.getByRole('link', { name: '小白', exact: true }).first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await member.close(); await second.close(); }
});
