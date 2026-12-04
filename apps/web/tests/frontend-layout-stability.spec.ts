import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
function delay(page: Page, path: string) {
  let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  const ready = page.route(url => url.pathname === '/api/v2/' + path, async route => { reached(); await pending; await route.continue(); });
  return { ready, arrived, release: () => release() };
}
async function switchGate(context: BrowserContext, enabled: boolean) {
  const session = await (await context.request.get('/api/v2/session')).json();
  const headers = { Origin: origin, 'X-Account-Scope': session.scope, 'X-CSRF-Token': session.csrf };
  const before = await (await context.request.get('/api/v2/admin/music-access', { headers })).json();
  expect((await context.request.post('/api/v2/admin/music-access', { headers: { ...headers, 'X-Admin-CSRF': before.adminCsrf }, data: { enabled, revision: before.revision, confirm: true } })).ok()).toBe(true);
}
async function legacyPolicy(page: Page) {
  await page.route('**/api/v2/session', async route => {
    const response = await route.fetch(), viewer = await response.json();
    delete viewer.musicAccess;
    await route.fulfill({ response, json: viewer });
  });
}

test('merged policy waits for the reminder before mounting private activity content', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 390, height: 844 });
  const access = delay(page, 'session'), reminder = delay(page, 'me/onboarding');
  await Promise.all([access.ready, reminder.ready]);
  let activityReads = 0, legacyReads = 0;
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v2/activities') activityReads++;
    if (path === '/api/v2/music-access') legacyReads++;
  });
  await page.goto('/activities'); await access.arrived;
  try {
    const loading = page.getByRole('region', { name: '頁面載入中' });
    await expect(loading.locator('.page-loading-content')).toHaveAttribute('aria-busy', 'true');
    await expect(loading.locator('input,button,a,select,textarea')).toHaveCount(0);
    expect(activityReads).toBe(0);
    access.release(); await reminder.arrived;
    await expect(page.getByText('正在載入頁面…', { exact: true })).toBeVisible();
    await expect(page.locator('.list-toolbar')).toHaveCount(0); expect(activityReads).toBe(0);
  } finally { access.release(); reminder.release(); }
  await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toBeVisible();
  await expect(page.locator('.activity-row').first()).toBeVisible();
  expect(legacyReads).toBe(0);
});

test('a delayed merged session cannot restore the previous account after a fresh account read', async ({ page, context }) => {
  await login(context); await page.clock.install();
  let release!: () => void, reached!: () => void, originalScope = '';
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route('**/api/v2/session', async route => {
    const response = await route.fetch(), viewer = await response.json();
    if (!originalScope) { originalScope = viewer.scope; reached(); await pending; }
    await route.fulfill({ response, json: viewer });
  });
  await page.goto('/activities'); await arrived;
  try {
    await login(context, 'bob');
  } finally { release(); }
  await page.clock.fastForward(31000);
  await expect(page.locator('.sidebar-account')).toContainText('小白');
  await expect(page.locator('.activity-row').first()).toBeVisible();
  const viewer = await (await context.request.get('/api/v2/session')).json();
  expect(viewer.scope).not.toBe(originalScope);
  await expect(page.locator('.sidebar-account')).toContainText('小白');
});

test('legacy API slow access and reminder reads share one checked boundary', async ({ page, context }) => {
  await legacyPolicy(page);
  await login(context); await page.setViewportSize({ width: 390, height: 844 });
  const access = delay(page, 'music-access'), reminder = delay(page, 'me/onboarding');
  await Promise.all([access.ready, reminder.ready]);
  let activityReads = 0, accessReads = 0;
  page.on('request', request => { const path = new URL(request.url()).pathname; if (path === '/api/v2/activities') activityReads++; if (path === '/api/v2/music-access') accessReads++; });
  await page.goto('/activities'); await Promise.all([access.arrived, reminder.arrived]);
  try {
    const loading = page.getByRole('region', { name: '頁面載入中' });
    await expect(loading.locator('.page-loading-content')).toHaveAttribute('aria-busy', 'true');
    expect(await loading.getByRole('status').evaluate(el=>!!el.closest('[aria-busy="true"]'))).toBe(false);
    await expect(loading.locator('input,button,a,select,textarea')).toHaveCount(0);
    expect((await page.locator('.site-footer').boundingBox())!.y).toBeGreaterThanOrEqual(844);
    expect(activityReads).toBe(0);
    access.release(); await expect(page.getByText('正在載入頁面…', { exact: true })).toBeVisible();
    await expect(page.locator('.list-toolbar')).toHaveCount(0); expect(activityReads).toBe(0);
  } finally { access.release(); reminder.release(); }
  await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toBeVisible();
  await expect(page.locator('.activity-row').first()).toBeVisible(); await page.waitForLoadState('networkidle');
  expect(accessReads).toBe(1);
});

test('the initial activity response keeps the header, summary and toolbar together', async ({ page, context }) => {
  await login(context); const list = delay(page, 'activities'); await list.ready;
  await page.goto('/activities'); await list.arrived;
  try {
    await expect(page.getByText('正在讀取活動…', { exact: true })).toBeVisible();
    await expect(page.locator('.list-toolbar')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '活動', exact: true })).toHaveCount(0);
  } finally { list.release(); }
  await expect(page.locator('.list-toolbar')).toBeVisible(); await expect(page.locator('.activity-row').first()).toBeVisible();
});

test('a failed session read shows retry instead of waiting forever for a disabled policy', async ({ page }) => {
  await page.route('**/api/v2/session', route => route.abort('failed'));
  await page.goto('/activities'); await expect(page.locator('.gate-failure').getByRole('button', { name: '重新讀取', exact: true })).toBeVisible();
  await expect(page.locator('.page-loading')).toHaveCount(0); await expect(page.locator('.activity-row')).toHaveCount(0);
  await page.unroute('**/api/v2/session'); await page.locator('.gate-failure').getByRole('button', { name: '重新讀取', exact: true }).click();
  await expect(page.locator('.activity-row').first()).toBeVisible();
});

test('legacy API protected path waits for fresh policy and does not inherit a previous allow decision', async ({ page, context }) => {
  await legacyPolicy(page);
  await login(context); await page.goto('/activities'); await expect(page.locator('.activity-row').first()).toBeVisible();
  const access = delay(page, 'music-access'); await access.ready;
  await page.locator('.side-nav').getByRole('link', { name: '同好', exact: true }).click(); await access.arrived;
  try { await expect(page.getByText('正在確認成分門檻…', { exact: true })).toBeVisible(); await expect(page.getByRole('heading', { name: '同好', exact: true })).toHaveCount(0); }
  finally { access.release(); }
  await expect(page.getByRole('heading', { name: '同好', exact: true })).toBeVisible();
  await page.route('**/api/v2/music-access', route => route.abort('failed'));
  await page.locator('.side-nav').getByRole('link', { name: '活動', exact: true }).click();
  await expect(page.locator('.gate-failure')).toBeVisible(); await expect(page.locator('.activity-row')).toHaveCount(0);
  await page.unroute('**/api/v2/music-access'); await page.locator('.gate-failure').getByRole('button', { name: '重新讀取', exact: true }).click();
  await expect(page.locator('.activity-row').first()).toBeVisible();
});

test('a retained background checks independently when its parent becomes an unprotected dialog', async ({ page, context, browser }) => {
  await login(context); await page.goto('/activities'); await expect(page.locator('.activity-row').first()).toBeVisible();
  const admin = await browser.newContext({ baseURL: origin }); await login(admin, 'registration-admin');
  try {
    await switchGate(admin, true);
    await page.getByRole('link', { name: '全站搜尋', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '全站搜尋', exact: true })).toBeVisible();
    await expect(page.locator('.retained-page[inert] .onboarding-page')).toHaveCount(1);
    await expect(page.locator('.retained-page .activity-row')).toHaveCount(0);
    await page.getByRole('button', { name: '返回原頁', exact: true }).click();
    await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toBeVisible();
  } finally { await switchGate(admin, false); await admin.close(); }
});

test('legacy API switching accounts while a policy is pending cannot expose the previous account page', async ({ page, context }) => {
  await legacyPolicy(page);
  await login(context); await page.clock.install();
  let release!: () => void, reached!: () => void, scope = '';
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route('**/api/v2/music-access', async route => {
    if (!scope) { scope = route.request().headers()['x-account-scope']!; const response = await route.fetch(); reached(); await pending; await route.fulfill({ response }); }
    else await route.continue();
  });
  await page.goto('/activities'); await arrived;
  try {
    await login(context, 'bob'); await page.clock.fastForward(31000);
    await expect(page.locator('.sidebar-account')).toContainText('小白');
  } finally { release(); }
  await expect(page.locator('.activity-row').first()).toBeVisible();
  const viewer = await (await context.request.get('/api/v2/session')).json(); expect(viewer.scope).not.toBe(scope);
  await expect(page.locator('.sidebar-account')).toContainText('小白');
});

test('a delayed detail module uses a busy noninteractive placeholder and preserves its destination', async ({ page, context }) => {
  await login(context);
  let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route(/\/assets\/activity-workspace-[A-Za-z0-9_-]{8}\.js$/, async route => { reached(); await pending; await route.continue(); });
  await page.goto('/activities/listen?view=members#participants', { waitUntil: 'domcontentloaded' }); await arrived;
  try {
    const loading = page.locator('.retained-page .page-loading-detail');
    await expect(loading.locator('.page-loading-content')).toHaveAttribute('aria-busy', 'true');
    await expect(loading.locator('input,button,a,select,textarea')).toHaveCount(0);
    await expect(page.locator('#participants')).toHaveCount(0);
  } finally { release(); }
  await expect(page.locator('#participants')).toBeVisible();
  await expect(page).toHaveURL(origin + '/activities/listen?view=members#participants');
});

test('the account page waits for session before showing its first QQ reminder and honors dismissal', async ({ page, context }) => {
  await login(context, 'auth-owner'); const session = delay(page, 'session'); await session.ready;
  await page.goto('/me'); await session.arrived;
  try {
    await expect(page.getByRole('region', { name: '頁面載入中' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'QQ 資料更新提醒' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '我的', exact: true })).toHaveCount(0);
  } finally { session.release(); }
  await expect(page.getByRole('complementary', { name: 'QQ 資料更新提醒' })).toBeVisible();
  await page.getByRole('button', { name: '稍後處理', exact: true }).click(); await page.reload();
  await expect(page.locator('.page-loading')).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'QQ 資料更新提醒' })).toHaveCount(0);
  expect((await (await context.request.get('/api/v2/session')).json()).authenticated).toBe(true);
});

test('legacy API changed music epoch invalidates approval before another policy response arrives', async ({ page, context, browser }) => {
  await login(context); await page.clock.install();
  await page.goto('/activities'); await expect(page.locator('.activity-row').first()).toBeVisible();
  const admin = await browser.newContext({ baseURL: origin }); await login(admin, 'registration-admin');
  const access = delay(page, 'music-access'); await access.ready;
  await page.route('**/api/v2/session', async route => {
    const response = await route.fetch(), viewer = await response.json();
    delete viewer.musicAccess;
    await route.fulfill({ response, json: { ...viewer, musicEpoch: viewer.musicEpoch + 1 } });
  });
  try {
    await switchGate(admin, true); await page.clock.fastForward(31000); await access.arrived;
    await expect(page.getByText('正在確認成分門檻…', { exact: true })).toBeVisible();
    await expect(page.locator('.activity-row')).toHaveCount(0);
    access.release(); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toBeVisible();
  } finally { access.release(); await switchGate(admin, false); await admin.close(); }
});

test('changing filters keeps the mounted toolbar, summary and keyboard focus while results load', async ({ page, context }) => {
  await login(context); await page.goto('/activities'); await expect(page.locator('.activity-row').first()).toBeVisible();
  const input = page.getByRole('searchbox', { name: '搜尋活動或地點', exact: true }); await input.evaluate(node => { node.setAttribute('data-mounted-check', 'original'); });
  const list = delay(page, 'activities'); await list.ready;
  await input.fill('不存在的活動'); await input.press('Enter'); await list.arrived;
  try {
    await expect(page.locator('.page-loading')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '活動', exact: true })).toBeVisible();
    await expect(page.locator('.overview-stats')).toBeVisible();
    await expect(input).toHaveAttribute('data-mounted-check', 'original'); await expect(input).toBeFocused();
  } finally { list.release(); }
  await expect(page.getByText('沒有符合的活動', { exact: true })).toBeVisible();
});
