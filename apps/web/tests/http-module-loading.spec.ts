import { test, expect } from './fixtures';
import { durableRows } from './draft-helpers';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;

test('a failed initial validator leaves an actionable shell and keeps the complete destination', async ({ page }) => {
  let blocked = true, api = 0;
  await page.route(/\/assets\/core\.generated-[\w-]+\.js$/, route => blocked ? route.abort('failed') : route.continue());
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) api++; });
  const destination = '/activities?invite=retained&from=%2Fme%3Ftab%3Doverview#participants';
  await page.goto(destination);
  await expect(page.locator('#initial-shell [role=alert]')).toContainText('頁面未能載入');
  const retry = page.locator('#initial-shell').getByRole('link', { name: '重新載入', exact: true });
  await expect(retry).toHaveAttribute('href', destination); expect(api).toBe(0);
  blocked = false; await retry.click();
  await expect(page.locator('.activity-row').first()).toBeVisible();
  expect(page.url()).toBe(origin + destination);
});

test('a failed deferred validator preserves a pending nickname command through reload and retries its original UUID and body', async ({ page, context }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  const destination = '/me/profile?from=%2Fme%3Ftab%3Dsettings#nickname';
  await page.goto(destination);
  const keys: string[] = [], bodies: unknown[] = [];
  let lose = true;
  await page.route('**/api/v2/me/profile', async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!); bodies.push(route.request().postDataJSON());
    const response = await route.fetch();
    if (lose) { lose = false; await route.fulfill({ response, body: '{' }); }
    else await route.fulfill({ response });
  });
  await page.getByLabel('站內稱呼', { exact: true }).fill('保留原操作與成分');
  await page.getByRole('button', { name: '保存稱呼', exact: true }).click();
  await expect(page.getByText('伺服器回覆無法讀取，無法顯示操作結果。 請按「確認修改結果」重試。', { exact: true })).toBeVisible();
  const original = await durableRows(page); expect(keys).toHaveLength(1);
  let blocked = true, reads = 0;
  await page.route(/\/assets\/me-profile\.generated-[\w-]+\.js$/, route => blocked ? route.abort('failed') : route.continue());
  page.on('request', request => { if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/v2/me/profile') reads++; });
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await expect(page.getByText('操作元件未能載入，請連線後重新載入；已保存的草稿會保留。', { exact: true })).toBeVisible();
  expect(reads).toBe(0); expect(keys).toHaveLength(1); expect(await durableRows(page)).toEqual(original);
  const retry = page.locator('.failure').getByRole('link', { name: '重新載入', exact: true });
  await expect(retry).toHaveAttribute('href', destination);
  blocked = false; await retry.click();
  await expect(page.getByLabel('站內稱呼', { exact: true })).toHaveValue('保留原操作與成分');
  await page.getByRole('button', { name: '確認修改結果', exact: true }).click();
  await expect(page.getByText('已保存稱呼。', { exact: true })).toBeVisible();
  expect(keys).toHaveLength(2); expect(keys[1]).toBe(keys[0]); expect(bodies[1]).toEqual(bodies[0]);
  expect(page.url()).toBe(origin + destination);
});
