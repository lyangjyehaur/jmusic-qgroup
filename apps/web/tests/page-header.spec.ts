import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
test.use({ karaokeActivity: true });
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext) {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const header of await page.locator('.app-page-header').filter({ visible: true }).all()) {
    expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const boxes = await header.locator(':scope > *').evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      expect(Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 1 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 1).toBe(true);
    }
  }
}
for (const width of [320, 390, 582, 1440]) {
  test(`page headings, embedded settings and returns share one layout at ${width}px`, async ({ page, context }) => {
    await login(context); await page.setViewportSize({ width, height: 844 });
    for (const [path, title, back] of [
      ['/me/profile', '站內稱呼', '回到帳號'], ['/me/devices', '裝置與帳號紀錄', '回到帳號'],
      ['/me/payment-codes', '我的收款碼', '回到帳號'], ['/me/music/details', '成分資料', '回到我的成分'],
      ['/me/music/contact', '聯絡 QQ', '回到我的成分'],
    ]) {
      await page.goto(path!); const header = page.locator('.app-page-header[data-context=embedded]').filter({ has: page.getByRole('heading', { name: title!, exact: true }) });
      await expect(header.getByRole('heading', { name: title!, level: 2, exact: true })).toBeVisible();
      await expect(header.getByRole('heading')).toHaveCSS('font-size', '20px');
      const link = header.getByRole('link', { name: back!, exact: true }); await expect(link).toBeVisible();
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44); await fits(page);
    }
    await page.goto('/music'); const heading = page.locator('.app-page-header').getByRole('heading', { name: '音樂', level: 1, exact: true });
    await expect(heading).toHaveCSS('font-size', width <= 768 ? '24px' : '28px'); await fits(page);
    const music = page.locator('.app-page-header[data-context=page]');
    await expect(music.getByRole('link', { name: '建立詞條', exact: true })).toHaveAttribute('href', '/me/music/entries/new');
    await expect(music.getByRole('link', { name: /^我的成分/ })).toHaveAttribute('href', '/me/music');
    for (const [path, title] of [['/activities', '活動'], ['/activities/new', '發起活動'], ['/music', '音樂'], ['/anime', '番劇'], ['/people', '同好'], ['/me', '我的']]) {
      await page.goto(path!);
      const header = page.locator('.app-page-header[data-context=page]').filter({ has: page.getByRole('heading', { name: title!, level: 1, exact: true }) });
      await expect(header.locator('.page-header-actions')).toBeVisible();
      const geometry = await header.evaluate(el => {
        const heading = el.querySelector('h1')!, title = heading.getBoundingClientRect(), actions = el.querySelector('.page-header-actions')!.getBoundingClientRect(), header = el.getBoundingClientRect();
        return { title: title.toJSON(), actions: actions.toJSON(), header: header.toJSON(), lineHeight: parseFloat(getComputedStyle(heading).lineHeight) };
      });
      expect(geometry.title.height).toBeLessThanOrEqual(geometry.lineHeight + 1);
      expect(geometry.actions.left).toBeGreaterThanOrEqual(geometry.title.right);
      expect(Math.min(geometry.title.bottom, geometry.actions.bottom)).toBeGreaterThan(Math.max(geometry.title.top, geometry.actions.top));
      expect(Math.abs(geometry.title.left - geometry.header.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.actions.right - geometry.header.right)).toBeLessThanOrEqual(1);
      await fits(page);
    }
  });
}
test('activity overview and song view preserve the same title, status, return and quick actions', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 390, height: 844 });
  const activity = await (await context.request.get('/api/v2/activities/listen')).json();
  const returnTo = '/me/participation?status=active';
  await page.goto('/activities/listen?'+new URLSearchParams({ from: returnTo }));
  const header = page.locator('.app-page-header[data-context=page]'); await expect(header.getByRole('heading', { name: activity.title, level: 1, exact: true })).toBeVisible();
  const title = await header.getByRole('heading').textContent(), style = await header.getByRole('heading').evaluate(el => ({ fontSize: getComputedStyle(el).fontSize, lineHeight: getComputedStyle(el).lineHeight }));
  await expect(header.locator('.page-header-meta .status-strip')).toBeVisible();
  const original = await header.locator('.page-header-meta').textContent(); expect(original).toContain('即將開始');
  await expect(header.getByRole('link', { name: '← 返回參加紀錄', exact: true })).toHaveAttribute('href', returnTo);
  await fits(page); await page.getByRole('navigation', { name: '活動內容', exact: true }).getByRole('link', { name: '歌單', exact: true }).click();
  await expect(header.getByRole('heading', { level: 1 })).toHaveText(title!);
  expect(await header.getByRole('heading').evaluate(el => ({ fontSize: getComputedStyle(el).fontSize, lineHeight: getComputedStyle(el).lineHeight }))).toEqual(style);
  await expect(header.getByRole('link', { name: '分享活動', exact: true })).toHaveAttribute('href', '/activities/listen/share');
  await header.getByRole('button', { name: '更多活動操作', exact: true }).click(); await expect(page.getByRole('link', { name: '安排版本與確認', exact: true })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.locator('.menu-popover')).toHaveCount(0); await fits(page);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(header.getByRole('heading', { level: 1 })).toHaveCSS('font-size', width <= 768 ? '24px' : '28px');
    await fits(page);
  }
});
test.describe('time poll headers', () => {
  test.use({ pollExamples: true });
  test('poll detail titles and spacing follow the shared mobile and desktop header', async ({ page, context }) => {
    await login(context); await page.goto('/time-polls/poll-exact');
    const header = page.locator('.app-page-header[data-context=page]');
    await expect(header.getByRole('heading', { level: 1 })).toBeVisible();
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(header.getByRole('heading', { level: 1 })).toHaveCSS('font-size', width <= 768 ? '24px' : '28px');
      await expect(header).toHaveCSS('gap', width <= 768 ? '12px' : '16px');
      await expect(header).toHaveCSS('margin-bottom', width <= 768 ? '20px' : '24px');
      await fits(page);
    }
  });
});
test('a long activity title wraps without hiding status, sharing or the return action', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 320, height: 844 });
  const title = '這是一場需要完整呈現活動名稱並保留管理操作和目前狀態的日音聽歌聚會';
  await page.route('**/api/v2/activities/listen', async route => { const response = await route.fetch(), data = await response.json(); await route.fulfill({ response, json: { ...data, title } }); });
  await page.goto('/activities/listen'); const header = page.locator('.app-page-header[data-context=page]');
  await expect(header.getByRole('heading', { level: 1 })).toHaveText(title); expect((await header.getByRole('heading').boundingBox())!.height).toBeGreaterThan(60);
  await expect(header.locator('.page-header-meta')).toBeVisible(); await fits(page);
  await header.getByRole('link', { name: '分享活動', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '分享活動', exact: true }); await expect(dialog).toBeVisible(); await expect(dialog.getByRole('heading', { level: 1 })).toHaveCount(0);
  await dialog.getByRole('button', { name: '返回活動', exact: true }).click(); await expect(header.getByRole('heading', { level: 1 })).toHaveText(title);
});
test('using the common back slot preserves an unsaved nickname and its existing leave confirmation', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 320, height: 844 }); await page.goto('/me/profile');
  await page.getByLabel('站內稱呼', { exact: true }).fill('標題返回草稿');
  await page.locator('.page-header-back').getByRole('link', { name: '回到帳號', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '尚未提交的修改', exact: true }); await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '繼續編輯', exact: true }).click();
  await expect(page.getByLabel('站內稱呼', { exact: true })).toHaveValue('標題返回草稿');
});
