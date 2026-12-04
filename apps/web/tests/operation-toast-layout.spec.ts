import { test, expect } from './fixtures';
import { closeMusicLevel } from './kimi-controls';
import type { BrowserContext, Page } from '@playwright/test';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const stack = '.operation-toast-host';
async function login(context: BrowserContext) {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function belowHeader(page: Page) {
  const header = await page.locator('.topbar').boundingBox(), feedback = await page.locator(stack).boundingBox();
  expect(feedback!.y).toBeGreaterThanOrEqual(header!.y + header!.height + 8);
  expect(feedback!.x).toBeGreaterThanOrEqual(0);
  expect(feedback!.x + feedback!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  for (const item of await page.locator('.operation-toast-item').all()) {
    const card = await item.locator('.operation-toast').boundingBox(), close = await item.getByRole('button', { name: '關閉提示', exact: true }).boundingBox();
    expect(close!.x).toBeGreaterThanOrEqual(card!.x);
    expect(close!.x + close!.width).toBeLessThanOrEqual(card!.x + card!.width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
for (const width of [320, 390, 1440]) {
  test(`pending profile feedback leaves the topbar usable at ${width}px and retains recovery`, async ({ page, context }) => {
    await login(context); await page.setViewportSize({ width, height: 844 }); await page.goto('/me/profile');
    const keys: string[] = [];
    await page.route('**/api/v2/me/profile', async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      keys.push(route.request().headers()['idempotency-key']!);
      const response = await route.fetch();
      await route.fulfill({ response, ...(keys.length === 1 ? { body: '{' } : {}) });
    });
    await page.getByLabel('站內稱呼', { exact: true }).fill('提示位置恢復驗證');
    await page.getByRole('button', { name: '保存稱呼', exact: true }).click();
    await expect(page.locator('.operation-toast-item[data-tone="error"]')).toBeVisible(); await belowHeader(page);
    await page.locator('.topbar').getByRole('link', { name: /^收件匣/ }).click();
    const confirmation = page.getByRole('dialog', { name: '操作結果尚未確認', exact: true });
    await expect(confirmation.locator(stack)).toBeVisible();
    const dialogBox = await confirmation.boundingBox(), toastBox = await confirmation.locator(stack).boundingBox();
    expect(toastBox!.x).toBeGreaterThanOrEqual(dialogBox!.x + 8);
    expect(toastBox!.x + toastBox!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width - 8);
    await page.getByRole('button', { name: '保留操作並離開', exact: true }).click();
    const pending = page.getByRole('region', { name: '未完成操作', exact: true });
    await pending.getByRole('link', { name: '帳號稱呼', exact: true }).click();
    await expect(page.getByLabel('站內稱呼', { exact: true })).toHaveValue('提示位置恢復驗證');
    await page.getByRole('button', { name: '確認修改結果', exact: true }).click();
    await expect(page.locator('.operation-toast-item[data-tone="success"]')).toContainText('已保存稱呼');
    expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]);
  });
}
test.describe('share feedback layout', () => {
  test.use({ musicMatches: true });
  for (const androidQQ of [false, true]) {
    test(`safe area keeps header actions available${androidQQ ? ' in Android QQ' : ''}`, async ({ page, context }) => {
      await login(context); await page.setViewportSize({ width: 390, height: 844 });
      if (androidQQ) await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36 QQ/9.0.0' }));
      await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('denied'); } } }));
      await page.goto('/me/music/share'); await page.addStyleTag({ content: ':root { --browser-safe-area-top:36px; --safe-area-left:24px; --safe-area-right:24px; }' });
      await page.getByRole('button', { name: '複製詞條清單', exact: true }).click(); await expect(page.locator(stack)).toBeVisible();
      await belowHeader(page);
      const safeTop = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--safe-area-top').trim());
      expect(safeTop).toBe(androidQQ ? '0px' : '36px');
      await page.locator('.topbar').getByRole('link', { name: /^收件匣/ }).click();
      await expect(page).toHaveURL(/\/inbox/);
    });
  }
  test('short landscape stack scrolls above the dock and each close preserves other feedback', async ({ page, context }) => {
    await login(context); await page.setViewportSize({ width: 700, height: 844 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('denied'); } } });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {} });
    });
    await page.goto('/me/music/share'); await page.clock.install();
    await page.getByRole('button', { name: '複製詞條清單', exact: true }).click();
    await page.getByRole('button', { name: '分享圖片', exact: true }).click(); await expect(page.locator('.operation-toast-item')).toHaveCount(2);
    await page.setViewportSize({ width: 700, height: 240 });
    await belowHeader(page);
    const box = await page.locator(stack).boundingBox(), dock = await page.locator('.mobile-dock').boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(dock!.y - 8);
    expect(await page.locator(stack).evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
    const image = page.locator('.operation-toast-item[data-tone="success"]');
    await image.getByRole('button', { name: '關閉提示', exact: true }).click();
    await expect(page.locator('.operation-toast-item[data-tone="error"]')).toBeVisible();
    await page.getByRole('button', { name: '關閉提示', exact: true }).click(); await expect(page.locator(stack)).toHaveCount(0);
  });
  test('editing with a reduced visual viewport keeps feedback and its close above the keyboard', async ({ page, context }) => {
    await login(context); await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const viewport = Object.assign(new EventTarget(), { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 });
      Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('denied'); } } });
    });
    await page.goto('/me/music/share'); await page.getByRole('button', { name: '複製詞條清單', exact: true }).click();
    await page.getByRole('textbox', { name: '詞條清單', exact: true }).focus();
    await page.evaluate(() => { Object.assign(visualViewport!, { height: 280 }); visualViewport!.dispatchEvent(new Event('resize')); });
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--visual-viewport-inset').trim())).toBe('564px');
    await belowHeader(page); const box = await page.locator(stack).boundingBox(); expect(box!.y + box!.height).toBeLessThanOrEqual(280 - 8);
    await page.getByRole('button', { name: '關閉提示', exact: true }).click(); await expect(page.getByRole('textbox', { name: '詞條清單', exact: true })).toBeVisible();
  });
});
test('wrapped dialog title and safe area keep close usable, then feedback returns below the topbar', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 320, height: 844 });
  const title = '這是一個用來驗證手機換行標題與提示位置的很長音樂詞條名稱';
  await page.route('**/api/v2/music/catalog**', async route => {
    const response = await route.fetch(), data = await response.json();
    const rename = (value: unknown) => {
      if (!value || typeof value !== 'object') return;
      if ('id' in value && value.id === 'sub-0' && 'name' in value) value.name = title;
      Object.values(value).forEach(rename);
    };
    rename(data); await route.fulfill({ response, json: data });
  });
  await page.goto('/music'); await page.addStyleTag({ content: ':root { --browser-safe-area-top:36px; }' });
  await page.getByRole('link', { name: title, exact: true }).first().click();
  await page.getByRole('button', { name: '選取此詞條', exact: true }).click(); await closeMusicLevel(page);
  await page.clock.install(); await page.getByRole('button', { name: '保存我的成分', exact: true }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator(stack) }); await expect(dialog.locator(stack)).toBeVisible();
  const heading = await dialog.getByRole('heading', { name: title, exact: true }).boundingBox(), feedback = await dialog.locator(stack).boundingBox();
  expect(heading!.height).toBeGreaterThan(100); expect(feedback!.y).toBeGreaterThanOrEqual(heading!.y + heading!.height + 8);
  await page.setViewportSize({ width: 430, height: 844 });
  await expect.poll(async () => {
    const h = await dialog.getByRole('heading', { name: title, exact: true }).boundingBox(), t = await dialog.locator(stack).boundingBox(); return t!.y - h!.y - h!.height;
  }).toBeGreaterThanOrEqual(8);
  await dialog.getByRole('button', { name: '關閉對話框', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.locator(stack)).toBeVisible(); await belowHeader(page);
  await page.getByRole('button', { name: '關閉提示', exact: true }).click(); await expect(page.locator(stack)).toHaveCount(0);
});
