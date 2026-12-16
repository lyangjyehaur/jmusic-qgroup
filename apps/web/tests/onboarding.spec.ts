import { test, expect } from './fixtures';
import { durableRows } from './draft-helpers';
import { chooseOption, expectControlValue, toggleMusicTerm } from './kimi-controls';
import type { BrowserContext, Page } from '@playwright/test';
const baseURL = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: baseURL, httpOnly: true, sameSite: 'Lax' }]);
}
async function basics(page: Page) {
  await page.getByRole('button', { name: '首次填寫成分', exact: true }).click();
  await expect(page.getByRole('heading', { name: '基本資料', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
  await expect(page.getByRole('heading', { name: '選擇領域', exact: true })).toBeVisible();
}
test('new users can leave optional details empty, save both music steps and return to the original activity', async ({ page, context }) => {
  await login(context); await page.goto('/welcome?returnTo=%2Factivities%2Flisten%23participants'); await basics(page);
  await page.getByRole('button', { name: 'J-POP', exact: true }).click();
  await page.getByRole('button', { name: '保存並選擇細分', exact: true }).click();
  await expect(page.getByRole('heading', { name: '選擇細分', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Aimer', exact: true }).click(); await chooseOption(page, 'Aimer喜歡程度', '4');
  await page.getByRole('button', { name: '保存基礎成分', exact: true }).click();
  await expect(page.getByRole('heading', { name: '基礎完成', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '完成並返回', exact: true }).click(); await expect(page).toHaveURL(/\/activities\/listen#participants$/);
  await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0);
  const viewer = await (await context.request.get('/api/v2/session')).json();
  const state = await (await context.request.get('/api/v2/me/onboarding', { headers: { 'X-Account-Scope': viewer.scope } })).json();
  expect(state.status).toBe('completed'); expect(state.fields.gender).toBe(''); expect(state.contact.contactQQ).toBe('');
  expect(state.profile.selections).toEqual([{ entryId: 'main-0', level: 3 }, { entryId: 'sub-2', level: 4 }]);
});
test('custom terms are added inline without losing choices and input survives a refresh at the same step', async ({ page, context }) => {
  await login(context); await page.goto('/welcome'); await basics(page);
  await page.getByRole('button', { name: 'J-POP', exact: true }).click(); await page.getByRole('button', { name: '保存並選擇細分', exact: true }).click();
  await page.getByLabel('搜尋細分', { exact: true }).fill('本機自建樂隊'); await page.getByRole('button', { name: '新增細分', exact: true }).click();
  await expect(page.getByLabel('新細分名稱', { exact: true })).toHaveValue('本機自建樂隊');
  await page.getByRole('button', { name: '新增並選取', exact: true }).click();
  await expect(page.getByRole('button', { name: '本機自建樂隊', exact: true })).toHaveAttribute('aria-pressed', 'true');
  page.on('dialog', dialog => void dialog.accept()); await page.reload();
  await expect(page.getByRole('heading', { name: '選擇細分', exact: true })).toBeVisible(); await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expect(page.getByRole('button', { name: '本機自建樂隊', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '保存基礎成分', exact: true }).click(); await expect(page.getByText('已保存 2 項成分。', { exact: true })).toBeVisible();
});
test('chosen terms remain editable during search and keyboard focus follows selection at both widths', async ({ page, context }) => {
  await login(context); await page.goto('/welcome'); await basics(page);
  let writes = 0; page.on('request', request => { if (request.method() === 'PUT' && request.url().endsWith('/me/music')) writes++; });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const term = page.getByRole('button', { name: 'J-POP', exact: true });
    await term.focus(); await page.keyboard.press('Enter');
    await expect(term).toHaveAttribute('aria-pressed', 'true'); await expect(term).toBeFocused();
    await page.getByLabel('搜尋領域', { exact: true }).fill('沒有符合的詞條');
    await expect(term).toBeVisible(); await chooseOption(page, 'J-POP喜歡程度', '4');
    await page.getByLabel('搜尋領域', { exact: true }).fill('');
    await term.focus(); await page.keyboard.press('Enter');
    await expect(term).toHaveAttribute('aria-pressed', 'false'); await expect(term).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(writes).toBe(0);
});
test('lost basics responses remain on the step and retry the original operation after reload', async ({ page, context }) => {
  await login(context); await page.goto('/welcome'); await page.getByRole('button', { name: '首次填寫成分', exact: true }).click();
  const keys: string[] = []; let failed = false;
  await page.route('**/api/v2/me/onboarding', async route => {
    if (route.request().method() !== 'POST' || route.request().postDataJSON().command !== 'basics') return route.continue();
    keys.push(route.request().headers()['idempotency-key']!); const response = await route.fetch();
    if (!failed) { failed = true; await route.fulfill({ response, body: '{' }); } else await route.fulfill({ response });
  });
  await page.getByLabel('聯絡 QQ（選填）', { exact: true }).fill('345678');
  await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
  await expect(page.getByText('伺服器回覆無法讀取，無法顯示操作結果。 請按「確認原操作結果」重試。', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '基本資料', exact: true })).toBeVisible();
  const inbox = await context.newPage(); await inbox.goto('/inbox');
  await expect(inbox.getByRole('link', { name: '成分引導', exact: true })).toHaveAttribute('href', '/welcome'); await inbox.close();
  page.on('dialog', dialog => void dialog.accept()); await page.reload(); await page.getByRole('button', { name: '確認原操作結果', exact: true }).click();
  await expect(page.getByRole('heading', { name: '選擇領域', exact: true })).toBeVisible(); expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]);
});
test('skip and dismissal hide activity reminders while a new account still gets its own reminder', async ({ page, context }) => {
  await login(context); await page.goto('/activities');
  const reminder = page.getByRole('complementary', { name: '成分填寫提醒' }); await expect(reminder).toBeVisible();
  await reminder.getByRole('button', { name: '不再提醒', exact: true }).click(); await expect(reminder).toHaveCount(0); await page.reload(); await expect(reminder).toHaveCount(0);
  await page.goto('/welcome'); await page.getByRole('button', { name: '略過設定', exact: true }).click(); await expect(page).toHaveURL(/\/activities$/); await expect(reminder).toHaveCount(0);
  await context.clearCookies(); await login(context, 'bob'); await page.reload(); await expect(reminder).toBeVisible();
});
test('saved terms hide reminders while an unfinished wizard still resumes its next step', async ({ page, context }) => {
  await login(context); await page.goto('/welcome'); await basics(page);
  const other = await context.newPage(); await other.goto('/activities');
  await expect(other.getByRole('complementary', { name: '成分填寫提醒' })).toBeVisible();
  await page.getByRole('button', { name: 'J-POP', exact: true }).click();
  await page.getByRole('button', { name: '保存並選擇細分', exact: true }).click();
  await expect(page.getByRole('heading', { name: '選擇細分', exact: true })).toBeVisible();
  await expect(other.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0); await other.close();
  const viewer = await (await context.request.get('/api/v2/session')).json();
  const state = await (await context.request.get('/api/v2/me/onboarding', { headers: { 'X-Account-Scope': viewer.scope } })).json();
  expect(state).toMatchObject({ status: 'in_progress', step: 'sub', profile: { selections: [{ entryId: 'main-0', level: 3 }] } });
  for (const path of ['/activities', '/activities/listen']) {
    await page.goto(path); await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0);
  }
  await page.goto('/welcome'); await expect(page.getByRole('heading', { name: '選擇細分', exact: true })).toBeVisible();
});
test('saving in the normal editor clears cached reminders on this tab and another activity tab', async ({ page, context }) => {
  await login(context); await page.goto('/welcome'); await basics(page); await page.goto('/activities');
  const reminder = page.getByRole('complementary', { name: '成分填寫提醒' }); await expect(reminder).toBeVisible();
  const other = await context.newPage(); await other.goto('/activities/listen');
  await expect(other.getByRole('complementary', { name: '成分填寫提醒' })).toBeVisible();
  await page.locator('a[href="/music"]').first().click();
  await page.getByRole('link', { name: /^我的成分/ }).first().click();
  await toggleMusicTerm(page, 'Aimer');
  await page.getByRole('button', { name: '保存我的成分', exact: true }).click();
  await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
  await expect(other.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0);
  await page.locator('a[href="/activities"]').first().click();
  await expect(reminder).toHaveCount(0); await page.reload(); await expect(reminder).toHaveCount(0);
  await other.close();
});
test('reminder actions and errors fit mobile and desktop layouts', async ({ page, context }) => {
  await login(context); await page.goto('/activities');
  const reminder = page.getByRole('complementary', { name: '成分填寫提醒' }); await expect(reminder).toBeVisible();
  await page.route('**/api/v2/me/onboarding', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, contentType: 'application/json', json: { code: 'UNAVAILABLE', message: '暫時無法保存提醒設定，請重試。' } }) : route.continue());
  await reminder.getByRole('button', { name: '稍後提醒', exact: true }).click();
  await expect(reminder.getByRole('alert')).toBeVisible();
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await reminder.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return [...element.querySelectorAll('a,button,[role="alert"]')].every(child => {
        const box = child.getBoundingClientRect(); return box.left >= bounds.left && box.right <= bounds.right && child.scrollWidth <= child.clientWidth && (child.getAttribute('role') === 'alert' || box.height >= 40);
      });
    })).toBe(true);
  }
  await reminder.getByRole('link', { name: '開始填寫成分', exact: true }).focus();
  await expect(reminder.getByRole('link', { name: '開始填寫成分', exact: true })).toBeFocused();
});
test('existing saved music skips initial steps and the optional anime step works without enabling sharing', async ({ page, context }) => {
  await login(context);
  const viewer = await (await context.request.get('/api/v2/session')).json();
  const created = await context.request.post('/api/v2/anime', { headers: { Origin: baseURL, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf, 'Idempotency-Key': crypto.randomUUID() }, data: { command: 'manual', title: '本機番劇', originalTitle: '', aliases: [], airDate: '', format: 'TV', episodes: 12 } }); expect(created.ok()).toBe(true); await page.goto('/welcome'); await basics(page);
  await page.getByRole('button', { name: '略過領域，選擇細分', exact: true }).click(); await page.getByRole('button', { name: 'Aimer', exact: true }).click();
  await page.getByRole('button', { name: '保存基礎成分', exact: true }).click(); await page.getByRole('button', { name: '完成並返回', exact: true }).click(); await expect(page).toHaveURL(/\/activities$/);
  await page.goto('/welcome'); await expect(page.getByRole('heading', { name: '基礎完成', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '繼續填番劇（選填）', exact: true }).click();
  await expect(page.getByRole('heading', { name: '番劇記錄', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: '向登入會員分享觀看與會唱標記，並參與番劇匹配', exact: true })).not.toBeChecked();
  await chooseOption(page, '本機番劇觀看狀態', 'watching');
  await expect(page.getByLabel('本機番劇喜歡程度', { exact: true })).toBeEnabled();
  await chooseOption(page, '本機番劇喜歡程度', '3');
  await expect(page.getByRole('button', { name: '完成並返回', exact: true })).toBeEnabled();
  const anime = await (await context.request.get('/api/v2/me/anime', { headers: { 'X-Account-Scope': viewer.scope } })).json(); expect(anime.shared).toBe(false); expect(anime.preferences[0]).toMatchObject({ status: 'watching', liking: 3 });
  await page.getByRole('button', { name: '完成並返回', exact: true }).click(); await expect(page).toHaveURL(/\/activities$/);
});
test('optional gender remains private and the mobile wizard stays within the viewport', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 360, height: 800 }); await page.goto('/welcome');
  await page.getByRole('button', { name: '首次填寫成分', exact: true }).click(); await chooseOption(page, '性別（選填）', 'female');
  await expect(page.getByLabel('自訂性別', { exact: true })).toHaveCount(0); await expectControlValue(page.getByLabel('成分稱呼', { exact: true }), '小青');
  await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click(); await expect(page.getByRole('heading', { name: '選擇領域', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/onboarding-synthetic-mobile.png', fullPage: true });
});

test('snoozing preserves unsaved choices and basic edits at the original step', async ({ page, context }) => {
  await login(context); await page.goto('/welcome?returnTo=' + encodeURIComponent('/activities/listen?invite=keep#roster')); await basics(page);
  await page.getByRole('button', { name: 'J-POP', exact: true }).click();
  await page.getByRole('button', { name: '上一步', exact: true }).click(); await page.getByLabel('成分稱呼', { exact: true }).fill('暫存稱呼');
  await page.getByRole('button', { name: '稍後填寫，返回原頁面', exact: true }).click(); await expect(page).toHaveURL(/listen\?invite=keep#roster$/);
  await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0);
  await page.goto('/welcome'); await expect(page.getByLabel('成分稱呼', { exact: true })).toHaveValue('暫存稱呼');
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
  await expect(page.getByRole('button', { name: 'J-POP', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '保存並選擇細分', exact: true }).click(); await page.getByRole('button', { name: '略過細分，完成基礎設定', exact: true }).click();
  await page.getByRole('button', { name: '完成並返回', exact: true }).click(); await expect(page).toHaveURL(/listen\?invite=keep#roster$/);
});
test('an unfinished custom term restores its name and category after refresh', async ({ page, context }) => {
  await login(context); await page.goto('/welcome'); await basics(page);
  await page.getByRole('button', { name: '略過領域，選擇細分', exact: true }).click(); await page.getByRole('button', { name: '新增細分', exact: true }).click();
  await page.getByLabel('新細分名稱', { exact: true }).fill('未送出的新名稱'); page.on('dialog', d => void d.accept());
  await expect(page.getByText('正在保存本機原稿…', { exact: true })).toHaveCount(0); await page.reload();
  await expect(page.getByLabel('新細分名稱', { exact: true })).toHaveValue('未送出的新名稱');
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click(); await page.getByRole('button', { name: '新增並選取', exact: true }).click();
  await expect(page.getByRole('button', { name: '未送出的新名稱', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
test('music erasure removes this account onboarding drafts and preserves another account drafts', async ({ page, context }) => {
  await login(context); await page.goto('/welcome'); await basics(page); await page.getByRole('button', { name: 'J-POP', exact: true }).click();
  page.on('dialog', d => void d.accept()); await page.goto('/activities');
  await context.clearCookies(); await login(context, 'bob'); await page.goto('/welcome'); await basics(page); await page.getByRole('button', { name: 'J-POP', exact: true }).click();
  await page.goto('/me/privacy'); await page.getByRole('radio', { name: '只刪除成分', exact: true }).check(); await page.getByRole('checkbox', { name: '我已確認範圍，瞭解此操作無法復原', exact: true }).check();
  await page.getByRole('button', { name: '確認刪除成分', exact: true }).click(); await expect(page.getByRole('heading', { name: '成分已刪除', exact: true })).toBeVisible();
  expect((await durableRows(page)).filter(row => row.key.includes('music:welcome:'))).toHaveLength(1);
  await page.goto('/welcome'); await expect(page.getByRole('button', { name: '首次填寫成分', exact: true })).toBeEnabled();
});
test('canonical recovery returns to the welcome context after OAuth removes its query', async ({ page, context }) => {
  await login(context); await page.goto('/welcome?returnTo=' + encodeURIComponent('/activities/listen?invite=recover#roster'));
  await page.getByRole('link', { name: '找回舊成分', exact: true }).click(); await expect(page).toHaveURL(/\/me\/music\/recover\?/);
  await page.goto('/me/music/recover'); await page.getByRole('link', { name: '返回成分引導', exact: true }).click();
  await expect(page).toHaveURL(/returnTo=%2Factivities%2Flisten%3Finvite%3Drecover%23roster$/);
});

test('recovering old music resumes the existing profile without restoring a stale blank welcome draft', async ({ page, context }) => {
  await login(context, 'bob'); await page.goto('/welcome?returnTo=' + encodeURIComponent('/activities/listen?invite=claimed#roster'));
  await page.getByRole('link', { name: '找回舊成分', exact: true }).click();
  await page.getByLabel('舊 QQ', { exact: true }).fill('10001'); await page.getByLabel('原口令', { exact: true }).fill('123456');
  await page.getByRole('checkbox', { name: '確認以舊資料驗證取回權利，並將原成分關聯至完成 QQ 授權的帳號', exact: true }).check();
  await page.getByRole('button', { name: '驗證原口令', exact: true }).click();
  await page.getByRole('checkbox', { name: /我已閱讀並同意/ }).check(); await page.getByRole('button', { name: '前往 QQ 授權找回', exact: true }).click();
  await page.getByRole('button', { name: '確認綁定', exact: true }).click();
  await page.getByRole('checkbox', { name: '確認這是我的原成分，關聯至目前帳號', exact: true }).check();
  await page.getByRole('button', { name: '確認關聯原成分', exact: true }).click();
  await page.getByRole('link', { name: '繼續成分引導', exact: true }).click();
  await expect(page.getByRole('button', { name: '恢復本機原稿', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '首次填寫成分', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '基礎完成', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '完成並返回', exact: true }).click(); await expect(page).toHaveURL(/listen\?invite=claimed#roster$/);
});

test('a guest logging in from welcome retains the embedded activity query and hash', async ({ page }) => {
  const task = '/activities/listen?invite=guest-welcome#roster';
  await page.goto('/welcome?returnTo=' + encodeURIComponent(task)); await page.getByRole('link', { name: '登入', exact: true }).click();
  await page.getByRole('checkbox').check(); await page.getByRole('button', { name: '前往 QQ 登入', exact: true }).click();
  await page.getByRole('button', { name: '確認登入', exact: true }).click();
  await expect(page.getByRole('heading', { name: '確認成分', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '略過設定', exact: true }).click(); await expect(page).toHaveURL(baseURL + task);
});
