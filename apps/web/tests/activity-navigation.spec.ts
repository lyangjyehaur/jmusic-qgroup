import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext, user = 'alice') { await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin }]); }
async function headers(context: BrowserContext) {
  const viewer = await (await context.request.get('/api/v2/session')).json();
  return { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf, 'Idempotency-Key': crypto.randomUUID() };
}
async function get(context: BrowserContext, path: string) { const response = await context.request.get(path, { headers: await headers(context) }); expect(response.ok()).toBe(true); return response.json(); }
async function setup(context: BrowserContext) {
  await login(context);
  const created = await context.request.post('/api/v2/activities/drafts', { headers: await headers(context), data: { values: { title: '活動導覽驗收', category: '约K', location: '隔離測試', startsAt: '2099-12-12T18:00:00+08:00', deadline: '2099-12-11T18:00:00+08:00', capacity: 8 } } });
  expect(created.ok()).toBe(true); const result = await created.json(), base = '/activities/' + result.id;
  expect((await context.request.post(base.replace('/activities/', '/api/v2/activities/') + '/draft/publish', { headers: await headers(context), data: { revision: result.revision, confirm: true, acceptConditions: true } })).ok()).toBe(true);
  return base;
}
async function grant(context: BrowserContext, base: string, scopes: string[]) {
  await login(context); const current = await get(context, '/api/v2' + base + '/delegation');
  expect((await context.request.post('/api/v2' + base + '/delegation/invitations', { headers: await headers(context), data: { revision: current.revision, kind: 'cohost', targetName: '協辦', attendeeId: null, permissions: scopes, reason: '分工驗收', confirm: true } })).ok()).toBe(true);
  const invite = (await get(context, '/api/v2' + base + '/delegation')).invitations.at(-1);
  await login(context, 'bob'); const preview = await get(context, '/api/v2' + base + '/delegation/preview/' + invite.token);
  expect((await context.request.post('/api/v2' + base + '/delegation/preview/' + invite.token + '/accept', { headers: await headers(context), data: { revision: preview.revision, acceptResponsibility: true, confirm: true } })).ok()).toBe(true);
}
const roles = [
  { name: 'guest', scopes: [], roster: false, attendance: false, manager: false },
  { name: 'member', scopes: [], roster: false, attendance: false, manager: false },
  { name: 'owner', scopes: [], roster: true, attendance: true, manager: true },
  { name: 'schedule', scopes: ['schedule'], roster: false, attendance: false, manager: true },
  { name: 'roster', scopes: ['roster'], roster: true, attendance: false, manager: true },
  { name: 'attendance', scopes: ['attendance'], roster: false, attendance: true, manager: true },
  { name: 'settlement', scopes: ['settlement'], roster: false, attendance: false, manager: true },
] as const;
for (const role of roles) test(`activity common actions follow the ${role.name} role without adding a management content tab`, async ({ page, context }) => {
  const base = await setup(context);
  if (role.scopes.length) await grant(context, base, [...role.scopes]);
  else if (role.name === 'guest') await context.clearCookies();
  else if (role.name === 'member') await login(context, 'bob');
  const writes: string[] = []; page.on('request', request => { if (request.url().includes('/api/') && !['GET','HEAD','OPTIONS'].includes(request.method())) writes.push(request.url()); });
  await page.goto(base); const nav = page.getByRole('navigation', { name: '活動內容', exact: true });
  await expect(nav.getByRole('link')).toHaveCount(2);await expect(nav.getByRole('link', { name: '歌單', exact: true })).toBeVisible(); await expect(nav.getByRole('link', { name: '管理', exact: true })).toHaveCount(0);
  await expect(page.locator('.detail-aside')).toHaveCount(0);
  await page.getByRole('button', { name: '更多活動操作', exact: true }).click();
  const menu = page.locator('.menu-popover .activity-menu');
  await expect(menu.getByRole('link', { name: '管理報名', exact: true })).toHaveCount(Number(role.roster));
  await expect(menu.getByRole('link', { name: '現場出席', exact: true })).toHaveCount(Number(role.attendance));
  await expect(menu.getByRole('link', { name: '活動管理', exact: true })).toHaveCount(Number(role.manager));
  await expect(menu.getByRole('link', { name: '活動歷史', exact: true })).toHaveCount(1);
  await expect(menu.getByRole('link', { name: '安排版本與確認', exact: true })).toHaveCount(1);
  await expect(menu.getByRole('link', { name: '進階管理', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape'); expect(writes).toEqual([]);
});

for (const width of [320, 390, 1440]) test(`advanced management has one entry per destination and restores the operation source at ${width}px`, async ({ page, context }) => {
  const base = await setup(context); await page.setViewportSize({ width, height: 932 });
  const back = '/me/participation?status=active', source = base + '?' + new URLSearchParams({ from: back, invite: 'retained' }) + '#navigation';
  await page.goto(source); await page.getByRole('button',{name:'更多活動操作',exact:true}).click(); const management = page.getByRole('link', { name: '活動管理', exact: true }); await management.focus(); await page.keyboard.press('Enter');
  const target = new URL(page.url()); expect(target.searchParams.get('from')).toBe(back); expect(target.searchParams.get('invite')).toBe('retained'); expect(target.hash).toBe('#navigation');
  await page.getByRole('button',{name:'更多活動操作',exact:true}).click();await expect(management).toHaveAttribute('aria-current', 'page');await page.keyboard.press('Escape');
  await page.locator('.activity-advanced .disclosure-trigger').click(); await page.getByRole('button', { name: '更多活動操作', exact: true }).click();
  for (const name of ['管理報名','現場出席','補報名邀請','代報認領','安排版本與確認','收付款帳本','管理分工','群通知紀錄','預分安排歷史']) await expect(page.getByRole('link', { name, exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: '活動歷史', exact: true })).toHaveCount(1); await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'更多活動操作',exact:true}).click();
  for (const link of await page.locator('.activity-menu a').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(32);await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const original = page.url(); await page.getByRole('link', { name: '管理分工', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: '返回活動', exact: true }).click(); await expect(page).toHaveURL(original);
});

test('paused signup keeps a single quick invitation action while advanced tools remain reachable', async ({ page, context }) => {
  const base = await setup(context), lifecycle = await get(context, '/api/v2' + base + '/lifecycle');
  expect((await context.request.post('/api/v2' + base + '/lifecycle', { headers: await headers(context), data: { revision: lifecycle.revision, action: 'pause', reason: '', confirm: true } })).ok()).toBe(true);
  await page.goto(base + '?view=manage'); await expect(page.getByRole('region', { name: '活動管理', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '恢復報名', exact: true })).toBeVisible(); await expect(page.getByRole('link', { name: '補報名邀請', exact: true })).toHaveCount(1);
  await expect(page.getByRole('region', { name: '活動管理', exact: true }).getByRole('link', { name: '補報名邀請', exact: true })).toBeVisible();
});

test('room tools have one history and one simulation destination while an empty overview omits room summaries', async ({ page, context }) => {
  const base = await setup(context); await page.goto(base);
  await expect(page.getByRole('region', { name: '包間安排', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '活動管理', exact: true }).getByRole('link', { name: '編輯活動安排', exact: true })).toBeVisible();
  await page.getByRole('button',{name:'更多活動操作',exact:true}).click();await page.locator('.activity-menu').getByRole('link',{name:'分房',exact:true}).click();
  await expect(page.getByRole('link', { name: '預分安排歷史', exact: true })).toHaveCount(1); await expect(page.getByRole('link', { name: '自由分房試算', exact: true })).toHaveCount(1);
});

test('song workspace checks management on demand and keeps its operation source', async ({ page, context }) => {
  const base = await setup(context), source = base + '?view=songs&invite=retained#playlist';
  const reads: string[] = [];
  page.on('request', request => { if (/\/arrangements$/.test(request.url())) reads.push(request.url()); });
  await page.goto(source); await expect(page.locator('.playlist-workspace')).toBeVisible(); expect(reads).toEqual([]);
  await page.getByRole('button', { name: '更多活動操作', exact: true }).click();
  const menu = page.locator('.menu-popover .activity-menu'); await expect(menu.getByRole('link', { name: '活動管理', exact: true })).toBeVisible();
  expect(reads).toHaveLength(0);
  await expect(page.getByRole('link', { name: '安排版本與確認', exact: true })).toHaveCount(1); await expect(menu.getByRole('link', { name: '收付款帳本', exact: true })).toBeVisible();
  await menu.getByRole('link', { name: '管理報名', exact: true }).click(); await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '返回活動', exact: true }).click(); await expect(page).toHaveURL(source);
});

for (const task of ['settlement','finance']) test(`legacy ${task} entry retains its query and hash without submitting`, async ({ page, context }) => {
  const base = await setup(context); const writes: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/') && !['GET','HEAD','OPTIONS'].includes(request.method())) writes.push(request.url()); });
  await page.goto(base + '?task=' + task + '&from=%2Fme%2Fparticipation%3Fstatus%3Dactive&invite=retained#ledger');
  await expect(page).toHaveURL(origin + base + '/' + task + '?from=%2Fme%2Fparticipation%3Fstatus%3Dactive&invite=retained#ledger'); expect(writes).toEqual([]);
});

test('legacy management links stay readable for members and guests without showing management controls', async ({ page, context }) => {
  const base = await setup(context); await login(context, 'bob'); await page.goto(base + '?view=manage');
  await expect(page.getByText('目前沒有活動管理權限。', { exact: true })).toBeVisible(); await expect(page.getByRole('link', { name: '活動管理', exact: true })).toHaveCount(0);
  await context.clearCookies(); await page.reload(); await expect(page.getByText('目前沒有活動管理權限。', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '管理報名', exact: true })).toHaveCount(0); await expect(page.getByRole('link', { name: '現場出席', exact: true })).toHaveCount(0);
});

test('merged capability read failures keep role actions hidden and recover with a fresh detail', async ({ page, context }) => {
  const base = await setup(context); await grant(context, base, ['attendance']);
  await page.route('**/api/v2' + base, route => route.fulfill({ status: 503, json: { code: 'TEMPORARY', message: '無法讀取活動職責' } }));
  await page.goto(base);
  await expect(page.getByRole('alert')).toHaveText('無法讀取活動職責');
  await expect(page.getByRole('link', { name: '現場出席', exact: true })).toHaveCount(0);
  await page.unroute('**/api/v2' + base); await page.getByRole('button', { name: '重新讀取', exact: true }).click();
  await page.getByRole('button', { name: '更多活動操作', exact: true }).click(); await expect(page.locator('.activity-menu').getByRole('link', { name: '現場出席', exact: true })).toBeVisible();
});

test('visible role navigation removes revoked duties without changing the member account', async ({ page, context, browser }) => {
  const base = await setup(context); await grant(context, base, ['attendance']);
  const memberScope = (await (await context.request.get('/api/v2/session')).json()).scope;
  await page.clock.install(); await page.goto(base);
  await page.getByRole('button', { name: '更多活動操作', exact: true }).click(); const side = page.locator('.activity-menu');
  await expect(side.getByRole('link', { name: '現場出席', exact: true })).toBeVisible();
  const manager = await browser.newContext({ baseURL: origin });
  try {
    await login(manager); const current = await get(manager, '/api/v2' + base + '/delegation');
    expect((await manager.request.post('/api/v2' + base + '/delegation/roles/' + current.roles[0].id + '/revoke', { headers: await headers(manager), data: { revision: current.revision, reason: '撤銷職責', confirm: true } })).ok()).toBe(true);
    await page.clock.fastForward(30000);
    await expect(side.getByRole('link', { name: '現場出席', exact: true })).toHaveCount(0);
    await expect(side.getByRole('link', { name: '活動管理', exact: true })).toHaveCount(0);
    expect((await (await context.request.get('/api/v2/session')).json()).scope).toBe(memberScope);
  } finally { await manager.close(); }
});


test('operation reload retains its source while new-tab and direct deep entries return to the activity', async ({ page, context }) => {
  const base = await setup(context), source = base + '?view=manage&invite=retained#navigation';
  await page.goto(source); await page.getByRole('button', { name: '更多活動操作', exact: true }).click(); await page.getByRole('link', { name: '管理報名', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: '返回活動', exact: true }).click(); await expect(page).toHaveURL(source);
  await page.getByRole('button', { name: '更多活動操作', exact: true }).click(); const popupPromise = context.waitForEvent('page'); await page.getByRole('link', { name: '管理報名', exact: true }).click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
  const popup = await popupPromise; await expect(popup.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(source);
  await popup.getByRole('button', { name: '返回活動', exact: true }).click(); await expect(popup).toHaveURL(base); await popup.close();
  await page.goto(base + '/registration'); await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '返回活動', exact: true }).click(); await expect(page).toHaveURL(base);
});

test('an account switch discards another member’s saved activity source', async ({ page, context }) => {
  const base = await setup(context), source = base + '?view=manage&invite=private-source#navigation';
  await page.goto(source); await page.getByRole('button', { name: '更多活動操作', exact: true }).click(); await page.getByRole('link', { name: '管理報名', exact: true }).click(); await expect(page.getByRole('dialog')).toBeVisible();
  await login(context, 'bob'); await page.reload(); await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '返回活動', exact: true }).click(); await expect(page).toHaveURL(base);
  await expect(page.getByRole('link', { name: '活動管理', exact: true })).toHaveCount(0);
});
