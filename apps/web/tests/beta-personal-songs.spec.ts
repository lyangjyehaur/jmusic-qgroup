import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { durableRows } from './draft-helpers';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
const path = '/beta/me/songs';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ context, page }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  await page.setViewportSize({ width: 320, height: 700 });
});

async function manual(page: Page, title: string) {
  await button(page, '新增歌曲').click();
  await button(page, '找不到歌曲？自訂輸入').click();
  await page.getByLabel('歌名', { exact: true }).fill(title);
}

test('my songs keeps level, edit and remove actions accessible at narrow widths', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/beta/me');
  await page.getByRole('link', { name: '我的歌單', exact: true }).click();
  await expect(page).toHaveURL(path);
  await manual(page, '夜に駆ける');
  await page.getByLabel('歌手', { exact: true }).fill('YOASOBI');
  await button(page, '加入歌單').click();
  const level = page.getByRole('combobox', { name: '會唱程度：夜に駆ける' });
  await level.click();
  await page.getByRole('option', { name: '會部分' }).click();
  await expect(level).toContainText('會部分');
  await button(page, '更多操作：夜に駆ける').click();
  await button(page, '修改歌曲').click();
  await page.getByLabel('版本／點歌編號').fill('TV size');
  await button(page, '保存修改').click();
  await expect(page.getByText('YOASOBI · TV size', { exact: true })).toBeVisible();
  const search = page.getByRole('searchbox', { name: '搜尋我的歌單' });
  await search.fill('ｙｏａｓｏｂｉ');
  await expect(level).toBeVisible();
  await search.fill('別首歌');
  await button(page, '清除篩選').click();
  await expect(search).toHaveValue('');
  await page.getByRole('combobox', { name: '篩選會唱程度' }).click();
  await page.getByRole('option', { name: '會唱', exact: true }).click();
  await button(page, '清除篩選').click();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(level).toBeInViewport();
  }
  await button(page, '更多操作：夜に駆ける').click();
  await button(page, '移除歌曲').click();
  await expect(page.locator('.beta-dialog')).toContainText('夜に駆ける');
  await button(page, '確認移除').click();
  await expect(page.getByText('還沒有歌曲，可新增歌曲或匯入公開歌單。')).toBeVisible();
  await button(page, '返回').click();
  await expect(page).toHaveURL('/beta/me');
});

test('local drafts need consent and uncertain song writes reuse the original request', async ({ page }) => {
  const writes: { key: string; body: unknown }[] = [];
  await page.route('**/api/v2/me/songs', async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    writes.push({ key: request.headers()['idempotency-key']!, body: request.postDataJSON() });
    const response = await route.fetch();
    if (writes.length === 1) await route.abort('failed');
    else await route.fulfill({ response });
  });
  await page.goto(path);
  await manual(page, '接續編輯');
  await expect.poll(async () => (await durableRows(page)).some(row =>
    row.key.includes('personal-songs:') && JSON.parse(row.raw).song.title === '接續編輯')).toBe(true);
  page.on('dialog', dialog => void dialog.accept());
  await page.reload();
  await expect(button(page, '恢復本機原稿')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, '恢復本機原稿').click();
  await expect(page.getByLabel('歌名', { exact: true })).toHaveValue('接續編輯');
  await button(page, '加入歌單').click();
  await expect(button(page, '重試保存')).toBeEnabled();
  await page.reload();
  await button(page, '重試保存').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '接續編輯' })).toHaveCount(1);
  expect(writes).toHaveLength(2);
  expect(writes[0]!.key).toBeTruthy();
  expect(writes[0]).toEqual(writes[1]);
});

test('import stays closed after dismissing an empty draft and still accepts a reviewed playlist', async ({ page }) => {
  await page.route('**/api/v2/me/songs/parse', route => route.fulfill({ json: {
    platform: 'netease', name: '曲目來源', total: 1, returned: 1, complete: true, skipped: 0, warnings: [],
    songs: [{ title: '匯入曲目', artist: '原文アーティスト', version: '', sourceId: null, durationMs: null }],
  } }));
  await page.goto(path);
  await button(page, '匯入歌單').click();
  await button(page, '關閉歌單匯入').click();
  await page.reload();
  await expect(button(page, '新增歌曲')).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, '匯入歌單').click();
  await page.getByLabel('公開歌單連結').fill('https://music.163.com/playlist?id=3778678');
  await button(page, '解析歌單').click();
  await expect(page.getByText('曲目來源')).toBeVisible();
  await expect(page.getByRole('dialog').locator('select')).toHaveCount(0);
  await button(page, '確認匯入').click();
  await expect(page.getByRole('heading', { name: '匯入曲目', exact: true })).toBeVisible();
});

test('search finds songs beyond the first rendered batch', async ({ page }) => {
  const songs = Array.from({ length: 100 }, (_, index) => ({
    id: crypto.randomUUID(), title: '曲目' + (index + 1), artist: '歌手', version: '',
    sourceId: null, durationMs: null, level: 'yes',
  }));
  await page.route('**/api/v2/me/songs', route => route.fulfill({ json: { revision: 1, limit: 500, songs } }));
  await page.goto(path);
  const first = page.getByRole('heading', { name: '曲目1', exact: true });
  const last = page.getByRole('heading', { name: '曲目100', exact: true });
  await expect(first).toBeVisible();
  await expect(last).toHaveCount(0);
  await page.getByRole('searchbox', { name: '搜尋我的歌單' }).fill('曲目100');
  await expect(last).toBeVisible();
  await expect(first).toHaveCount(0);
});
