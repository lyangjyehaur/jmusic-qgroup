import { selectControl, expectControlValue } from './kimi-controls';
import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
import { damageDraft, denyDraftWrites, durableRows } from './draft-helpers';
const baseURL = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext, user = 'alice') { await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: baseURL, httpOnly: true, sameSite: 'Lax' }]); }
async function manual(page: Page, title: string) {
  await page.getByRole('button', { name: '新增歌曲', exact: true }).click();
  await page.getByRole('button', { name: '找不到歌曲？自訂輸入', exact: true }).click();
  await page.getByLabel('歌名', { exact: true }).fill(title);
}
test('maintains private songs, ability, versions, filtering, removal and navigation at mobile widths', async ({ page, context, browser }) => {
  await login(context); await page.goto('/me'); await page.getByRole('link', { name: '我的歌單', exact: true }).click();
  await manual(page, '夜に駆ける'); await page.getByLabel('歌手', { exact: true }).fill('YOASOBI'); await page.getByRole('button', { name: '加入歌單', exact: true }).click();
  await expect(page.getByRole('heading', { name: '夜に駆ける', exact: true })).toBeVisible();
  await selectControl(page.getByLabel('會唱程度：夜に駆ける', { exact: true }), {label: '會部分'}); await expect(page.getByText('歌單已保存。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '修改', exact: true }).click(); await page.getByLabel('版本／點歌編號').fill('TV size'); await page.getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(page.getByText('YOASOBI · TV size', { exact: true })).toBeVisible();
  await selectControl(page.getByLabel('篩選會唱程度'), {label: '會唱'}); await expect(page.getByText('沒有符合篩選條件的歌曲。', { exact: true })).toBeVisible();
  await selectControl(page.getByLabel('篩選會唱程度'), {label: '全部歌曲'});
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), { message: 'Song list fits viewport ' + width }).toBe(true);
  }
  const other = await browser.newContext({ baseURL });
  try { await login(other, 'bob'); const p = await other.newPage(); await p.goto('/me/songs'); await expect(p.getByText('尚未加入歌曲，請搜尋歌曲或自訂輸入。', { exact: true })).toBeVisible(); } finally { await other.close(); }
  await page.getByRole('button', { name: '移除', exact: true }).click(); await page.getByRole('button', { name: '確認移除', exact: true }).click();
  await expect(page.getByText('尚未加入歌曲，請搜尋歌曲或自訂輸入。', { exact: true })).toBeVisible();
});
test('search adds directly with selected ability, marks duplicates and keeps the dialog open', async ({ page, context }) => {
  await login(context); await page.route('**/api/v2/me/songs/search?*', route => route.fulfill({ json: { available: true, songs: [{ title: '搜尋歌曲', artist: '歌手', version: '', sourceId: '42', durationMs: 123000, artworkUrl: null }], message: '' } }));
  await page.route('**/api/v2/me/songs/artwork', route => route.fulfill({ json: { songs: [] } }));
  await page.goto('/me/songs'); await page.getByRole('button', { name: '新增歌曲', exact: true }).click();
  await page.getByLabel('歌名或歌手', { exact: true }).fill('歌曲'); await page.getByRole('button', { name: '搜尋', exact: true }).click();
  await selectControl(page.getByLabel('新增歌曲的會唱程度'), {label: '會部分'});
  const pick=page.getByRole('button', { name: '加入 搜尋歌曲 · 歌手', exact: true });
  await page.setViewportSize({width:320,height:844});await expect(pick).toHaveAttribute('type','button');
  expect((await pick.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await pick.evaluate(el=>{const info=el.querySelector('.playlist-search-info')!.getBoundingClientRect(),action=el.querySelector('.playlist-search-action')!.getBoundingClientRect();return info.right<=action.left&&info.width>0;})).toBe(true);
  await pick.focus();await pick.press('Enter');
  await expect(page.getByRole('button', { name: '已加入 搜尋歌曲 · 歌手', exact: true })).toBeDisabled();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: '關閉歌曲編輯', exact: true }).click();
  await expectControlValue(page.getByLabel('會唱程度：搜尋歌曲', { exact: true }), 'partial');
});
test('lost responses survive reload and inbox recovery with the exact original UUID and content', async ({ page, context }) => {
  await login(context); const keys: string[] = [], bodies: unknown[] = []; let fail = true;
  await page.route('**/api/v2/me/songs', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!); bodies.push(route.request().postDataJSON());
    const response = await route.fetch(); if (fail) { fail = false; await route.fulfill({ response, body: '{' }); } else await route.fulfill({ response });
  });
  await page.goto('/me/songs'); await manual(page, '保留原操作'); await page.getByRole('button', { name: '加入歌單', exact: true }).click();
  await expect(page.getByText('伺服器回覆無法讀取，無法顯示操作結果。 請按「核對／重試原操作」重試。', { exact: true })).toBeVisible();
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await page.getByRole('button', { name: '關閉歌曲編輯', exact: true }).click();
  await page.getByRole('link', { name: /^收件匣/ }).click();
  await page.getByRole('button', { name: '保留操作並離開', exact: true }).click();
  const pending = page.getByRole('region', { name: '未完成操作', exact: true });
  await pending.getByRole('link', { name: '我的歌單', exact: true }).click();
  await page.getByRole('button', { name: '核對／重試原操作', exact: true }).click();
  await expect(page.getByRole('heading', { name: '保留原操作', exact: true })).toBeVisible();
  expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]); expect(bodies[0]).toEqual(bodies[1]);
  const session = await (await context.request.get('/api/v2/session')).json();
  const saved = await (await context.request.get('/api/v2/me/songs', { headers: { 'x-account-scope': session.scope } })).json(); expect(saved.songs).toHaveLength(1); expect(saved.revision).toBe(1);
});
test('concurrent devices preserve the draft and require an explicit revision review', async ({ page, context, browser }) => {
  await login(context); await page.goto('/me/songs'); await manual(page, '我的原稿');
  const other = await browser.newContext({ baseURL });
  try {
    await login(other); const p = await other.newPage(); await p.goto('/me/songs');
    await manual(p, '另一裝置的歌'); await p.getByRole('button', { name: '加入歌單', exact: true }).click();
    await expect(p.getByRole('heading', { name: '另一裝置的歌', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '加入歌單', exact: true }).click();
    await expect(page.getByText('歌單已有其他更新；請先核對目前歌單，再保存你的輸入。', { exact: true })).toBeVisible();
    await expect(page.getByLabel('歌名', { exact: true })).toHaveValue('我的原稿');
    await page.getByRole('button', { name: '核對目前歌單，保留輸入', exact: true }).click();
    await expect(page.getByText('歌單已有其他更新；請先核對目前歌單，再保存你的輸入。', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '加入歌單', exact: true }).click();
    await expect(page.getByRole('heading', { name: '我的原稿', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '另一裝置的歌', exact: true })).toBeVisible();
  } finally { await other.close(); }
});
test('a failed durable transaction prevents network writes and keeps the input', async ({ page, context }) => {
  await login(context); await page.goto('/me/songs'); await manual(page, '仍保留的輸入');
  await expect.poll(async () => (await durableRows(page)).some(row => row.key.includes('personal-songs:') && JSON.parse(row.raw).song.title === '仍保留的輸入')).toBe(true);
  await denyDraftWrites(page, 'personal-songs:');
  let writes = 0; page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/v2/me/songs')) writes++; });
  await page.getByRole('button', { name: '加入歌單', exact: true }).click();
  await expect(page.getByText('無法保存原稿及操作編號，尚未送出。', { exact: true })).toBeVisible();
  await expect(page.getByLabel('歌名', { exact: true })).toHaveValue('仍保留的輸入'); expect(writes).toBe(0);
});
test('damaged personal song drafts are preserved before editing resumes', async ({ page, context }) => {
  await login(context); await page.goto('/me/songs'); await manual(page, '保存原稿');
  await expect.poll(async () => (await durableRows(page)).some(row => row.key.includes('personal-songs:') && JSON.parse(row.raw).song.title === '保存原稿')).toBe(true);
  const raw = '{damaged personal song draft'; await damageDraft(page, 'personal-songs:', raw);
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await expect(page.getByText('無法讀取原稿，請先保全原稿再繼續。', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '新增歌曲', exact: true })).toBeDisabled();
  let writes = 0; page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/v2/me/songs')) writes++; });
  await page.getByRole('button', { name: '保全原稿後繼續', exact: true }).click();
  await expect(page.getByRole('button', { name: '新增歌曲', exact: true })).toBeEnabled();
  expect((await durableRows(page, 'versions')).map(row => row.raw)).toContain(raw); expect(writes).toBe(0);
});
test('simplified UI preserves the original song metadata', async ({ page, context }) => {
  await context.route(baseURL + '/**', route => route.continue({ headers: { ...route.request().headers(), 'accept-language': 'zh-CN' } })); await login(context);
  await page.goto('/me/songs'); await expect(page.getByRole('heading', { name: '我的歌单', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '新增歌曲', exact: true }).click();
  await page.getByRole('button', { name: '找不到歌曲？自订输入', exact: true }).click();
  await page.getByLabel('歌名', { exact: true }).fill('繁體原文'); await page.getByLabel('版本／点歌编号', { exact: true }).fill('臺灣版');
  await page.getByRole('button', { name: '加入歌单', exact: true }).click();
  await expect(page.getByRole('heading', { name: '繁體原文', exact: true })).toBeVisible();
  await expect(page.getByText('臺灣版', { exact: true })).toBeVisible();
  await expectControlValue(page.getByLabel('会唱程度：繁體原文', { exact: true }), 'yes');
});
