import { test, expect } from './fixtures';
import { chooseOption } from './kimi-controls';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test.use({ rosterExamples: true });
test('all three nickname editors update an already-open roster and preserve existing attendee IDs, positions and statuses', async ({ page, context }) => {
 await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
 const viewer = await (await context.request.get('/api/v2/session')).json();
 const headers = { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf, 'Idempotency-Key': crypto.randomUUID() };
 expect((await context.request.put('/api/v2/me/music', { headers, data: { profileId: null, musicEpoch: 0, revision: 0, selections: [{ entryId: 'sub-2', level: 4 }] } })).status()).toBe(200);
 const roster = await context.newPage(); await roster.goto('/activities/listen');
 const read = async () => (await (await context.request.get('/api/v2/activities/listen/roster', { headers })).json()).participants as { id: string; name: string; status: string; position: number; isMe: boolean }[];
 const before = await read();
 const facts = (rows: typeof before) => rows.map(({ id, status, position }) => ({ id, status, position }));
 async function verify(name: string) {
  await expect(roster.getByRole('button', { name: '查看 ' + name + ' 的成分', exact: true })).toBeVisible();
  const current = await read(); expect(facts(current)).toEqual(facts(before));
  expect(current.find(row => row.isMe)?.name).toBe(name);
  for (const row of before.filter(row => !row.isMe)) expect(current.find(person => person.id === row.id)?.name).toBe(row.name);
  expect((await (await context.request.get('/api/v2/me/music/fields', { headers })).json()).name).toBe(name);
 }
 await page.goto('/me/music/details'); await page.getByLabel('成分稱呼', { exact: true }).fill('成分頁改名');
 await page.getByRole('button', { name: '保存成分資料', exact: true }).click();
 await expect(page.getByText('成分資料已保存。', { exact: true })).toBeVisible(); await verify('成分頁改名');
 await page.goto('/me/profile'); await page.getByLabel('站內稱呼', { exact: true }).fill('帳號頁改名');
 await page.getByRole('button', { name: '保存稱呼', exact: true }).click();
 await expect(page.getByText('已保存稱呼。', { exact: true })).toBeVisible(); await verify('帳號頁改名');
 await page.goto('/welcome'); await page.getByRole('button', { name: '繼續編輯成分', exact: true }).click();
 await page.getByRole('button', { name: '上一步', exact: true }).click();
 await page.getByLabel('成分稱呼', { exact: true }).fill('歡迎頁改名');
 await expect(page.getByLabel('自訂性別', { exact: true })).toHaveCount(0);
 await chooseOption(page, '性別（選填）', '');
 await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
 await expect(page.getByRole('heading', { name: '選擇領域', exact: true })).toBeVisible(); await verify('歡迎頁改名');
 await roster.close();
});
