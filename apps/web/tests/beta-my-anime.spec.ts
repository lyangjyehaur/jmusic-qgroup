import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';
import { selectControl } from './kimi-controls';
import { denyDraftWrites, durableRows } from './draft-helpers';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
const shareLabel = '向登入會員顯示觀看與會唱標記，並參與番劇匹配';
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function session(context: BrowserContext) { return (await context.request.get('/api/v2/session')).json(); }
async function post(context: BrowserContext, path: string, data: object) {
  const viewer = await session(context);
  const response = await context.request.post(path, { headers: { Origin: origin, 'x-account-scope': viewer.scope,
    'x-csrf-token': viewer.csrf, 'idempotency-key': crypto.randomUUID() }, data });
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}
async function create(context: BrowserContext, title = '測試番劇', airDate = '2022-10-08') {
  return (await post(context, '/api/v2/anime', { command: 'manual', title, originalTitle: 'Original ' + title,
    aliases: [title + '別名'], airDate, format: 'TV', episodes: 12 })).id as string;
}
async function watch(context: BrowserContext, entryId: string, patch = {}) {
  return post(context, '/api/v2/me/anime', { command: 'watch', entryId, status: 'watching', liking: 1, progress: 3, revision: 0, ...patch });
}
async function mine(context: BrowserContext) {
  const viewer = await session(context);
  return (await context.request.get('/api/v2/me/anime', { headers: { 'x-account-scope': viewer.scope } })).json();
}

test('personal and discovery entries stay in Beta; filters and edits return to the exact list', async ({ page, context }) => {
  await login(context);
  const old = await create(context, '舊作品', '2000-01-01'), current = await create(context, '新作品', '2024-01-01'), liked = await create(context, '只標記喜好', '2021-01-01');
  await watch(context, old); await watch(context, current, { status: 'planned', progress: null });
  await watch(context, liked, { status: 'unknown', liking: 2, progress: null });
  await page.goto('/beta/me'); await page.getByRole('link', { name: '我的番劇', exact: true }).click();
  const rows = page.getByRole('list', { name: '我的番劇' }).getByRole('link');
  await expect(rows).toHaveCount(3); await expect(rows.first()).toContainText('新作品');
  await selectControl(page.getByRole('combobox', { name: '排序', exact: true }), { label: '年份：舊到新' });
  await expect(rows.first()).toContainText('舊作品');
  await selectControl(page.getByRole('combobox', { name: '觀看狀態篩選' }), { label: '正在看' });
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: '搜尋我的番劇', exact: true }).click();
  await page.getByRole('searchbox', { name: '搜尋我的番劇' }).fill('Original 舊作品');
  await expect(page).toHaveURL(/q=Original\+/);
  const path = page.url(); await rows.first().click(); await expect(page).toHaveURL(origin + '/beta/interests/anime/' + old);
  await selectControl(page.getByRole('combobox', { name: '喜好程度' }), { label: '很喜歡' });
  await expect(page.locator('.beta-toasts').getByRole('status')).toHaveText('已保存。');
  const progress = page.getByRole('spinbutton', { name: '已看集數' }); await expect(progress).toBeEnabled(); await progress.fill('5');
  await page.getByRole('button', { name: '保存進度', exact: true }).click(); await expect(progress).toBeEnabled();
  await page.getByRole('button', { name: '返回', exact: true }).click(); await expect(page).toHaveURL(path);
  await expect(rows.first()).toBeFocused(); await expect(rows.first()).toContainText('5 / 12 集'); await expect(rows.first()).toContainText('很喜歡');
  await page.getByRole('searchbox', { name: '搜尋我的番劇' }).press('Escape');
  await selectControl(page.getByRole('combobox', { name: '觀看狀態篩選' }), { label: '未標記' });
  await expect(rows).toHaveCount(1); await expect(rows).toContainText('只標記喜好');
  await page.getByRole('link', { name: '探索番劇', exact: true }).click();
  await page.getByRole('link', { name: '我的番劇', exact: true }).click();
  await expect(page).toHaveURL(origin + '/beta/me/anime');
  await page.getByRole('button', { name: '返回', exact: true }).click(); await expect(page).toHaveURL(origin + '/beta/interests/anime');
});

test('search covers later records and returning restores the expanded list, scroll and focus', async ({ page, context }) => {
  await login(context); const id = await create(context);
  let entries: { id: string; [key: string]: unknown }[] = [];
  await page.route('**/api/v2/anime*', async route => {
    const data = await (await route.fetch()).json();
    entries = Array.from({ length: 40 }, (_, i) => ({ ...data.entries.find((entry: { id: string }) => entry.id === id),
      id: i === 35 ? id : 'a_' + i.toString(16).padStart(24, '0'), title: '作品 ' + i, aliases: ['別名 ' + i] }));
    await route.fulfill({ json: { entries } });
  });
  await page.route('**/api/v2/me/anime', async route => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: { ...data, preferences: Array.from({ length: 40 }, (_, i) => ({ entryId: i === 35 ? id : 'a_' + i.toString(16).padStart(24, '0'), status: 'watching', liking: 1, progress: 0, revision: 0 })) } });
  });
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/beta/me/anime?status=watching');
  const rows = page.getByRole('list', { name: '我的番劇' }).getByRole('link'); await expect(rows).toHaveCount(24);
  await page.getByRole('button', { name: '搜尋我的番劇', exact: true }).click();
  const search = page.getByRole('searchbox', { name: '搜尋我的番劇' }); await search.fill('別名 39'); await expect(rows).toHaveCount(1); await expect(rows).toContainText('作品 39');
  await search.press('Escape'); await page.getByRole('button', { name: /顯示更多/ }).click(); await expect(rows).toHaveCount(40);
  const row = rows.filter({ hasText: '作品 35' }); await row.scrollIntoViewIfNeeded(); const y = await page.evaluate(() => scrollY); await row.click();
  await page.getByRole('button', { name: '返回', exact: true }).click(); await expect(page).toHaveURL(origin + '/beta/me/anime?status=watching&take=48');
  await expect(rows).toHaveCount(40); await expect(row).toBeFocused(); await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(4);
  await selectControl(page.getByRole('combobox', { name: '觀看狀態篩選' }), { label: '看過' });
  await expect(page.getByText('沒有符合此觀看狀態的紀錄。')).toBeVisible(); await expect(page).not.toHaveURL(/take=/);
});

test('sharing retries the same payload and request after a lost response and reload', async ({ page, context }) => {
  await login(context); const id = await create(context); await watch(context, id); await page.goto('/beta/me/anime');
  const checkbox = page.getByRole('checkbox', { name: shareLabel }); await expect(checkbox).toBeEnabled();
  const attempts: { key: string; body: unknown }[] = []; let lose = true;
  await page.route('**/api/v2/me/anime', async route => {
    if (route.request().method() === 'POST') {
      attempts.push({ key: route.request().headers()['idempotency-key']!, body: route.request().postDataJSON() });
      if (lose) { lose = false; await route.fetch(); return route.abort(); }
    }
    return route.continue();
  });
  await checkbox.click(); await expect(page.getByRole('button', { name: '重試保存', exact: true })).toBeVisible();
  await expect(page.locator('.beta-toasts').getByRole('alert')).toContainText('重試保存');
  await page.reload(); await expect(page.getByRole('button', { name: '恢復本機原稿', exact: true })).toHaveCount(0);
  await expect(checkbox).toBeDisabled(); await page.getByRole('button', { name: '重試保存', exact: true }).click();
  await expect(checkbox).toBeEnabled(); await expect(checkbox).toBeChecked(); expect(attempts).toHaveLength(2); expect(attempts[1]).toEqual(attempts[0]);
  expect(await mine(context)).toMatchObject({ shared: true, revision: 1 });
  await checkbox.click(); await expect(checkbox).toBeEnabled(); await expect(checkbox).not.toBeChecked();
  await expect(page.getByRole('list', { name: '我的番劇' })).toContainText('測試番劇');
  expect((await mine(context)).preferences).toHaveLength(1);
});

test('sharing conflict refreshes the revision and reports failure before a new explicit save', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/anime'); const checkbox = page.getByRole('checkbox', { name: shareLabel }); await expect(checkbox).toBeEnabled();
  await post(context, '/api/v2/me/anime', { command: 'sharing', shared: false, revision: 0 });
  await checkbox.click(); await expect(page.locator('.beta-toasts').getByRole('alert')).toContainText('操作失敗');
  await expect(checkbox).toBeEnabled(); await expect(checkbox).not.toBeChecked(); await expect(page.getByRole('button', { name: '重試保存', exact: true })).toHaveCount(0);
  await checkbox.click(); await expect(checkbox).toBeEnabled(); await expect(checkbox).toBeChecked();
  expect(await mine(context)).toMatchObject({ shared: true, revision: 2 });
});

test('a failed local draft commit prevents sharing from being sent', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/anime'); const checkbox = page.getByRole('checkbox', { name: shareLabel }); await expect(checkbox).toBeEnabled();
  let writes = 0; page.on('request', request => { if (request.url().endsWith('/api/v2/me/anime') && request.method() === 'POST') writes++; });
  await denyDraftWrites(page, 'anime-draft'); await checkbox.click(); await expect(page.getByRole('alert').filter({ hasText: '無法保存原稿及操作編號' })).toBeVisible();
  expect(writes).toBe(0); expect((await mine(context)).shared).toBe(false);
});

test('the original progress draft opens in Beta and remains private across account changes', async ({ page, context }) => {
  await login(context); const id = await create(context); await page.goto('/anime/' + id);
  await page.getByRole('spinbutton', { name: '看到第幾集', exact: true }).fill('4');
  await expect.poll(async () => (await durableRows(page)).some(row => row.key.endsWith(':' + id) && row.raw.includes('"value":"4"'))).toBe(true);
  await page.goto('/beta/interests/anime/' + id); await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  const progress = page.getByRole('spinbutton', { name: '已看集數' }); await expect(progress).toHaveValue('4');
  await page.getByRole('button', { name: '保存進度', exact: true }).click(); await expect(progress).toBeEnabled();
  await page.getByRole('link', { name: '我的番劇', exact: true }).click(); await expect(page.getByRole('list', { name: '我的番劇' })).toContainText('4 / 12 集');
  await login(context, 'bob'); await page.reload(); await expect(page.getByText('還沒有觀看紀錄，可到探索番劇標記。')).toBeVisible();
  await expect(page.getByRole('list', { name: '我的番劇' })).toHaveCount(0);
  await context.clearCookies(); await page.reload(); await expect(page.getByRole('link', { name: '前往登入', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: shareLabel })).toHaveCount(0);
});

test('personal anime read failure has a retry and never renders stale private records', async ({ page, context }) => {
  await login(context); const id = await create(context); await watch(context, id); await page.goto('/beta/me/anime');
  await expect(page.getByRole('list', { name: '我的番劇' })).toBeVisible();
  await page.route('**/api/v2/me/anime', route => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: '番劇紀錄暫時無法讀取' } }));
  await page.goto('/beta/me'); await page.getByRole('link', { name: '我的番劇', exact: true }).click();
  await expect(page.getByText('番劇紀錄暫時無法讀取').first()).toBeVisible(); await expect(page.getByRole('list', { name: '我的番劇' })).toHaveCount(0);
  await page.unroute('**/api/v2/me/anime'); await page.getByRole('button', { name: '重新讀取', exact: true }).click();
  await expect(page.getByRole('list', { name: '我的番劇' })).toContainText('測試番劇');
});

for (const width of [320, 390, 768, 1440]) test('personal anime controls and long titles fit ' + width + 'px in both themes', async ({ page, context }) => {
  await login(context); const id = await create(context, '番劇長名稱'.repeat(30)); await watch(context, id);
  await page.setViewportSize({ width, height: 844 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme }); await page.goto('/beta/me/anime');
    await expect(page.getByRole('list', { name: '我的番劇' })).toBeVisible();
    for (const name of ['觀看狀態篩選', '排序']) {
      const control = page.getByRole('combobox', { name, exact: true }); await expect(control).toBeVisible();
      await control.click(); await expect(page.getByRole('listbox')).toBeVisible();
      const box = await page.getByRole('listbox').boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await page.keyboard.press('Escape'); await expect(control).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
