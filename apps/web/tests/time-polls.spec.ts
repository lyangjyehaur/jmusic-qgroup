import { chooseOption, selectControl, expectControlValue } from './kimi-controls';
import { denyDraftWrites, damageDraft, durableRows } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
test.use({ pollExamples: true });
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([
    { name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' },
  ]);
}
async function write(context: BrowserContext, path: string, data: Record<string, unknown>) {
  const session = await (await context.request.get('/api/v2/session')).json();
  if (path.endsWith('/votes') && !('ballot_token' in data)) {
    const poll = await (await context.request.get('/api/v2/time-polls' + path.slice(0, -6), {
      headers: { 'X-Account-Scope': session.scope },
    })).json();
    data = { ...data, ballot_token: poll.ballot_token };
  }
  return context.request.post('/api/v2/time-polls' + path, {
    headers: {
      Origin: origin,
      'X-Account-Scope': session.scope,
      'X-CSRF-Token': session.csrf,
      'Idempotency-Key': crypto.randomUUID(),
    },
    data,
  });
}
async function readPoll(context: BrowserContext, id: string) {
  const session = await (await context.request.get('/api/v2/session')).json();
  const response = await context.request.get('/api/v2/time-polls/' + id, { headers: { 'X-Account-Scope': session.scope } });
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}
async function definition(page: Page) {
  await page.getByLabel('投票名稱', { exact: true }).fill('不連續日期');
  await page.getByLabel('預計地點', { exact: true }).fill('台北');
  await page.getByLabel('候選日期 1', { exact: true }).fill('2099-12-20');
  await page.getByLabel('候選日期 2', { exact: true }).fill('2099-12-23');
  await page.getByLabel('投票截止（含時區）', { exact: true }).fill('2099-12-19T18:00:00+08:00');
}
async function management(page: Page, action: string) {
  await selectControl(page.getByLabel('管理操作', { exact: true }), action);
}
test('creates date/exact polls with durable incomplete drafts and dynamic candidates, then follows the old bot link without a write', async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto('/activities');
  await page.getByRole('link', { name: '時間投票', exact: true }).click();
  await page.getByRole('link', { name: '發起時間投票', exact: true }).click();
  await definition(page);
  await page.getByRole('button', { name: '新增候選', exact: true }).click();
  await page.getByLabel('候選日期 3', { exact: true }).fill('2099-12-27');
  await page.getByRole('button', { name: '移除候選 2', exact: true }).click();
  await expect.poll(async () => { const row = (await durableRows(page)).find(row => row.key.includes('activity-draft:poll-create:')); return row ? JSON.parse(row.raw).value.options : []; }).toEqual(['2099-12-20', '2099-12-27']);
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expectControlValue(page.getByLabel('候選日期 2', { exact: true }), '2099-12-27');
  await page.getByRole('button', { name: '建立時間投票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '不連續日期', exact: true })).toBeVisible();
  const id = new URL(page.url()).pathname.split('/').at(-1)!;
  expect((await context.request.get('/api/v2/activities')).ok()).toBe(true);
  await context.clearCookies();
  await page.reload();
  let writes = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST') writes++;
  });
  await page.goto('/?poll=' + id);
  await expect(page).toHaveURL('/time-polls/' + id);
  await expect(page.getByRole('region', { name: '投票統計' })).toContainText('2099-12-27');
  expect(writes).toBe(0);
});
test('fills only unanswered active choices, preserves expired history, allows keyboard changes and never signs up a voter', async ({
  page,
  context,
}) => {
  await login(context, 'bob');
  await page.goto('/time-polls/poll-exact');
  await expect(page.getByText('已填 1 / 2 個有效候選', { exact: true })).toBeVisible();
  const fields = page.locator('fieldset.poll-choice');
  await expect(fields.nth(0).getByRole('radio', { name: '可以', exact: true })).toBeChecked();
  await expect(fields.nth(0).getByRole('radio', { name: '不行', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '未填項全選不行', exact: true }).click();
  await expect(fields.nth(1).getByRole('radio', { name: '可以', exact: true })).toBeChecked();
  await expect(fields.nth(2).getByRole('radio', { name: '不行', exact: true })).toBeChecked();
  await fields.nth(2).getByRole('radio', { name: '勉強可以', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: '保存改票', exact: true }).click();
  await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '管理時間投票', exact: true })).toHaveCount(0);
  await login(context);
  await page.goto('/time-polls/poll-exact/manage');
  await page.getByText('填答者 · 1 人', { exact: true }).click();
  await expect(page.getByText('2099年12月12日 上午8:00：勉強可以', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/unified-time-poll-mobile.png', fullPage: true });
});
test('requires latest vote counts before date finalization, preserves reasoned choice, creates a unique event and notifies without voter signup', async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto('/time-polls/poll-date/manage');
  await management(page, 'finalize');
  await selectControl(page.getByLabel('定案候選', { exact: true }), 'poll-date-2');
  await page.getByLabel('活動開始（含時區，須在候選日期內）', { exact: true }).fill('2099-12-12T18:00:00+08:00');
  await page.getByLabel('正式報名截止（含時區）', { exact: true }).fill('2099-12-11T18:00:00+08:00');
  await page.getByLabel('操作原因', { exact: true }).fill('場地只剩此時段');
  await login(context, 'bob');
  expect(
    (
      await write(context, '/poll-date/votes', {
        revision: 1,
        choices: [
          { option_id: 'poll-date-1', choice: 'yes' },
          { option_id: 'poll-date-2', choice: 'maybe' },
        ],
      })
    ).status(),
  ).toBe(200);
  await login(context);
  await page.getByRole('checkbox', { name: /已核對場地、票數/ }).check();
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page.getByText('票數已有更新，請重新核對後定案', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '核對最新票數與安排，保留輸入', exact: true }).click();
  await expectControlValue(page.getByLabel('操作原因', { exact: true }), '場地只剩此時段');
  await expect(page.getByRole('checkbox', { name: /已核對場地、票數/ })).not.toBeChecked();
  await page.getByRole('checkbox', { name: /已核對場地、票數/ }).check();
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '查看定案活動並報名', exact: true }).click();
  await expect(page.getByRole('heading', { name: '時間投票 date', exact: true })).toBeVisible();
  await expect(page.locator('.status-strip')).toContainText('1 人已報名');await expect(page.locator('.status-strip')).toContainText('上限 5 人');await expect(page.locator('.side-definitions > div').filter({hasText:'最低成團'})).toContainText('1 人');
  await login(context, 'bob');
  await page.goto('/inbox');
  await expect(page.getByText('時間投票 date 的时间已确定，请查看安排后报名', { exact: true })).toBeVisible();
});
for (const kind of ['create', 'vote', 'manage'] as const)
  test(
    'retains exact ' + kind + ' operation through uncertain delivery, reload and explicit inbox recovery',
    async ({ page, context }) => {
      await login(context, kind === 'vote' ? 'bob' : 'alice');
      await page.goto(
        kind === 'create'
          ? '/time-polls/new'
          : kind === 'manage'
            ? '/time-polls/poll-exact/manage'
            : '/time-polls/poll-exact',
      );
      if (kind === 'create') await definition(page);
      else if (kind === 'vote') await page.getByRole('button', { name: '未填項全選不行', exact: true }).click();
      else await page.getByRole('checkbox', { name: '已核對操作，確認提交。', exact: true }).check();
      const path =
          kind === 'create'
            ? '/time-polls'
            : kind === 'vote'
              ? '/time-polls/poll-exact/votes'
              : '/time-polls/poll-exact/manage',
        keys: string[] = [],
        bodies: string[] = [];
      let fail = true;
      await page.route('**/api/v2' + path, async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        keys.push(route.request().headers()['idempotency-key']!);
        bodies.push(route.request().postData()!);
        const response = await route.fetch();
        if (fail) {
          fail = false;
          await route.fulfill({ response, body: '{' });
        } else await route.fulfill({ response });
      });
      await page
        .getByRole('button', {
          name: kind === 'create' ? '建立時間投票' : kind === 'vote' ? '保存改票' : '提交管理操作',
          exact: true,
        })
        .click();
      await expect(page.getByText('伺服器回覆無法讀取，無法顯示操作結果。 請按「'+(kind==='create'?'確認原投票建立結果':kind==='vote'?'確認原填答結果':'確認原管理操作結果')+'」重試。', { exact: true })).toBeVisible();
      page.on('dialog', (d) => void d.accept());
      await page.reload();
      const retry =
        kind === 'create' ? '確認原投票建立結果' : kind === 'vote' ? '確認原填答結果' : '確認原管理操作結果';
      await expect(page.getByRole('button', { name: retry, exact: true })).toBeVisible();
      expect(keys).toHaveLength(1);
      await page
        .locator('header')
        .getByRole('link', { name: /^收件匣/ })
        .click();
      await page.getByRole('button', { name: '保留操作並離開', exact: true }).click();
      await page
        .getByRole('link', {
          name: kind === 'create' ? '建立時間投票' : kind === 'vote' ? '投票填答' : '投票管理',
          exact: true,
        })
        .click();
      await page.getByRole('button', { name: retry, exact: true }).click();
      if (kind === 'create') await expect(page.getByRole('heading', { name: '不連續日期', exact: true })).toBeVisible();
      else await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(bodies[0]).toBe(bodies[1]);
    },
  );
test('blocks writes when storage is denied, preserves damaged drafts and isolates account scopes', async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto('/time-polls/new');
  await definition(page);
  await denyDraftWrites(page, 'poll-create:');
  let writes = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST') writes++;
  });
  await page.getByRole('button', { name: '建立時間投票', exact: true }).click();
  await expect(page.getByText('無法保存原稿及操作編號，尚未送出。', { exact: true })).toBeVisible();
  expect(writes).toBe(0);
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await damageDraft(page, 'poll-create:', 'DAMAGED_POLL');
  await page.reload();
  await page.getByRole('button', { name: '保全原稿後繼續', exact: true }).click();
  expect((await durableRows(page, 'versions')).map(row => row.raw)).toContain('DAMAGED_POLL');
  await page.getByLabel('投票名稱', { exact: true }).fill('只屬於小青');
  await login(context, 'bob');
  await page.reload();
  await expectControlValue(page.getByLabel('投票名稱', { exact: true }), '');
  await login(context);
  await page.reload();
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expectControlValue(page.getByLabel('投票名稱', { exact: true }), '只屬於小青');
});
test('explicitly closes, extends, cancels with reason and removes while preserving the result history', async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto('/time-polls/poll-exact/manage');
  await page.getByRole('checkbox', { name: '已核對操作，確認提交。', exact: true }).check();
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
  await management(page, 'extend');
  await page.getByLabel('新的投票截止（含時區）', { exact: true }).fill('2099-12-11T00:00:00Z');
  await page.getByRole('checkbox', { name: '已核對操作，確認提交。', exact: true }).check();
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
  await management(page, 'cancel');
  await page.getByRole('checkbox', { name: '已核對操作，確認提交。', exact: true }).check();
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page.getByText('請填寫取消投票原因', { exact: true })).toBeVisible();
  await page.getByLabel('操作原因', { exact: true }).fill('場地取消');
  await page.getByRole('checkbox', { name: '已核對操作，確認提交。', exact: true }).check();
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page.getByText('原因：場地取消', { exact: true })).toBeVisible();
  await management(page, 'remove');
  await page.getByRole('checkbox', { name: /確認移除投票；/ }).check();
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page).toHaveURL('/time-polls');
});
test('creates exact candidates with explicit offsets and duration and confirms switching modes before clearing filled dates', async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto('/time-polls/new');
  await definition(page);
  await selectControl(page.getByLabel('候選模式', { exact: true }), 'exact');
  await page.getByRole('button',{name:'保留原候選',exact:true}).click();
  await expectControlValue(page.getByLabel('候選模式', { exact: true }), 'date');
  await expectControlValue(page.getByLabel('候選日期 1', { exact: true }), '2099-12-20');
  await selectControl(page.getByLabel('候選模式', { exact: true }), 'exact');
  await page.getByRole('button',{name:'清除候選並切換',exact:true}).click();
  await page.getByLabel('候選時間 1', { exact: true }).fill('2099-12-20T18:00:00+08:00');
  await page.getByLabel('候選時間 2', { exact: true }).fill('2099-12-23T18:00:00+08:00');
  await page.getByLabel('預計持續小時', { exact: true }).fill('4');
  await page.getByRole('button', { name: '建立時間投票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '不連續日期', exact: true })).toBeVisible();
  const session = await (await context.request.get('/api/v2/session')).json(),
    p = await (
      await context.request.get('/api/v2' + new URL(page.url()).pathname, {
        headers: { 'X-Account-Scope': session.scope },
      })
    ).json();
  expect(p.duration_hours).toBe(4);
  expect(p.options[0].starts_at).toBe('2099-12-20T10:00:00+00:00');
  expect(p.options[0].ends_at).toBe('2099-12-20T14:00:00+00:00');
});
test('selects non-contiguous calendar dates across months, keeps keyboard state and removes only the selected date at 360px', async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto('/time-polls/new');
  await page.getByLabel('投票名稱', { exact: true }).fill('跨月候選');
  await page.getByLabel('預計地點', { exact: true }).fill('台北');
  await page.getByLabel('投票截止（含時區）', { exact: true }).fill('2099-12-01T00:00:00Z');
  await page.getByLabel('月曆月份', { exact: true }).fill('2099-12');
  await page.getByRole('button', { name: '選擇日期 2099-12-03', exact: true }).click();
  await page.getByRole('button', { name: '選擇日期 2099-12-09', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: '選擇日期 2099-12-09', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '下個月', exact: true }).click();
  await page.getByRole('button', { name: '選擇日期 2100-01-02', exact: true }).click();
  await expect(page.getByText('已選 3 個日期', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '上個月', exact: true }).click();
  await page.getByRole('button', { name: '選擇日期 2099-12-03', exact: true }).click();
  await expectControlValue(page.getByLabel('候選日期 1', { exact: true }), '2099-12-09');
  await expectControlValue(page.getByLabel('候選日期 2', { exact: true }), '2100-01-02');
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/unified-poll-calendar-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '建立時間投票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '跨月候選', exact: true })).toBeVisible();
});
test('recovers an uncertain removal from its owner-only management context after public deletion', async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto('/time-polls/poll-exact/manage');
  await management(page, 'remove');
  await page.getByRole('checkbox', { name: /確認移除投票；/ }).check();
  const keys: string[] = [];
  let fail = true;
  await page.route('**/api/v2/time-polls/poll-exact/manage', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!);
    const response = await route.fetch();
    if (fail) {
      fail = false;
      await route.fulfill({ response, body: '{' });
    } else await route.fulfill({ response });
  });
  await page.getByRole('button', { name: '提交管理操作', exact: true }).click();
  await expect(page.getByText('伺服器回覆無法讀取，無法顯示操作結果。 請按「確認原管理操作結果」重試。', { exact: true })).toBeVisible();
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.getByRole('button', { name: '確認原管理操作結果', exact: true })).toBeVisible();
  expect(keys).toHaveLength(1);
  await page.getByRole('button', { name: '確認原管理操作結果', exact: true }).click();
  await expect(page).toHaveURL('/time-polls');
  expect(keys[0]).toBe(keys[1]);
  const session = await (await context.request.get('/api/v2/session')).json();
  expect(
    (
      await context.request.get('/api/v2/time-polls/poll-exact', { headers: { 'X-Account-Scope': session.scope } })
    ).status(),
  ).toBe(404);
});

test('rejects stale answers from a separate browser, preserves choices and requires explicit review before saving again', async ({ page, context, browser }) => {
  await login(context);
  await page.goto('/time-polls/poll-date');
  const fields = page.locator('fieldset.poll-choice');
  await fields.nth(1).getByRole('radio', { name: '可以', exact: true }).check();
  await fields.nth(2).getByRole('radio', { name: '可以', exact: true }).check();
  const newerContext = await browser.newContext({ baseURL: origin, serviceWorkers: 'block' });
  try {
    await login(newerContext);
    const newer = await newerContext.newPage();
    await newer.goto('/time-polls/poll-date');
    await newer.getByRole('button', { name: '未填項全選不行', exact: true }).click();
    await newer.getByRole('button', { name: '提交填答', exact: true }).click();
    await expect(newer.getByText('已保存。', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '提交填答', exact: true }).click();
    await expect(page.getByText('填答已有更新，請核對最新答案後再提交；原選擇保留', { exact: true })).toBeVisible();
    for (const field of [fields.nth(1), fields.nth(2)]) await expect(field.getByRole('radio', { name: '可以', exact: true })).toBeChecked();
    expect(Object.values((await readPoll(context, 'poll-date')).my_choices)).toEqual(['no', 'no']);
    await expect.poll(async () => {
      const row = (await durableRows(page)).find(row => row.key.includes('poll-vote:'));
      return row ? JSON.parse(row.raw).pending : 'missing';
    }).toBeUndefined();
    await page.getByRole('button', { name: '核對最新候選，保留選擇', exact: true }).click();
    await expect(page.getByText('已讀取最新版，原輸入保留；請重新預覽核對。', { exact: true })).toBeVisible();
    for (const field of [fields.nth(1), fields.nth(2)]) await expect(field.getByRole('radio', { name: '可以', exact: true })).toBeChecked();
    await page.getByRole('button', { name: '保存改票', exact: true }).click();
    await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
    expect(Object.values((await readPoll(context, 'poll-date')).my_choices)).toEqual(['yes', 'yes']);
  } finally { await newerContext.close(); }
});

test('restores a pre-token local draft without losing choices and blocks sending until explicit fresh review', async ({ page, context }) => {
  await login(context);
  await page.goto('/time-polls/poll-date');
  const fields = page.locator('fieldset.poll-choice');
  await fields.nth(1).getByRole('radio', { name: '勉強可以', exact: true }).check();
  await fields.nth(2).getByRole('radio', { name: '不行', exact: true }).check();
  await expect.poll(async () => {
    const row = (await durableRows(page)).find(row => row.key.includes('poll-vote:'));
    return row ? JSON.parse(row.raw).value.choices : null;
  }).toEqual({ 'poll-date-1': 'maybe', 'poll-date-2': 'no' });
  const row = (await durableRows(page)).find(row => row.key.includes('poll-vote:'))!;
  const old = JSON.parse(row.raw); delete old.value.ballot_token;
  await damageDraft(page, 'poll-vote:', JSON.stringify(old));
  page.on('dialog', d => void d.accept());
  await page.reload();
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expect(fields.nth(1).getByRole('radio', { name: '勉強可以', exact: true })).toBeChecked();
  await expect(fields.nth(2).getByRole('radio', { name: '不行', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: '提交填答', exact: true })).toBeDisabled();
  await expect(page.getByText('填答或投票安排已變更，請核對最新版；原選擇保留。', { exact: true })).toBeVisible();
  expect((await readPoll(context, 'poll-date')).has_voted).toBe(false);
  await page.getByRole('button', { name: '核對最新候選，保留選擇', exact: true }).click();
  await page.getByRole('button', { name: '提交填答', exact: true }).click();
  await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
  expect((await readPoll(context, 'poll-date')).my_choices).toEqual({ 'poll-date-1': 'maybe', 'poll-date-2': 'no' });
});

for (const width of [789, 622, 390, 320]) test(`poll list keeps one browse navigation and full-width rows at ${width}px`, async ({page, context}) => {
  await login(context); await page.setViewportSize({width, height:925});
  let writes=0; page.on('request', request=>{if(['POST','PUT','PATCH','DELETE'].includes(request.method()))writes++;});
  await page.goto('/time-polls');
  const list=page.getByRole('region',{name:'時間投票列表',exact:true});
  await expect(list.locator('.time-poll-row').first()).toBeVisible();
  await expect(page.getByRole('navigation',{name:'活動篩選',exact:true})).toHaveCount(1);
  await expect(page.getByLabel('投票範圍',{exact:true})).toBeVisible();
  await expect(page.locator('.event-grid')).toHaveCount(0);
  await expect(list).not.toContainText('Asia/');
  const geometry=await page.evaluate(()=>{
    const header=document.querySelector('.polls-page > .page-header')!.getBoundingClientRect();
    const title=document.querySelector('.polls-page > .page-header .page-header-title')!.getBoundingClientRect();
    const actions=document.querySelector('.polls-page > .page-header .page-header-actions')!.getBoundingClientRect();
    const toolbar=document.querySelector('.polls-page > .list-toolbar')!.getBoundingClientRect();
    const list=document.querySelector('.time-poll-list')!.getBoundingClientRect();
    const row=document.querySelector('.time-poll-row')!.getBoundingClientRect();
    const tabs=document.querySelector<HTMLElement>('.activity-browse-tabs .yj-tabs-list')!;
    const frame=tabs.getBoundingClientRect(),selected=tabs.querySelector('[aria-current="page"]')!.getBoundingClientRect();
    const tabTops=Array.from(tabs.querySelectorAll('a.tab'),tab=>tab.getBoundingClientRect().top);
    return {tabsOverflow:tabs.scrollWidth>tabs.clientWidth,tabsScroll:getComputedStyle(tabs).overflowX,selectedVisible:selected.left>=frame.left-1&&selected.right<=frame.right+1,tabRows:Math.max(...tabTops)-Math.min(...tabTops),header:header.toJSON(),headerHeight:header.height,headerContentHeight:Math.max(title.bottom,actions.bottom)-Math.min(title.top,actions.top),title:title.toJSON(),actions:actions.toJSON(),left:Math.abs(header.left-list.left),width:Math.abs(header.width-list.width),row:Math.abs(row.width-list.width),gap:list.top-toolbar.bottom,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  // The fifth participation tab intentionally uses one horizontally scrollable row.
  if(geometry.tabsOverflow)expect(geometry.tabsScroll).toBe('auto');expect(geometry.selectedVisible).toBe(true);expect(geometry.tabRows).toBeLessThanOrEqual(1);
  // Keep the title and create action on one row, aligned to the page edges.
  expect(geometry.actions.height).toBeGreaterThanOrEqual(width<=768?44:36);expect(Math.abs(geometry.headerHeight-geometry.headerContentHeight)).toBeLessThanOrEqual(1);
  expect(geometry.actions.left).toBeGreaterThanOrEqual(geometry.title.right);
  expect(Math.min(geometry.title.bottom,geometry.actions.bottom)).toBeGreaterThan(Math.max(geometry.title.top,geometry.actions.top));
  expect(Math.abs(geometry.title.left-geometry.header.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.actions.right-geometry.header.right)).toBeLessThanOrEqual(1);
  expect(geometry.left).toBeLessThanOrEqual(1);expect(geometry.width).toBeLessThanOrEqual(1);expect(geometry.row).toBeLessThanOrEqual(2);expect(geometry.gap).toBeGreaterThanOrEqual(16);expect(geometry.overflow).toBe(false);
  await page.screenshot({path:`artifacts/private/poll-layout-20261125/polls-${width}.png`,fullPage:true});
  await chooseOption(page,'投票範圍',{label:'往期投票'});await expect(page).toHaveURL('/time-polls?period=history');
  await expect(page.getByRole('link',{name:'時間投票',exact:true})).toHaveAttribute('aria-current', 'page');expect(writes).toBe(0);
});

for (const width of [1440,789,390]) test(`poll detail and management retain usable layouts at ${width}px`,async({page,context})=>{
  await login(context,'bob');await page.setViewportSize({width,height:925});await page.goto('/time-polls/poll-exact');
  await expect(page.getByRole('heading',{name:'我的填答',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'投票安排',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'未填項全選可以',exact:true})).toBeVisible();
  await expect(page.locator('.poll-ballot-fields')).not.toHaveCSS('border-top-style','groove');
  const ballots=await page.locator('.poll-choice').evaluateAll(rows=>rows.map(row=>{
    const box=row.getBoundingClientRect();const labels=[...row.querySelectorAll('.poll-answers label')].map(el=>el.getBoundingClientRect());
    return {right:box.right,labels:labels.every(rect=>rect.height>=44&&rect.left>=box.left&&rect.right<=box.right),overflow:row.scrollWidth>row.clientWidth};
  }));expect(ballots.length).toBeGreaterThan(0);for(const box of ballots){expect(box.right).toBeLessThanOrEqual(width);expect(box.labels).toBe(true);expect(box.overflow).toBe(false);}
  await page.screenshot({path:`artifacts/private/poll-detail-20261125/ballot-${width}.png`,fullPage:true});
  if(width===390){
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    const submit=await page.getByRole('button',{name:'保存改票',exact:true}).boundingBox();
    const dock=await page.getByRole('navigation',{name:'手機主要導覽',exact:true}).boundingBox();
    expect(submit!.y+submit!.height).toBeLessThanOrEqual(dock!.y);
    await page.screenshot({path:'artifacts/private/poll-detail-20261125/ballot-submit-390.png'});
  }
  await login(context);await page.goto('/time-polls/poll-exact/manage');await management(page,'finalize');
  await expect(page.getByLabel('定案候選',{exact:true})).toBeVisible();await expect(page.getByLabel('正式報名截止（含時區）',{exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'投票統計',exact:true})).toBeVisible();
  if(width===390){await page.getByLabel('外觀設定',{exact:true}).click();await chooseOption(page,'快速明暗模式','dark');await page.keyboard.press('Escape');}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`artifacts/private/poll-detail-20261125/manager-${width}.png`,fullPage:true});
  const creation=await context.newPage();
  try {
    await creation.setViewportSize({width,height:925});await creation.goto('/time-polls/new');
    await expect(creation.getByLabel('投票名稱',{exact:true})).toBeVisible();
    expect(await creation.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await creation.screenshot({path:`artifacts/private/poll-detail-20261125/create-${width}.png`,fullPage:true});
  } finally {await creation.close();}
});
