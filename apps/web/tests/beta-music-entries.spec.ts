import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { selectControl } from './kimi-controls';
import { denyDraftWrites, durableRows } from './draft-helpers';
const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
const base = '/beta/me/music/entries', endpoint = '/api/v2/me/music/entries';
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function auth(context: BrowserContext) {
  const s = await (await context.request.get('/api/v2/session')).json();
  return { Origin: origin, 'X-Account-Scope': s.scope, 'X-CSRF-Token': s.csrf, 'Idempotency-Key': crypto.randomUUID() };
}
async function mine(context: BrowserContext) { return (await context.request.get(endpoint, { headers: await auth(context) })).json(); }
async function seed(context: BrowserContext, name = '自建樂團', kind: 'main' | 'sub' = 'sub') {
  const m = await mine(context), r = await context.request.post(endpoint, { headers: await auth(context),
    data: { command: 'create', profileId: m.profileId, musicEpoch: m.musicEpoch, name, kind, category: '乐队', confirm: true } });
  expect(r.status(), await r.text()).toBe(200); return (await r.json()).id as string;
}
const field = (page: Page) => page.getByLabel('詞條名稱（最多 24 字）', { exact: true });
async function save(page: Page, command: 'create' | 'update' | 'delete' = 'create') {
  await page.getByRole('checkbox', { name: command === 'delete' ? '確認刪除此詞條。' : '已核對名稱、類型與分類，確認保存。', exact: true }).check();
  await page.getByRole('button', { name: command === 'create' ? '建立詞條' : command === 'delete' ? '刪除詞條' : '保存詞條', exact: true }).click();
}

test('opens from my music, creates a blank profile and edits then deletes in Beta dialogs', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/music');
  await page.getByRole('button', { name: '更多成分功能' }).click();
  await page.getByRole('menuitem', { name: '我的詞條', exact: true }).click();
  await expect(page).toHaveURL(origin + base);
  await page.getByRole('link', { name: '建立詞條', exact: true }).click();
  await expect(page.getByText('建立詞條會同時建立空白成分；不會自動選取詞條。')).toBeVisible();
  await field(page).fill('新建樂團'); await selectControl(page.getByRole('combobox', { name: '詞條分類', exact: true }), { label: '樂隊' });
  await save(page); await expect(page).toHaveURL(origin + base);
  await expect(page.getByRole('link', { name: '新建樂團', exact: true })).toBeVisible();
  const m = await mine(context); expect(m.profileId).toBeTruthy();
  const profile = await (await context.request.get('/api/v2/me/music', { headers: await auth(context) })).json();
  expect(profile.selections).toEqual([]);
  await page.getByRole('link', { name: '編輯 新建樂團', exact: true }).click();
  await field(page).fill('改名樂團'); await selectControl(page.getByRole('combobox', { name: '詞條類型', exact: true }), { label: '領域' });
  await expect(page.getByRole('combobox', { name: '詞條分類', exact: true })).toHaveCount(0);
  await save(page, 'update'); await expect(page).toHaveURL(origin + base);
  await expect(page.getByRole('link', { name: '編輯 改名樂團', exact: true })).toBeFocused();
  await page.getByRole('link', { name: '編輯 改名樂團', exact: true }).click();
  await selectControl(page.getByRole('combobox', { name: '詞條類型', exact: true }), { label: '細分' });
  await expect(page.getByRole('combobox', { name: '詞條分類', exact: true })).toContainText('樂隊');
  await save(page, 'update'); await expect(page).toHaveURL(origin + base);
  await page.getByRole('link', { name: '刪除 改名樂團', exact: true }).click();
  await save(page, 'delete'); await expect(page).toHaveURL(origin + base);
  await expect(page.getByText('尚未建立詞條。', { exact: true })).toBeVisible();
});

test('preserves URL, list position and focus when closing a dialog and visiting the entry', async ({ page, context }) => {
  await login(context); const id = await seed(context);
  await page.goto(base + '?from=music#mine');
  await page.getByRole('link', { name: '編輯 自建樂團', exact: true }).click();
  await page.getByRole('button', { name: '關閉詞條', exact: true }).click();
  await expect(page).toHaveURL(origin + base + '?from=music#mine');
  await expect(page.getByRole('link', { name: '編輯 自建樂團', exact: true })).toBeFocused();
  await page.getByRole('link', { name: '自建樂團', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/beta/interests/music/' + id));
  await page.goBack(); await expect(page).toHaveURL(origin + base + '?from=music#mine');
  await expect(page.getByRole('link', { name: '自建樂團', exact: true })).toBeFocused();
});

test('shares the legacy draft, retains it on close and restores it after returning', async ({ page, context }) => {
  await login(context); await page.goto('/me/music/entries/new'); await field(page).fill('舊版未送出名稱');
  page.on('dialog', dialog => void dialog.accept()); await page.goto(base + '/new');
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expect(field(page)).toHaveValue('舊版未送出名稱');
  await field(page).fill('新版繼續修改'); await page.getByRole('button', { name: '關閉詞條', exact: true }).click();
  await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click();
  await expect(page).toHaveURL(origin + base);
  await page.getByRole('link', { name: '建立詞條', exact: true }).click();
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expect(field(page)).toHaveValue('新版繼續修改'); await save(page);
  await expect(page).toHaveURL(origin + base);
  expect((await mine(context)).entries.map((entry: { name: string }) => entry.name)).toEqual(['新版繼續修改']);
});

test('keeps normalized duplicates and their Beta return destination without submitting automatically', async ({ page, context }) => {
  await login(context); const id = await seed(context, 'Ｓtraße'); await page.goto(base + '/new');
  await field(page).fill('stras\u200bse');
  await expect(page.getByRole('link', { name: '查看既有詞條', exact: true })).toHaveAttribute('href', '/beta/interests/music/' + id);
  await save(page); await expect(page.getByText('已有「Ｓtraße」詞條，請選用既有詞條', { exact: true })).toBeVisible();
  await expect(field(page)).toHaveValue('stras\u200bse');
});

test('rebases a concurrent edit, preserves input and requires confirmation again', async ({ page, context }) => {
  await login(context); const id = await seed(context); await page.goto(base + '/' + id + '/edit');
  await field(page).fill('保留輸入'); const m = await mine(context), e = m.entries[0];
  expect((await context.request.post(endpoint, { headers: await auth(context), data: { command: 'update', id,
    profileId: m.profileId, musicEpoch: m.musicEpoch, revision: e.revision, name: '其他新名稱', kind: e.kind, category: e.category, confirm: true } })).status()).toBe(200);
  await save(page, 'update'); await expect(page.getByText('詞條已有更新；輸入保留，請核對目前版本後再保存', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '核對最新詞條，保留輸入', exact: true }).click();
  await expect(field(page)).toHaveValue('保留輸入');
  await expect(page.getByRole('checkbox', { name: '已核對名稱、類型與分類，確認保存。', exact: true })).not.toBeChecked();
  await save(page, 'update'); await expect(page).toHaveURL(origin + base);
});

test('blocks deletion while selected and keeps creator locking after another member withdraws', async ({ page, context, browser }) => {
  await login(context); const id = await seed(context); const other = await browser.newContext({ baseURL: origin });
  try {
    await login(other, 'bob'); const p = await (await other.request.get('/api/v2/me/music', { headers: await auth(other) })).json();
    const put = async (selections: object[], revision: number, profileId: string | null) => other.request.put('/api/v2/me/music', {
      headers: await auth(other), data: { profileId, revision, musicEpoch: 0, selections } });
    const r = await put([{ entryId: id, level: 3 }], p?.revision ?? 0, p?.id ?? null); expect(r.status()).toBe(200);
    await page.goto(base); await expect(page.getByText('已被其他人選用，請聯絡管理員維護。', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: '刪除 自建樂團', exact: true })).toHaveCount(0);
    await page.goto(base + '/' + id + '/delete'); await expect(page.getByRole('button', { name: '刪除詞條', exact: true })).toBeDisabled();
    const current = await r.json(); expect((await put([{ entryId: 'main-0', level: 4 }], current.revision, current.id)).status()).toBe(200);
    await page.getByRole('button', { name: '核對最新詞條，保留輸入', exact: true }).click();
    await expect(page.getByText('取消選取後仍保留鎖定。', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '刪除詞條', exact: true })).toBeDisabled();
  } finally { await other.close(); }
});

for (const command of ['create', 'update', 'delete'] as const) test('retries exact ' + command + ' body and UUID after a lost response and reload', async ({ page, context }) => {
  await login(context); const id = command === 'create' ? '' : await seed(context);
  const url = command === 'create' ? base + '/new' : base + '/' + id + (command === 'update' ? '/edit' : '/delete');
  await page.goto(url); if (command !== 'delete') await field(page).fill('未知結果名稱');
  const keys: string[] = [], bodies: string[] = []; let first = true;
  await page.route('**/api/v2/me/music/entries', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!); bodies.push(route.request().postData()!);
    const response = await route.fetch(); if (first) { first = false; await route.fulfill({ response, body: '{' }); } else await route.fulfill({ response });
  });
  await save(page, command); await expect(page.getByRole('button', { name: '重試詞條操作', exact: true })).toBeVisible();
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await expect(page.getByRole('button', { name: '重試詞條操作', exact: true })).toBeVisible(); expect(keys).toHaveLength(1);
  await page.getByRole('button', { name: '重試詞條操作', exact: true }).click(); await expect(page).toHaveURL(origin + base);
  expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]); expect(bodies[0]).toBe(bodies[1]);
});

test('preserves a storage failure and sends no command before the record can be saved', async ({ page, context }) => {
  await login(context); await page.goto(base + '/new'); await field(page).fill('未送出詞條');
  await denyDraftWrites(page, 'qgroup:rebuild:music:entries:'); let writes = 0;
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/me/music/entries')) writes++; });
  await save(page); await expect(page.getByText('無法保存原稿及操作編號，尚未送出。', { exact: true })).toBeVisible();
  await expect(field(page)).toHaveValue('未送出詞條'); expect(writes).toBe(0);
  expect((await durableRows(page)).some(row => row.key.includes('music:entries:'))).toBe(true);
});

test('shows the quota for the selected type while preserving the other type and name', async ({ page, context }) => {
  await login(context); await seed(context, '領域甲', 'main'); await seed(context, '領域乙', 'main');
  await page.goto(base + '/new'); await field(page).fill('保留名称');
  await selectControl(page.getByRole('combobox', { name: '詞條類型', exact: true }), { label: '領域' });
  await expect(page.getByText('領域已達建立上限（2 個）。', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '建立詞條', exact: true })).toBeDisabled();
  await selectControl(page.getByRole('combobox', { name: '詞條類型', exact: true }), { label: '細分' });
  await expect(field(page)).toHaveValue('保留名称'); await save(page); await expect(page).toHaveURL(origin + base);
});

test('keeps keyboard controls and delete confirmation reachable in short, narrow light and dark views', async ({ page, context }) => {
  await login(context); const id = await seed(context, '很長的日文樂團名稱 ABC 123');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme }); await page.setViewportSize({ width: 320, height: 400 });
    await page.goto(base + '/' + id + '/edit'); await expect(field(page)).toBeVisible();
    await page.getByRole('combobox', { name: '詞條分類', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox', { name: '詞條分類', exact: true })).toBeVisible(); await page.keyboard.press('Escape');
    await expect(page.getByRole('combobox', { name: '詞條分類', exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: '關閉詞條', exact: true }).click(); await expect(page).toHaveURL(origin + base);
  }
  await page.goto(base + '/' + id + '/delete'); await page.getByRole('checkbox', { name: '確認刪除此詞條。' }).check();
  await page.getByRole('button', { name: '刪除詞條', exact: true }).click(); await expect(page).toHaveURL(origin + base);
});

test('converts a native domain to a subcategory without keeping the domain category', async ({ page, context }) => {
  await login(context); const id = await seed(context, '新建領域', 'main');
  await page.goto(base + '/' + id + '/edit');
  await selectControl(page.getByRole('combobox', { name: '詞條類型', exact: true }), { label: '細分' });
  await expect(page.getByRole('combobox', { name: '詞條分類', exact: true })).toContainText('其他');
  await save(page, 'update'); await expect(page).toHaveURL(origin + base);
  const e = (await mine(context)).entries.find((entry: { id: string }) => entry.id === id);
  expect(e.kind).toBe('sub'); expect(e.category).toBe('其他');
});
