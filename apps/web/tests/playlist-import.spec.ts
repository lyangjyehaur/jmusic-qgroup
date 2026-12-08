import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
import { selectControl } from './kimi-controls';
import { durableRows, denyDraftWrites } from './draft-helpers';
test.use({ karaokeActivity: true });
const baseURL = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test.use({ rosterExamples: true });
const playlistURL = 'https://music.163.com/playlist?id=3778678';
const songs = [{ title: '來源歌曲一', artist: '原文アーティスト', version: '', sourceId: null, durationMs: 123000 }, { title: '來源歌曲二', artist: '另一位歌手', version: '', sourceId: null, durationMs: null }, { title: '來源歌曲一', artist: '原文アーティスト', version: '', sourceId: null, durationMs: 123000 }];
const preview = { platform: 'netease', name: '公開來源歌單', total: 5, returned: 3, complete: false, skipped: 0, warnings: [], songs };
for (const destination of ['personal', 'activity']) test(`shows actionable parser failures and recovers without writes for ${destination}`, async ({page,context}) => {
  await login(context); await page.setViewportSize({width:390,height:844});
  if(destination==='activity') {
    const identity=await (await context.request.get('/api/v2/session')).json();
    expect((await context.request.post('/api/v2/activities/listen/playlist',{headers:{origin:baseURL,'x-account-scope':identity.scope,'x-csrf-token':identity.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'settings',revision:0,enabled:true,locked:false}})).ok()).toBe(true);
  }
  const endpoint=destination==='personal'?'/api/v2/me/songs':'/api/v2/activities/listen/playlist';
  let parses=0,writes=0; const diagnostic='11111111-1111-4111-8111-111111111111';
  await page.route('**'+endpoint+'/parse',route=>{parses++;return parses===1?route.fulfill({status:503,headers:{'X-Playlist-Diagnostic-Id':diagnostic},json:{code:'PLAYLIST_PARSE_CONNECTION',message:'暫時連不上解析服務，請稍後重試；仍可搜尋或自訂歌曲。'}}):route.fulfill({json:preview});});
  page.on('request',request=>{if(request.url().endsWith(endpoint)&&request.method()==='POST')writes++;});
  await page.goto(destination==='personal'?'/me/songs':'/activities/listen?view=songs');await page.getByRole('button',{name:'匯入歌單',exact:true}).click();
  await page.getByLabel('公開歌單連結').fill(playlistURL);await page.getByRole('button',{name:'解析歌單',exact:true}).click();
  await expect(page.getByText('暫時連不上解析服務，請稍後重試；仍可搜尋或自訂歌曲。',{exact:true})).toBeVisible();
  await expect(page.getByText('排查碼：'+diagnostic+' · 聯絡管理者時請一併提供。',{exact:true})).toBeVisible();
  await expect(page.getByLabel('公開歌單連結')).toHaveValue(playlistURL);expect(parses).toBe(1);expect(writes).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'重新解析',exact:true}).click();await expect(page.getByText('公開來源歌單',{exact:true})).toBeVisible();
  await expect(page.getByText('排查碼：'+diagnostic+' · 聯絡管理者時請一併提供。',{exact:true})).toHaveCount(0);
  expect(parses).toBe(2);expect(writes).toBe(0);
});
async function login(context: BrowserContext, user = 'alice') { await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: baseURL, httpOnly: true, sameSite: 'Lax' }]); }
async function parse(page: Page, path = '/me/songs') {
  await page.route('**/songs/parse', route => route.fulfill({ json: preview }));
  await page.route('**/playlist/parse', route => route.fulfill({ json: preview }));
  await page.goto(path); await page.getByRole('button', { name: '匯入歌單', exact: true }).click();
  await page.getByLabel('公開歌單連結').fill(playlistURL); await page.getByRole('button', { name: '解析歌單', exact: true }).click();
  await expect(page.getByText('公開來源歌單', { exact: true })).toBeVisible();
}
test('imports selected personal songs with ability, preserves source text and shows partial/duplicate metadata at mobile widths', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 320, height: 844 }); await parse(page);
  await expect(page.getByText('僅取得部分歌單；本次只會匯入下方勾選的歌曲。')).toBeVisible();
  await expect(page.getByText('重複，將略過')).toHaveCount(1);
  await selectControl(page.getByLabel('匯入歌曲的會唱程度', { exact: true }), { label: '會部分' });
  const second=page.getByRole('checkbox', { name: '匯入 來源歌曲二 · 另一位歌手', exact: true });
  const duplicate=page.getByRole('checkbox', { name: '匯入 來源歌曲一 · 原文アーティスト', exact: true }).last();
  await expect(duplicate).toBeDisabled();await expect(duplicate).not.toBeChecked();
  await second.focus();await second.press('Space');await expect(second).not.toBeChecked();await expect(page.getByText(/^已選 1 首 · 可新增 \d+ 首$/)).toBeVisible();
  const label=page.locator('.playlist-import-label').filter({has:second});expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await label.getByText('另一位歌手',{exact:true}).click();await expect(second).toBeChecked();
  await second.press('Space');await expect(second).not.toBeChecked();await expect(duplicate).not.toBeChecked();
  await page.getByRole('button', { name: '確認匯入', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.getByRole('heading', { name: '來源歌曲一', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '來源歌曲二', exact: true })).toHaveCount(0);
  await expect(page.locator('.personal-song-actions')).toContainText('會部分');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload(); await expect(page.getByText('原文アーティスト', { exact: true })).toBeVisible();
});
test('retries a lost batch response with the exact original UUID and selected songs after reload', async ({ page, context }) => {
  await login(context); await parse(page); const keys: string[] = []; const payloads: string[] = []; let lose = true;
  await page.route('**/api/v2/me/songs', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!); payloads.push(route.request().postData()!);
    const response = await route.fetch(); if (lose) { lose = false; return route.abort('failed'); } return route.fulfill({ response });
  });
  await page.getByRole('button', { name: '確認匯入', exact: true }).click();
  await expect(page.getByRole('button', { name: '核對／重試原操作', exact: true })).toBeVisible();
  await page.reload(); await page.getByRole('button', { name: '核對／重試原操作', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.locator('.personal-song-list > li')).toHaveCount(2);
  expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]); expect(payloads[0]).toBe(payloads[1]);
});
test('retains preview/selection drafts and sends no import when IndexedDB storage fails', async ({ page, context }) => {
  await login(context); await parse(page);
  await expect.poll(async () => (await durableRows(page)).some(row => row.key.includes('personal-songs:') && !!JSON.parse(row.raw).import?.preview)).toBe(true);
  await page.getByRole('button', { name: '關閉歌單匯入', exact: true }).click();
  await page.getByRole('button', { name: '匯入歌單', exact: true }).click(); await expect(page.getByText('公開來源歌單', { exact: true })).toBeVisible();
  await denyDraftWrites(page, 'personal-songs:'); let writes = 0;
  page.on('request', request => { if (request.url().endsWith('/api/v2/me/songs') && request.method() === 'POST') writes++; });
  await page.getByRole('button', { name: '確認匯入', exact: true }).click(); await expect(page.getByText('無法保存原稿及操作編號，尚未送出。', { exact: true }).first()).toBeVisible(); expect(writes).toBe(0);
});
test('imports participant playlists as candidates and respects activity locking', async ({ page, context }) => {
  await login(context);
  const owner = await (await context.request.get('/api/v2/session')).json();
  const ownerHeaders = { cookie: 'kanban_session=fixture-alice', origin: baseURL, 'x-account-scope': owner.scope, 'x-csrf-token': owner.csrf, 'idempotency-key': crypto.randomUUID() };
  expect((await context.request.post('/api/v2/activities/listen/playlist', { headers: ownerHeaders, data: { command: 'settings', revision: 0, enabled: true, locked: false } })).ok()).toBe(true);
  await login(context, 'bob');
  const identity = await (await context.request.get('/api/v2/session')).json();
  await parse(page, '/activities/listen?view=songs');
  await expect(page.getByText('送出後列為候選投稿，由活動管理者採納。')).toBeVisible();
  await page.getByRole('button', { name: '確認送出投稿', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.playlist-proposal')).toHaveCount(2);
  const current = await (await context.request.get(baseURL + '/api/v2/activities/listen/playlist', { headers: { 'x-account-scope': identity.scope } })).json();
  expect(current.songs.every((song: { status: string }) => song.status === 'proposed')).toBe(true);
  expect((await context.request.post(baseURL + '/api/v2/activities/listen/playlist', { headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() }, data: { command: 'settings', revision: current.revision, enabled: true, locked: true } })).ok()).toBe(true);
  await page.reload(); await expect(page.getByRole('button', { name: '匯入歌單', exact: true })).toBeDisabled();
});
test('keeps import selections across concurrent revisions and requires a review before retrying', async ({ page, context }) => {
  await login(context); await parse(page);
  const viewer = await (await context.request.get('/api/v2/session')).json();
  expect((await context.request.post('/api/v2/me/songs', { headers: { origin: baseURL, 'x-account-scope': viewer.scope, 'x-csrf-token': viewer.csrf, 'idempotency-key': crypto.randomUUID() }, data: { command: 'add', revision: 0, song: { title: '另一裝置加入' }, level: 'yes' } })).ok()).toBe(true);
  await page.getByRole('button', { name: '確認匯入', exact: true }).click();
  await expect(page.getByRole('button', { name: '已核對目前歌單', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '確認匯入', exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: '匯入 來源歌曲二 · 另一位歌手', exact: true })).toBeChecked();
  await page.getByRole('button', { name: '已核對目前歌單', exact: true }).click();
  await page.getByRole('button', { name: '確認匯入', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.locator('.personal-song-list > li')).toHaveCount(3);
});
