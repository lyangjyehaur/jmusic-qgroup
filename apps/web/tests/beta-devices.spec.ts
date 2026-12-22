import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
const path = '/beta/me/devices';
async function login(context: BrowserContext, user: 'alice' | 'bob') {
  await context.addCookies([{name:'kanban_session', value:'fixture-'+user, url:origin, httpOnly:true, sameSite:'Lax'}]);
}
const issue = (page: Page) => page.getByRole('button', {name:'產生限時連結'});
const field = (page: Page) => page.getByRole('textbox', {name:'裝置連結（可手動複製）'});
async function consent(page: Page) {
  await page.getByRole('button', {name:'連接另一臺裝置'}).click();
  await expect(issue(page)).toBeDisabled();
  await page.getByRole('checkbox', {name:'只授權自己的另一臺裝置'}).click();
  await expect(issue(page)).toBeEnabled();
}

test('device management requires a member and returns to the original personal entry', async ({page,context}) => {
  await page.goto(path);
  await expect(page.locator('main').getByRole('link',{name:'前往登入'})).toHaveAttribute('href','/beta/login?returnTo=%2Fbeta%2Fme%2Fdevices');
  await expect(page.getByText('目前裝置',{exact:true})).toHaveCount(0);
  await login(context,'alice');
  await page.goto('/beta/me');
  const link = page.locator('main').getByRole('link',{name:'登入裝置',exact:true});
  await link.click();
  await expect(page).toHaveURL(path);
  await expect(page.getByText('目前裝置',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/撤銷其他裝置/})).toHaveCount(0);
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page).toHaveURL('/beta/me');
  await expect(link).toBeFocused();
});

test('device links require consent and stay hidden on reload, another grant needs explicit revocation', async ({page,context,browser}) => {
  await login(context,'alice');
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.goto(path);
  await consent(page);
  await issue(page).click();
  await expect(field(page)).toBeVisible();
  const value = await field(page).inputValue();
  expect(new URL(value).pathname).toBe('/me/devices/accept');
  expect(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.reload();
  const saved = page.getByRole('button',{name:'查看限時連結'});
  await expect(saved).toBeVisible();
  await expect(field(page)).toHaveCount(0);
  await saved.click();
  await expect(field(page)).toHaveValue(value);

  const target = await browser.newContext({baseURL:origin});
  try {
    await login(target,'bob');
    const other = await target.newPage();
    await other.goto(value);
    await other.getByRole('checkbox',{name:'這是我的帳號，確認授權目前裝置'}).check();
    await other.getByRole('button',{name:'確認接受授權'}).click();
    await expect(other.getByRole('link',{name:'前往帳號切換'})).toBeVisible();
    await page.reload();
    const revoke = page.getByRole('button',{name:'撤銷其他裝置 1',exact:true});
    await revoke.click();
    await page.getByRole('button',{name:'保留授權'}).click();
    await expect(revoke).toBeFocused();
    await revoke.click();
    await page.getByRole('dialog').getByRole('button',{name:'確認撤銷'}).click();
    await expect(revoke).toHaveCount(0);
    await expect(page.getByText('目前裝置',{exact:true})).toBeVisible();
    await expect(page.getByText('撤銷裝置授權',{exact:true})).toBeVisible();
    expect((await (await target.request.get('/api/v2/session')).json()).nickname).toBe('小白');
  } finally { await target.close(); }
});

test('lost device link reply blocks a second issue until unused links are revoked', async ({page,context}) => {
  await login(context,'alice');
  let attempts = 0;
  await page.route('**/api/v2/me/devices/link', async route => {
    attempts++;
    await route.fetch();
    await route.abort('failed');
  });
  await page.goto(path);
  await consent(page);
  await issue(page).click();
  await expect(page.getByText('上次未能顯示裝置連結。請先撤銷未使用連結，再重新產生。',{exact:true})).toBeVisible();
  await page.reload();
  await page.getByRole('button',{name:'管理未使用連結'}).click();
  await expect(issue(page)).toHaveCount(0);
  await page.getByRole('button',{name:'撤銷未使用連結',exact:true}).click();
  await expect(issue(page)).toBeDisabled();
  expect(attempts).toBe(1);
});
