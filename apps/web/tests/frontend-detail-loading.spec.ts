import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
test.use({ karaokeActivity: true });

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const playlistBundle = /\/assets\/activity-playlist-[A-Za-z0-9_-]{8}\.js$/;
const lifecycleBundle = /\/assets\/activity-lifecycle-[A-Za-z0-9_-]{8}\.js$/;
test.use({ rosterExamples: true });
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function headers(context: BrowserContext) {
  const viewer = await (await context.request.get('/api/v2/session')).json();
  return { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf, 'Idempotency-Key': crypto.randomUUID() };
}
function record(page: Page) {
  const scripts: string[] = [], reads: { path: string; scope: string }[] = [], writes: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.resourceType() === 'script') scripts.push(path);
    if (request.method() === 'GET' && path.startsWith('/api/')) reads.push({ path, scope: request.headers()['x-account-scope'] ?? '' });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(path);
  });
  return { scripts, reads, writes };
}
async function hold(page: Page, pattern: RegExp) {
  let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route(pattern, async route => { reached(); await pending; await route.continue(); });
  return { arrived, release };
}
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: '活動內容', exact: true }).getByRole('link', { name, exact: true });

test('overview retains quick actions and room summaries without either editor or unused management reads', async ({ page, context }) => {
  await login(context); const requests = record(page);
  await page.goto('/activities/listen'); await expect(page.locator('#participants')).toBeVisible();
  await expect(page.getByRole('region', { name: '包間安排', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '確認成團', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(requests.scripts.some(path => playlistBundle.test(path) || lifecycleBundle.test(path))).toBe(false);
  expect(requests.reads.filter(({ path }) => path.endsWith('/settlement'))).toEqual([]);
  expect(requests.reads.filter(({ path }) => path.endsWith('/arrangements'))).toHaveLength(0);
  expect(requests.writes).toEqual([]);
});

test('leaving a downloading playlist keeps navigation usable and does not start its old query', async ({ page, context }) => {
  await login(context); const gate = await hold(page, playlistBundle), requests = record(page);
  await page.goto('/activities/listen?source=keep'); await expect(page.locator('#participants')).toBeVisible();
  await tab(page, '歌單').click(); await gate.arrived;
  try {
    await expect(page.getByRole('group', { name: '頁面內容', exact: true })).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('button', { name: '啟用歌單', exact: true })).toHaveCount(0);
    await tab(page, '報名名單').click(); await expect(page.locator('#participants')).toBeVisible();
    await expect(page).toHaveURL('/activities/listen?source=keep&view=members#participants');
  } finally { gate.release(); }
  await page.waitForLoadState('networkidle');
  expect(requests.reads.filter(({ path }) => path.endsWith('/playlist'))).toEqual([]);
  await tab(page, '歌單').click(); await expect(page.getByRole('button', { name: '啟用歌單', exact: true })).toBeVisible();
  expect(requests.writes).toEqual([]);
});

test('a failed playlist download retries within the tab without mounting an editor or writing', async ({ page, context }) => {
  await login(context); const requests = record(page); let downloads = 0, failed = true;
  await page.route(playlistBundle, async route => { downloads++; if (failed) await route.abort('failed'); else await route.continue(); });
  await page.goto('/activities/listen?view=songs');
  await expect(page.getByText('歌單未能載入，請重新讀取。', { exact: true })).toBeVisible();
  expect(requests.reads.filter(({ path }) => path.endsWith('/playlist'))).toEqual([]);
  await expect(page.getByRole('button', { name: '啟用歌單', exact: true })).toHaveCount(0);
  const beforeRetry = downloads; failed = false;
  await page.getByRole('button', { name: '重新讀取', exact: true }).click();
  await expect(page.getByRole('button', { name: '啟用歌單', exact: true })).toBeVisible();
  expect(downloads).toBeGreaterThan(beforeRetry); expect(requests.writes).toEqual([]);
});

test('an account switch during playlist download initializes only the current account', async ({ page, context }) => {
  await login(context); await page.clock.install(); const gate = await hold(page, playlistBundle), requests = record(page);
  await page.goto('/activities/listen?view=songs', { waitUntil: 'domcontentloaded' }); await gate.arrived;
  try {
    await login(context, 'bob'); await page.clock.fastForward(31000);
    await expect(page.locator('.sidebar-account')).toContainText('小白');
    expect(requests.reads.filter(({ path }) => path.endsWith('/playlist'))).toEqual([]);
  } finally { gate.release(); }
  await expect(page.getByText('這場活動尚未啟用歌單。', { exact: false })).toBeVisible();
  const viewer = await (await context.request.get('/api/v2/session')).json(), reads = requests.reads.filter(({ path }) => path.endsWith('/playlist'));
  expect(reads.length).toBeGreaterThan(0); expect(reads.every(({ scope }) => scope === viewer.scope)).toBe(true);
  await expect(page.getByRole('button', { name: '啟用歌單', exact: true })).toHaveCount(0); expect(requests.writes).toEqual([]);
});

test('quick lifecycle dialog keeps its title while downloading and never submits on open', async ({ page, context }) => {
  await login(context); const gate = await hold(page, lifecycleBundle), requests = record(page);
  await page.goto('/activities/listen'); await page.getByRole('link', { name: '確認成團', exact: true }).click(); await gate.arrived;
  const dialog = page.getByRole('dialog', { name: '確認成團', exact: true });
  try {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('group', { name: '頁面內容', exact: true })).toHaveAttribute('aria-busy', 'true');
    await expect(dialog.getByRole('button', { name: '確認成團', exact: true })).toHaveCount(0);
    expect(requests.writes).toEqual([]);
  } finally { gate.release(); }
  await expect(dialog.getByRole('button', { name: '確認成團', exact: true })).toBeVisible(); expect(requests.writes).toEqual([]);
});

test('edit entry follows real server scopes for owner, participant, schedule cohost and revoked cohost', async ({ page, context }) => {
  const requests = record(page); await login(context);
  const created = await context.request.post('/api/v2/activities/drafts', { headers: await headers(context), data: { values: { title: '分頁權限驗收', capacity: 10, category: '约K', location: '隔離測試', startsAt: '2099-12-12T18:00:00+08:00', deadline: '2099-12-11T18:00:00+08:00' } } });
  expect(created.status(), await created.text()).toBe(200); const draft = await created.json(), id = draft.id;
  expect((await context.request.post('/api/v2/activities/' + id + '/draft/publish', { headers: await headers(context), data: { revision: draft.revision, confirm: true, acceptConditions: true } })).ok()).toBe(true);
  const base = '/api/v2/activities/' + id;

  async function verify(user: string) {
    await login(context, user);
    const response = await context.request.get(base + '/arrangements', { headers: await headers(context) });
    expect(response.ok()).toBe(true); const permission = await response.json();
    await page.goto('/activities/' + id); await expect(page.locator('.activity-detail-status')).toContainText('發起者：'); await page.waitForLoadState('networkidle');
    await expect(page.getByRole('link', { name: '編輯活動安排', exact: true })).toHaveCount(permission.canEdit ? 1 : 0);
  }
  await verify('alice'); await verify('bob'); await login(context);
  let delegation = await (await context.request.get(base + '/delegation', { headers: await headers(context) })).json();
  expect((await context.request.post(base + '/delegation/invitations', { headers: await headers(context), data: { revision: delegation.revision, kind: 'cohost', targetName: '日程協辦', attendeeId: null, permissions: ['schedule'], reason: '分工驗收', confirm: true } })).ok()).toBe(true);
  delegation = await (await context.request.get(base + '/delegation', { headers: await headers(context) })).json();
  const token = delegation.invitations.at(-1).token; await login(context, 'bob');
  const preview = await (await context.request.get(base + '/delegation/preview/' + token, { headers: await headers(context) })).json();
  expect((await context.request.post(base + '/delegation/preview/' + token + '/accept', { headers: await headers(context), data: { revision: preview.revision, acceptResponsibility: true, confirm: true } })).ok()).toBe(true);
  await verify('bob'); await login(context);
  delegation = await (await context.request.get(base + '/delegation', { headers: await headers(context) })).json();
  expect((await context.request.post(base + '/delegation/roles/' + delegation.roles.find((role: { name: string }) => role.name === '小白').id + '/revoke', { headers: await headers(context), data: { revision: delegation.revision, reason: '解除日程分工', confirm: true } })).ok()).toBe(true);
  await verify('bob'); expect(requests.writes).toEqual([]);
});

test('older API advanced settlement read starts on entry and a failure remains retryable without changing quick controls', async ({ page, context }) => {
  await login(context); const requests = record(page); let failed = true;
  await page.route('**/api/v2/activities/listen',async route=>{const response=await route.fetch(),json=await response.json();delete json.capabilities;await route.fulfill({response,json});});
  await page.route('**/api/v2/activities/listen/settlement', route => failed ? route.fulfill({ status: 503, json: { code: 'SYNTHETIC', message: '結算暫時無法讀取' } }) : route.continue());
  await page.goto('/activities/listen'); await page.waitForLoadState('networkidle');
  expect(requests.reads.filter(({ path }) => path.endsWith('/settlement'))).toEqual([]);
  await page.getByRole('link', {name:'活動管理',exact:true}).click(); const tools = page.locator('.activity-tools');
  await expect(tools.getByText('結算暫時無法讀取', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '確認成團', exact: true })).toBeVisible();
  failed = false; await tools.getByRole('button', { name: '重新讀取', exact: true }).click();
  await expect(tools.getByText('結算暫時無法讀取', { exact: true })).toHaveCount(0); expect(requests.writes).toEqual([]);
});
