import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test.use({ musicMatches: true });
test('blocking removes a member from selectors and my matches; unblocking restores both', async ({ page, context, browser }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  const admin = await browser.newContext({ baseURL: origin });
  await admin.addCookies([{ name: 'kanban_session', value: 'fixture-registration-admin', url: origin, httpOnly: true, sameSite: 'Lax' }]);
  try {
    const session = await (await admin.request.get('/api/v2/session')).json();
    const headers = { Origin: origin, 'X-Account-Scope': session.scope, 'X-CSRF-Token': session.csrf };
    const access = await (await admin.request.get('/api/v2/admin/session', { headers })).json();
    const change = (blocked: boolean, revision: number) => admin.request.post('/api/v2/admin/users/bob/blacklist', { headers: { ...headers, 'X-Admin-CSRF': access.adminCsrf, 'Idempotency-Key': crypto.randomUUID() }, data: { blocked, revision, confirm: true } });
    await page.goto('/people'); await expect(page.getByText('共同最多', { exact: true }).first()).toBeVisible();
    expect((await change(true, 0)).ok()).toBe(true);
    await page.reload(); await expect(page.getByText('三項同好', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('共同最多', { exact: true })).toHaveCount(0);
    await page.goto('/music/entries/main-0'); await expect(page.getByText('三項同好', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('共同最多', { exact: true })).toHaveCount(0);
    expect((await change(false, 1)).ok()).toBe(true);
    await page.reload(); await expect(page.getByText('共同最多', { exact: true }).first()).toBeVisible();
    await page.goto('/people'); await expect(page.getByText('共同最多', { exact: true }).first()).toBeVisible();
  } finally { await admin.close(); }
});
