import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { damageDraft, denyDraftWrites, durableRows } from './draft-helpers';
test.use({ paymentExamples: true });
const baseURL = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const path = '/beta/me/payment-codes';
async function login(context: BrowserContext, account = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + account, url: baseURL, httpOnly: true, sameSite: 'Lax' }]);
}
async function upload(page: Page, name = '本次收款碼', kind = '微信') {
  await page.getByRole('combobox', { name: '收款方式', exact: true }).click();
  await page.getByRole('option', { name: kind, exact: true }).click();
  await page.getByLabel('名稱（選填）', { exact: true }).fill(name);
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 200;
    const context = canvas.getContext('2d')!; context.fillStyle = '#123456'; context.fillRect(0, 0, 240, 200);
    return canvas.toDataURL('image/jpeg').split(',')[1]!;
  });
  await page.getByLabel('收款碼圖片', { exact: true }).setInputFiles({ name: 'payment.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(image, 'base64') });
  await expect(page.getByRole('img', { name: '待保存收款碼', exact: true })).toBeVisible();
}
async function save(page: Page) {
  await page.getByRole('button', { name: '保存收款碼', exact: true }).click();
  await expect(page.getByText('收款碼已保存。', { exact: true })).toBeVisible();
}
test('opens from My, saves all methods and displays original downloads in narrow light and dark layouts', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me');
  await page.getByRole('link', { name: '我的收款碼', exact: true }).click(); await expect(page).toHaveURL(path);
  for (const [kind, name] of [['微信', '照片收款碼'], ['支付寶', '支付寶原圖'], ['其他', '其他原圖']]) {
    await upload(page, name, kind); await save(page);
  }
  await expect(page.getByRole('heading', { name: '已保存（3／30）', exact: true })).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByRole('button', { name: '保存收款碼', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  const first = page.locator('.beta-payment-library>li').filter({ has: page.getByRole('heading', { name: '微信 · 照片收款碼', exact: true }) });
  await expect(first.getByRole('img')).toHaveJSProperty('naturalWidth', 240);
  await first.getByRole('button', { name: '查看原圖', exact: true }).click();
  await expect(first.getByRole('button', { name: '收起原圖', exact: true })).toBeVisible();
  const downloaded = page.waitForEvent('download'); await first.getByRole('link', { name: '下載原圖', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe('payment-code.png');
  await page.getByRole('button', { name: '返回', exact: true }).click(); await expect(page).toHaveURL('/beta/me');
});
test('shares unfinished image drafts with legacy without submitting during navigation', async ({ page, context }) => {
  await login(context); let writes = 0;
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/me/payment-codes')) writes++; });
  await page.goto(path); await upload(page, '跨版本草稿');
  await page.getByRole('link', { name: '舊版', exact: true }).click();
  await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click(); await expect(page).toHaveURL('/me/payment-codes');
  await expect(page.getByLabel('名稱（選填）', { exact: true })).toHaveValue('跨版本草稿');
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expect(page.getByRole('img', { name: '待保存收款碼', exact: true })).toBeVisible(); expect(writes).toBe(0);
  page.on('dialog', dialog => void dialog.accept()); await page.goto(path);
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click(); await save(page);
  expect(writes).toBe(1); await expect(page.getByRole('heading', { name: '已保存（1／30）', exact: true })).toBeVisible();
});
test('retries an unknown save using the same request and image after reloading', async ({ page, context }) => {
  await login(context); const keys: string[] = [], bodies: string[] = [];
  await page.route('**/api/v2/me/payment-codes', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!); bodies.push(route.request().postData()!);
    const response = await route.fetch();
    await route.fulfill(keys.length === 1 ? { status: 200, contentType: 'application/json', body: '{broken' } : { response });
  });
  await page.goto(path); await upload(page, '斷線原圖'); await page.getByRole('button', { name: '保存收款碼', exact: true }).click();
  await expect(page.getByRole('button', { name: '重試上傳', exact: true })).toBeVisible();
  await expect(page.getByLabel('收款碼圖片', { exact: true })).toBeDisabled();
  const drafts = (await durableRows(page)).filter(row => row.key.includes('payment-codes:')).map(row => JSON.parse(row.raw));
  expect(drafts[0].form.image).toBe(''); expect(drafts[0].pending.input.data.image.length).toBeGreaterThan(0);
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await page.getByRole('button', { name: '重試上傳', exact: true }).click();
  await expect(page.getByText('收款碼已保存。', { exact: true })).toBeVisible();
  expect(keys).toHaveLength(2); expect(keys[0]).toBeTruthy(); expect(keys[0]).toBe(keys[1]); expect(bodies[0]).toBe(bodies[1]);
  await expect(page.getByRole('heading', { name: '已保存（1／30）', exact: true })).toBeVisible();
});
test('blocks importing another owner’s image, rejects malformed sources and preserves the Beta login return', async ({ page, context }) => {
  await page.goto(path + '?event=past&version=1&kind=wechat');
  await expect(page.getByRole('link', { name: '登入', exact: true })).toHaveAttribute('href', /\/beta\/login\?returnTo=/);
  await login(context, 'bob'); await page.goto(path + '?event=past&version=1&kind=wechat');
  await expect(page.getByText('只能保存自己發布結算時使用的收款碼。', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '帶入原版收款碼', exact: true })).toHaveCount(0);
  await page.goto(path + '?event=past&version=bad&kind=wechat');
  await expect(page.getByText('結算來源格式不正確，請從原版結算重新選擇收款碼。', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: '原版收款碼', exact: true })).toHaveCount(0);
});
test('preserves valid images on invalid uploads and prevents writes when draft storage fails', async ({ page, context }) => {
  await login(context); let writes = 0;
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/me/payment-codes')) writes++; });
  await page.goto(path); await upload(page);
  await page.getByLabel('收款碼圖片', { exact: true }).setInputFiles({ name: 'damaged.png', mimeType: 'image/png', buffer: Buffer.from('damaged') });
  await expect(page.getByText('圖片無法讀取，請重新選擇', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: '待保存收款碼', exact: true })).toBeVisible();
  await denyDraftWrites(page, 'payment-codes:'); await page.getByRole('button', { name: '保存收款碼', exact: true }).click();
  await expect(page.getByText('無法保存原稿及操作編號，尚未送出。', { exact: true })).toBeVisible(); expect(writes).toBe(0);
  const clean = await context.newPage(); await clean.goto(path); await damageDraft(clean, 'payment-codes:', 'damaged payment image');
  await clean.reload(); await expect(clean.getByLabel('收款碼圖片', { exact: true })).toBeDisabled();
  await clean.getByRole('button', { name: '保全原稿後繼續', exact: true }).click();
  await expect(clean.getByLabel('收款碼圖片', { exact: true })).toBeEnabled();
  expect((await durableRows(clean, 'versions')).map(row => row.raw)).toContain('damaged payment image'); await clean.close();
});

test('removes private images on account refresh while retaining each account’s own draft', async ({ page, context }) => {
  await login(context); await page.goto(path); await upload(page, '原帳號草稿');
  await login(context, 'bob'); const signal = await context.newPage(); await signal.goto('/beta/activities');
  const refresh = () => signal.evaluate(() => { const channel = new BroadcastChannel('qgroup:rebuild:session'); channel.postMessage('refresh'); channel.close(); });
  await refresh(); await expect(page.getByLabel('名稱（選填）', { exact: true })).toHaveValue('');
  await expect(page.locator('.payment-asset img')).toHaveCount(0); await upload(page, '另一帳號草稿');
  await login(context); await refresh(); await expect(page.getByLabel('名稱（選填）', { exact: true })).toHaveValue('原帳號草稿');
  await expect(page.getByRole('img', { name: '待保存收款碼', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '舊版', exact: true }).click(); await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click();
  await page.getByRole('link', { name: '回到帳號', exact: true }).click(); await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click();
  await page.getByRole('button', { name: '登出此裝置', exact: true }).click();
  await expect(page.getByRole('heading', { name: '尚未登入', exact: true })).toBeVisible();
  expect((await durableRows(page)).filter(row => row.key.includes('payment-codes:'))).toEqual([]); await signal.close();
});

test.describe('native published sources', () => {
  test.use({ paymentExamples: false, settlementExamples: true });
test('imports the frozen source from Beta settlement and returns to its exact version', async ({ page, context }) => {
  await login(context);
  await page.goto('/beta/activities/listen?view=settlement');
  await page.getByRole('button', { name: '核對並發布結算', exact: true }).click();
  await page.getByLabel('費用金額', { exact: true }).fill('1');
  await page.getByRole('checkbox', { name: '已逐人核對名單、費用約定、出席與付款歸屬。', exact: true }).check();
  await page.getByText('包間、店家款項與收款碼',{exact:true}).click();
  await page.getByText('本版收款碼 · 0 張', { exact: true }).click();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 20; canvas.height = 20;
    canvas.getContext('2d')!.fillRect(0, 0, 20, 20); return canvas.toDataURL().split(',')[1]!;
  });
  await page.getByLabel('上傳微信收款碼', { exact: true }).setInputFiles({ name: 'payment.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  await expect(page.getByRole('img', { name: '微信新收款碼', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '預覽逐人結算', exact: true }).click();
  await page.getByRole('checkbox', { name: '已核對本版金額、圖片與群通知，確認發布。', exact: true }).check();
  await page.getByRole('button', { name: '發布逐人結算', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  const source = '/beta/activities/listen?view=settlement&version=1&assets=1&marker=kept';
  await page.goto(source); await page.getByRole('link', { name: '保存到我的收款碼', exact: true }).click();
  await expect(page).toHaveURL(path + '?event=listen&version=1&kind=wechat');
  await page.getByRole('button', { name: '帶入原版收款碼', exact: true }).click(); await save(page);
  await page.getByRole('link', { name: '回到結算原圖', exact: true }).click(); await expect(page).toHaveURL(source);
  await expect(page.getByRole('img', { name: '微信收款碼', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '保存到我的收款碼', exact: true }).click();
  await page.getByRole('button', { name: '移除 微信收款碼', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '移除 微信收款碼？', exact: true }); await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: '移除 微信收款碼', exact: true })).toBeFocused();
  const keys: string[] = [];
  await page.route('**/api/v2/me/payment-codes/*', async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!); const response = await route.fetch();
    await route.fulfill(keys.length === 1 ? { response, body: '{' } : { response });
  });
  await page.getByRole('button', { name: '移除 微信收款碼', exact: true }).click();
  await page.getByRole('button', { name: '確認移除', exact: true }).click();
  await expect(page.getByRole('button', { name: '重試上傳', exact: true })).toBeVisible();
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await page.getByRole('button', { name: '重試上傳', exact: true }).click();
  await expect(page.getByText('已從我的收款碼移除。', { exact: true })).toBeVisible();
  expect(keys).toHaveLength(2); expect(keys[0]).toBeTruthy(); expect(keys[0]).toBe(keys[1]);
  await page.getByRole('link', { name: '回到結算原圖', exact: true }).click();
  await expect(page.getByRole('img', { name: '微信收款碼', exact: true })).toBeVisible();
});
});
