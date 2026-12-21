import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
import { damageDraft, denyDraftWrites, durableRows } from './draft-helpers';
const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
const appearanceKey = 'qgroup:appearance:v1';
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
const nickname = (page: Page) => page.getByLabel('站內稱呼', { exact: true });
const save = (page: Page) => page.getByRole('button', { name: '保存稱呼', exact: true });
async function saved(page: Page) { await expect(page.getByText('已保存稱呼。', { exact: true })).toBeVisible(); }

test('direct guest entry retains the nickname login destination and appearance needs no account', async ({ page }) => {
  await page.goto('/beta/me/profile');
  await expect(page.getByRole('heading', { name: '站內稱呼', exact: true })).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: '登入', exact: true })).toHaveAttribute('href', '/beta/login?returnTo=%2Fbeta%2Fme%2Fprofile');
  await page.goto('/beta/me/appearance');
  await expect(page.getByRole('button', { name: '深色', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('saving a nickname updates an open personal page and preserves account and QQ identity', async ({ page, context }) => {
  await login(context); const before = await (await context.request.get('/api/v2/session')).json();
  const other = await context.newPage(); await other.goto('/beta/me');
  await page.goto('/beta/me/profile'); await expect(save(page)).toHaveCount(0);
  await nickname(page).fill('新的站內稱呼'); await save(page).click(); await saved(page);
  await expect(nickname(page)).toBeFocused(); await expect(save(page)).toHaveCount(0);
  await expect(other.locator('.beta-personal-identity')).toContainText('新的站內稱呼');
  const after = await (await context.request.get('/api/v2/session')).json();
  expect(after.scope).toBe(before.scope); expect(after.qq).toEqual(before.qq);
  await page.getByRole('button', { name: '我的選單', exact: true }).click();
  await expect(page.locator('.beta-account-name')).toContainText('新的站內稱呼'); await other.close();
});

test('a late save keeps the focus the user moved to', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/profile'); await nickname(page).fill('保存時繼續操作');
  let release!: () => void; const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v2/me/profile', async route => { if (route.request().method() === 'PUT') await waiting; await route.continue(); });
  try {
    await save(page).click(); const brand = page.getByRole('link', { name: '群聚', exact: true }); await brand.focus();
    release(); await saved(page); await expect(brand).toBeFocused();
  } finally { release(); }
});

test('uncertain nickname outcome survives reload and retries the same request once', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/profile');
  const attempts: { key: string | undefined; body: unknown }[] = [];
  await page.route('**/api/v2/me/profile', async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    attempts.push({ key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON() });
    const response = await route.fetch(); await route.fulfill(attempts.length === 1 ? { response, body: '{' } : { response });
  });
  await nickname(page).fill('保留原請求'); await save(page).click();
  await expect(page.getByRole('button', { name: '重試修改', exact: true })).toBeEnabled(); await expect(nickname(page)).toBeDisabled();
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await page.getByRole('button', { name: '重試修改', exact: true }).click(); await saved(page);
  expect(attempts).toHaveLength(2); expect(attempts[0]!.key).toBeTruthy(); expect(attempts[1]).toEqual(attempts[0]);
  const viewer = await (await context.request.get('/api/v2/session')).json();
  const history = await (await context.request.get('/api/v2/me/account-history', { headers: { 'X-Account-Scope': viewer.scope } })).json();
  expect(history.history.filter((row: { action: string }) => row.action === 'nickname_changed')).toHaveLength(1);
});

test('conflict reads the current nickname without losing input before explicit resave', async ({ page, context, browser }) => {
  await login(context); const remote = await browser.newContext({ baseURL: origin }); await login(remote);
  try {
    await page.goto('/beta/me/profile'); await nickname(page).fill('保留我的輸入');
    const other = await remote.newPage(); await other.goto('/me/profile'); await nickname(other).fill('另一裝置稱呼'); await save(other).click(); await saved(other);
    await save(page).click(); await expect(page.getByRole('button', { name: '讀取最新稱呼', exact: true })).toBeEnabled();
    await expect(nickname(page)).toHaveValue('保留我的輸入');
    await page.getByRole('button', { name: '讀取最新稱呼', exact: true }).click();
    await expect(page.getByText('目前稱呼：另一裝置稱呼', { exact: true })).toBeVisible(); await expect(nickname(page)).toHaveValue('保留我的輸入');
    await save(page).click(); await saved(page);
  } finally { await remote.close(); }
});

test('Beta and legacy share one nickname draft and leaving returns to the personal link', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me');
  const link = page.locator('.beta-personal-groups').getByRole('link', { name: '站內稱呼', exact: true }); await link.click();
  await nickname(page).fill('新舊版共用原稿'); await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click();
  await expect(page).toHaveURL(origin + '/beta/me'); await expect(link).toBeFocused();
  await page.goto('/me/profile'); await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click(); await expect(nickname(page)).toHaveValue('新舊版共用原稿');
  await page.getByRole('link', { name: '回到帳號', exact: true }).click(); await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click();
  await page.goto('/beta/me/profile'); await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expect(nickname(page)).toHaveValue('新舊版共用原稿'); expect((await durableRows(page)).filter(row => row.key.includes('account-profile:v1:'))).toHaveLength(1);
});

test('nickname storage failure blocks writes and damaged originals remain recoverable', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/profile'); await denyDraftWrites(page, 'account-profile:');
  let writes = 0; page.on('request', request => { if (request.method() === 'PUT' && request.url().endsWith('/me/profile')) writes++; });
  await nickname(page).fill('尚未送出'); await save(page).click();
  await expect(page.getByText('無法保存原稿及操作編號，尚未送出。', { exact: true })).toBeVisible(); expect(writes).toBe(0);
  const clean = await context.newPage(); await clean.goto('/beta/me/profile'); await nickname(clean).fill('損壞前原稿');
  await expect(clean.getByText('正在保存本機原稿…', { exact: true })).toHaveCount(0); await damageDraft(clean, 'account-profile:', 'damaged beta nickname');
  clean.on('dialog', dialog => void dialog.accept()); await clean.reload(); await expect(nickname(clean)).toBeDisabled();
  await clean.getByRole('button', { name: '保全原稿後繼續', exact: true }).click(); await expect(nickname(clean)).toBeEnabled();
  expect((await durableRows(clean, 'versions')).map(row => row.raw)).toContain('damaged beta nickname'); await clean.close();
});

test('switching accounts keeps nickname drafts isolated', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/profile'); await nickname(page).fill('Alice 未保存');
  page.on('dialog', dialog => void dialog.accept()); await login(context, 'bob'); await page.reload();
  await expect(nickname(page)).toHaveValue('小白'); await login(context); await page.reload();
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click(); await expect(nickname(page)).toHaveValue('Alice 未保存');
});

test('themes apply immediately across tabs and routes and follow system after reload', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' }); await page.goto('/beta/me/appearance');
  const other = await context.newPage(); await other.goto('/beta/activities');
  await page.getByRole('button', { name: '淺色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light'); await expect(other.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload(); await expect(page.getByRole('button', { name: '淺色', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '跟隨系統', exact: true }).click(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' }); await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).theme, appearanceKey)).toBe('system'); await other.close();
});

test('appearance preserves corrupt storage and can retry a denied save', async ({ page }) => {
  await page.goto('/beta/me/appearance'); await page.evaluate(key => localStorage.setItem(key, '{damaged'), appearanceKey); await page.reload();
  await expect(page.getByRole('alert')).toContainText('無法讀取外觀偏好'); await page.getByRole('button', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); expect(await page.evaluate(key => localStorage.getItem(key), appearanceKey)).toBe('{damaged');
  await page.getByRole('button', { name: '保全原偏好後保存', exact: true }).click();
  expect(await page.evaluate(key => Object.keys(localStorage).filter(k => k.startsWith(key + ':recovery:')).map(k => localStorage.getItem(k)), appearanceKey)).toEqual(['{damaged']);
  await page.evaluate(() => { const original = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw Error('denied'); }; window.addEventListener('test:restore-storage', () => { Storage.prototype.setItem = original; }, { once: true }); });
  await page.getByRole('button', { name: '淺色', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('無法保存外觀偏好');
  await page.evaluate(() => window.dispatchEvent(new Event('test:restore-storage'))); await page.getByRole('button', { name: '重試保存偏好', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0); expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).theme, appearanceKey)).toBe('light');
});

test('appearance and its legacy extension return to the original link and position', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 390, height: 600 }); await page.goto('/beta/me');
  const link = page.locator('.beta-personal-groups').getByRole('link', { name: '外觀', exact: true }); await link.scrollIntoViewIfNeeded(); await link.focus();
  const y = await page.evaluate(() => scrollY); await link.click(); await expect(page).toHaveURL(origin + '/beta/me/appearance');
  const more = page.getByRole('link', { name: /^更多外觀設定/ }); await more.click(); await expect(page).toHaveURL(origin + '/me/appearance');
  await page.goBack(); await expect(more).toBeFocused();
  await page.getByRole('button', { name: '返回', exact: true }).click(); await expect(link).toBeFocused();
  await expect.poll(() => page.evaluate(previous => Math.abs(scrollY - previous), y)).toBeLessThan(3);
});

test('both settings fit narrow light and dark screens and retain keyboard selection focus', async ({ page, context }) => {
  await login(context);
  for (const route of ['/beta/me/profile', '/beta/me/appearance']) {
    await page.goto(route);
    for (const width of [320, 390, 1440]) for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height: 740 }); await page.emulateMedia({ colorScheme });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (route.endsWith('/appearance')) {
        const first = page.getByRole('button', { name: '跟隨系統', exact: true }); await first.focus(); await first.press('ArrowRight');
        const light = page.getByRole('button', { name: '淺色', exact: true }); await expect(light).toBeFocused(); await light.press('Space'); await expect(light).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => {
          const selected = await light.boundingBox(), indicator = await page.locator('.segments .switch').boundingBox();
          return selected && indicator ? Math.max(Math.abs(selected.x - indicator.x), Math.abs(selected.width - indicator.width)) : Infinity;
        }).toBeLessThan(2);
        expect((await light.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

test('a second nickname save can restore the original name after session refresh', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/profile'); await expect(nickname(page)).toBeEnabled();
  const original = await nickname(page).inputValue();
  await nickname(page).fill('先修改再恢復'); await save(page).click(); await saved(page); await expect(save(page)).toHaveCount(0);
  await nickname(page).fill(original); await expect(nickname(page)).toHaveValue(original); await expect(save(page)).toBeEnabled();
  const [response] = await Promise.all([page.waitForResponse(response => response.request().method() === 'PUT' && new URL(response.url()).pathname === '/api/v2/me/profile'), save(page).click()]);
  expect(response.status()).toBe(200); await expect(save(page)).toHaveCount(0);
  expect((await (await context.request.get('/api/v2/session')).json()).nickname).toBe(original);
});
