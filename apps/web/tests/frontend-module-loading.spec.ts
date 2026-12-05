import { createHash } from 'node:crypto';
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const recoveryBundle = /\/assets\/legacy-local-[A-Za-z0-9_-]{8}\.js$/;
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function seedOriginal(page: Page) {
  await page.goto('/activities');
  const scope = createHash('sha256').update('kanban-drafts-v1:alice').digest('hex');
  await page.evaluate(async scope => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kanban-local-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('entries', { keyPath: 'key' });
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('entries', 'readwrite');
        tx.objectStore('entries').put({ key: 'draft:' + scope + ':event:new', at: 1234567,
          data: { fields: [{ name: 'title', value: '保留的原活動' }], dataset: { intent: 'fixed-original-intent' } } });
        tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, scope);
}
function requests(page: Page) {
  const scripts: string[] = [], writes: string[] = [];
  page.on('request', request => {
    if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
  });
  return { scripts, writes };
}

test('activity list loads without detail, recovery or settlement bundles; the detail remains reachable', async ({ page, context }) => {
  await login(context);
  const record = requests(page);
  await page.goto('/activities');
  await expect(page.locator('.activity-row').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(record.scripts.filter(path => /\/(activity-workspace|legacy-local|activity-settlement)-/.test(path))).toEqual([]);
  await page.goto('/activities/listen?view=members#participants');
  await expect(page.locator('#participants')).toBeVisible();
  expect(record.scripts.some(path => /\/activity-workspace-/.test(path))).toBe(true);
  expect(record.writes).toEqual([]);
});

test('a delayed recovery bundle keeps the editor unmounted and reconciles the original before proceeding', async ({ page, context }) => {
  await login(context); await seedOriginal(page);
  let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route(recoveryBundle, async route => { reached(); await pending; await route.continue(); });
  const record = requests(page);
  await page.goto('/activities/new', { waitUntil: 'domcontentloaded' }); await arrived;
  try {
    await expect(page.getByText('正在核對舊本機紀錄…', { exact: true })).toBeVisible();
    await expect(page.getByLabel('活動名稱', { exact: true })).toHaveCount(0);
    expect(record.scripts.some(path => /\/activity-drafts-/.test(path))).toBe(false);
    expect(record.writes).toEqual([]);
  } finally { release(); }
  await expect(page.getByText(/此操作仍有舊看板原稿/)).toBeVisible();
  await expect(page.getByLabel('活動名稱', { exact: true })).toHaveCount(0);
  expect(record.writes).toEqual([]);
});

test('a failed recovery download can be retried without bypassing original-record checks', async ({ page, context }) => {
  await login(context); await seedOriginal(page);
  let downloads = 0, blocked = true;
  await page.route(recoveryBundle, async route => { downloads++; if (blocked) await route.abort('failed'); else await route.continue(); });
  const record = requests(page);
  await page.goto('/activities/new');
  await expect(page.getByText('舊本機紀錄檢查未能載入，請重新載入。', { exact: true })).toBeVisible();
  await expect(page.getByLabel('活動名稱', { exact: true })).toHaveCount(0);
  const beforeRetry = downloads;
  blocked = false;
  await page.getByRole('link', { name: '重新載入', exact: true }).click();
  await expect(page.getByText(/此操作仍有舊看板原稿/)).toBeVisible();
  expect(downloads).toBeGreaterThan(beforeRetry);
  await expect(page.getByLabel('活動名稱', { exact: true })).toHaveCount(0);
  expect(record.writes).toEqual([]);
});

test('leaving during recovery loading does not mount the old editor; the next account checks its own records', async ({ page, context }) => {
  await login(context); await seedOriginal(page);
  let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route(recoveryBundle, async route => { reached(); await pending; await route.continue(); });
  const record = requests(page);
  await page.goto('/activities/new', { waitUntil: 'domcontentloaded' }); await arrived;
  try {
    await page.getByRole('link', { name: '活動', exact: true }).first().click();
    await expect(page.locator('.activity-row').first()).toBeVisible();
  } finally { release(); }
  await page.waitForLoadState('networkidle');
  await expect(page.getByLabel('活動名稱', { exact: true })).toHaveCount(0);
  await login(context, 'bob');
  await page.goto('/activities/new');
  await expect(page.getByLabel('活動名稱', { exact: true })).toBeVisible();
  await expect(page.getByText(/此操作仍有舊看板原稿/)).toHaveCount(0);
  expect(record.writes).toEqual([]);
});

test('an account change during recovery loading replaces the pending guard before the editor mounts', async ({ page, context }) => {
  await login(context); await seedOriginal(page);
  await page.clock.install();
  let release!: () => void, reached!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; }), arrived = new Promise<void>(resolve => { reached = resolve; });
  await page.route(recoveryBundle, async route => { reached(); await pending; await route.continue(); });
  const record = requests(page);
  await page.goto('/activities/new', { waitUntil: 'domcontentloaded' }); await arrived;
  try {
    await expect(page.locator('.sidebar-account')).toContainText('小青');
    await login(context, 'bob');
    await page.clock.fastForward(31000);
    await expect(page.locator('.sidebar-account')).toContainText('小白');
    await expect(page.getByLabel('活動名稱', { exact: true })).toHaveCount(0);
  } finally { release(); }
  await expect(page.getByLabel('活動名稱', { exact: true })).toBeVisible();
  await expect(page.getByText(/此操作仍有舊看板原稿/)).toHaveCount(0);
  expect(record.writes).toEqual([]);
});
