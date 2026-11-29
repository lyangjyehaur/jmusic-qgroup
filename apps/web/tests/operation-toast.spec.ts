import { test, expect } from './fixtures';
import { selectControl, expectControlValue, closeMusicLevel } from './kimi-controls';
import type { BrowserContext } from '@playwright/test';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const toast = '.operation-toast-host .operation-toast';
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function anime(context: BrowserContext) {
  const session = await (await context.request.get('/api/v2/session')).json();
  const response = await context.request.post('/api/v2/anime', { headers: { Origin: origin, 'x-account-scope': session.scope, 'x-csrf-token': session.csrf, 'idempotency-key': crypto.randomUUID() }, data: { command: 'manual', title: '提示驗證', originalTitle: '', aliases: [], airDate: '', format: 'TV', episodes: 12 } });
  expect(response.status(), await response.text()).toBe(200); return (await response.json()).id as string;
}
test('mobile anime success uses Yahha Toast without shifting content; repeat, hover and close work', async ({ page, context }) => {
  await login(context); const id = await anime(context); await page.setViewportSize({ width: 430, height: 932 }); await page.goto('/anime/' + id);
  const status = page.getByRole('combobox', { name: '提示驗證觀看狀態', exact: true }); await expect(status).toBeVisible();
  await page.clock.install(); const before = await status.boundingBox();
  await selectControl(status, 'watching'); await expectControlValue(status, 'watching'); await expect(page.locator(toast)).toHaveText('已保存。');
  expect(await status.boundingBox()).toEqual(before); expect(await page.locator(toast).getAttribute('role')).toBe('status');
  expect(await page.locator(toast).evaluate(el => el.className)).toContain('_toast_');
  await page.mouse.move(1, 900); await page.clock.fastForward(3000);
  await selectControl(status, 'completed'); await expectControlValue(status, 'completed'); await expect(page.locator(toast)).toHaveCount(1);
  await page.mouse.move(1, 900); await page.clock.fastForward(3000); await expect(page.locator(toast)).toBeVisible();
  await page.locator(toast).hover(); await page.clock.fastForward(6000); await expect(page.locator(toast)).toBeVisible();
  await page.mouse.move(1, 900); await page.clock.fastForward(4600); await expect(page.locator(toast)).toHaveCount(0);
  await selectControl(status, 'watching'); await expect(page.locator(toast)).toBeVisible();
  await page.getByRole('button', { name: '關閉提示', exact: true }).click(); await expect(page.locator(toast)).toHaveCount(0);
  expect(await page.getByRole('button', { name: '关闭提示', exact: true }).count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('closing a persistent error leaves the pending payload and exact retry available', async ({ page, context }) => {
  await login(context); const id = await anime(context); await page.goto('/anime/' + id); await page.clock.install();
  const keys: string[] = []; let failed = false;
  await page.route('**/api/v2/me/anime', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!);
    if (!failed) { failed = true; await route.fetch(); return route.abort(); } return route.continue();
  });
  await selectControl(page.getByRole('combobox', { name: '提示驗證觀看狀態', exact: true }), 'watching');
  const retry = page.getByRole('button', { name: '核對／重試原操作', exact: true }); await expect(retry).toBeVisible();
  await expect(page.locator('.operation-toast-item[data-tone="error"]')).toBeVisible(); await page.clock.fastForward(10000); await expect(page.locator(toast)).toBeVisible();
  await page.getByRole('button', { name: '關閉提示', exact: true }).click(); await expect(page.locator(toast)).toHaveCount(0); await expect(retry).toBeEnabled();
  await retry.click(); await expect(retry).toHaveCount(0); expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]); await expect(page.locator(toast)).toHaveText('已保存。');
});
test('music save Toast stays accessible inside the discovery dialog', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 430, height: 932 }); await page.goto('/music?entry=sub-0');
  await page.getByRole('button', { name: '選取此詞條', exact: true }).click(); await closeMusicLevel(page);
  await page.getByRole('button', { name: '保存我的成分', exact: true }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator(toast) }); await expect(dialog).toHaveCount(1); await expect(dialog.locator(toast)).toHaveText('已保存。');
  await page.clock.install(); const close = dialog.getByRole('button', { name: '關閉提示', exact: true }); await close.focus(); await expect(close).toBeFocused();
  await page.clock.fastForward(6000); await expect(dialog.locator(toast)).toBeVisible(); await close.click(); await expect(page.locator(toast)).toHaveCount(0);
});
test.describe('copy feedback', () => {
 test.use({musicMatches:true});
 test('copy success and failure use the same stack; failure keeps the selectable text', async ({ page, context }) => {
  await login(context); await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } }));
  await page.goto('/me/music/share'); const copy = page.getByRole('button', { name: '複製詞條清單', exact: true }); await expect(copy).toBeVisible(); await page.clock.install();
  await copy.click(); await expect(page.locator(toast)).toHaveText('已複製詞條清單。'); await page.mouse.move(1, 900); await page.clock.fastForward(4600); await expect(page.locator(toast)).toHaveCount(0);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('denied'); } } }));
  await copy.click(); await expect(page.locator('.operation-toast-item[data-tone="error"]')).toContainText('手動複製');
  await page.clock.fastForward(6000); await expect(page.locator(toast)).toBeVisible(); await expect(page.getByRole('textbox', { name: '詞條清單', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '關閉提示', exact: true }).click(); await expect(page.getByRole('textbox', { name: '詞條清單', exact: true })).toBeVisible();
});
test('account switch removes operation feedback from the previous account', async ({ page, context }) => {
  await login(context); await page.goto('/me/music/share'); await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('denied'); } } }));
  await page.getByRole('button', { name: '複製詞條清單', exact: true }).click(); await expect(page.locator(toast)).toBeVisible(); await login(context, 'bob');
  await page.evaluate(() => { const channel = new BroadcastChannel('qgroup:rebuild:session'); channel.postMessage('refresh'); channel.close(); });
  await expect(page.locator(toast)).toHaveCount(0);
});

 test('independent copy and image results stack, and closing one preserves the other', async ({page,context}) => {
  await login(context); await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{writeText:async()=>{}}});
    Object.defineProperty(navigator, 'canShare', {configurable:true,value:()=>true});
    Object.defineProperty(navigator, 'share', {configurable:true,value:async()=>{}});
  });
  await page.goto('/me/music/share'); await page.getByRole('button',{name:'分享圖片',exact:true}).waitFor(); await page.clock.install();
  await page.getByRole('button',{name:'複製詞條清單',exact:true}).click();
  await page.getByRole('button',{name:'分享圖片',exact:true}).click(); await expect(page.locator(toast)).toHaveCount(2);
  const copyToast=page.locator('.operation-toast-item').filter({hasText:'已複製詞條清單。'}),imageToast=page.locator('.operation-toast-item').filter({hasText:'已完成圖片分享。'});
  const copyBox=await copyToast.boundingBox(),imageBox=await imageToast.boundingBox();expect(copyBox!.y+copyBox!.height).toBeLessThan(imageBox!.y);
  await copyToast.getByRole('button',{name:'關閉提示',exact:true}).click(); await expect(imageToast).toBeVisible(); await expect(page.locator(toast)).toHaveCount(1);
 });

});
