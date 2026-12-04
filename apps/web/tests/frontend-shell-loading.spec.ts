import { readdirSync } from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { chooseOption } from './kimi-controls';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const inboxBundle = /\/assets\/inbox-[A-Za-z0-9_-]{8}\.js$/;
const appearanceBundle = /\/assets\/appearance-page-[A-Za-z0-9_-]{8}\.js$/;
test.use({ inboxExamples: true });
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function holdBundle(page: Page, pattern: RegExp) {
  let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route(pattern, async route => { reached(); await pending; await route.continue(); });
  return { arrived, release };
}

test('the activity shell shows unread count without downloading either full page', async ({ page, context }) => {
  await login(context);
  const files = readdirSync('.rebuild-dist/web/assets');
  expect(files.some(file => inboxBundle.test('/assets/' + file))).toBe(true);
  expect(files.some(file => appearanceBundle.test('/assets/' + file))).toBe(true);
  const scripts: string[] = [], notificationReads: string[] = [], writes: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.resourceType() === 'script') scripts.push(path);
    if (path === '/api/v2/me/notifications') notificationReads.push(path);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(path);
  });
  await page.goto('/activities'); await expect(page.locator('.activity-row').first()).toBeVisible();
  await expect(page.locator('.topbar .inbox-button')).toHaveAttribute('aria-label', '收件匣，105 則未讀');
  await page.waitForLoadState('networkidle');
  expect(scripts.some(path => inboxBundle.test(path) || appearanceBundle.test(path))).toBe(false);
  expect(notificationReads).toEqual([]); expect(writes).toEqual([]);
  await page.locator('.topbar .inbox-button').click();
  await expect(page.getByRole('region', { name: '站內通知', exact: true })).toBeVisible();
  expect(scripts.some(path => inboxBundle.test(path))).toBe(true);
  expect(scripts.some(path => appearanceBundle.test(path))).toBe(false);
});

test('quick appearance controls remain usable while the full appearance page is downloading', async ({ page }) => {
  const gate = await holdBundle(page, appearanceBundle);
  const writes: string[] = []; page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url()); });
  await page.goto('/me/appearance', { waitUntil: 'domcontentloaded' }); await gate.arrived;
  try {
    await expect(page.getByRole('region', { name: '頁面載入中', exact: true }).locator('.page-loading-content')).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByLabel('顯示壁紙', { exact: true })).toHaveCount(0);
    await page.getByLabel('外觀設定', { exact: true }).click();
    await chooseOption(page, '快速主題色', 'blue');
    await expect(page.locator('html')).toHaveAttribute('data-preset', 'blue');
    await page.keyboard.press('Escape');
  } finally { gate.release(); }
  await expect(page.getByLabel('顯示壁紙', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'blue');
  expect(writes).toEqual([]);
});

test('an account switch during inbox download initializes only the current account inventory', async ({ page, context }) => {
  await login(context); await page.clock.install();
  const gate = await holdBundle(page, inboxBundle), reads: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/v2/me/notifications') reads.push(request.headers()['x-account-scope'] ?? ''); });
  await page.goto('/inbox', { waitUntil: 'domcontentloaded' }); await gate.arrived;
  try {
    await expect(page.getByRole('region', { name: '頁面載入中', exact: true })).toBeVisible();
    expect(reads).toEqual([]);
    await login(context, 'bob'); await page.clock.fastForward(31000);
    await expect(page.locator('.sidebar-account')).toContainText('小白');
  } finally { gate.release(); }
  await expect(page.getByText('小白專屬通知', { exact: true })).toBeVisible();
  await expect(page.getByText('站內通知 105', { exact: true })).toHaveCount(0);
  const viewer = await (await context.request.get('/api/v2/session')).json();
  expect(reads.length).toBeGreaterThan(0); expect(reads.every(scope => scope === viewer.scope)).toBe(true);
});

test('marking a notice read refreshes the separated shell count with the existing scoped query', async ({ page, context }) => {
  await login(context); await page.goto('/inbox');
  const link = page.locator('.topbar .inbox-button');
  await expect(link).toHaveAttribute('aria-label', '收件匣，105 則未讀');
  await page.getByRole('region', { name: '站內通知', exact: true }).getByRole('button', { name: '標為已讀', exact: true }).first().click();
  await expect(link).toHaveAttribute('aria-label', '收件匣，104 則未讀');
});
