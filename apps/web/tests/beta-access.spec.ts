import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
async function login(context: BrowserContext, user: string) {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function noOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
}

test('beta login completes QQ auth via /beta/auth/confirm and returns to Beta', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/beta/activities');
  await page.getByRole('button', { name: '已報名', exact: true }).click();
  await page.getByRole('link', { name: '登入查看已報名活動' }).click();
  await expect(page).toHaveURL(/\/beta\/login\?returnTo=%2Fbeta%2Factivities/);
  await expect(page.locator('.beta-app')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);

  const start = page.getByRole('button', { name: '前往 QQ 登入', exact: true });
  await expect(start).toBeDisabled();
  await page.getByRole('checkbox').check();
  await expect(start).toBeEnabled();
  await start.click();

  // Backend callback redirects to /auth/confirm; Beta hands off smoothly to /beta/auth/confirm.
  await expect(page).toHaveURL(/\/beta\/auth\/confirm$/);
  await expect(page.locator('.beta-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: '確認 QQ 授權' })).toBeVisible();
  expect(await noOverflow(page)).toBe(true);

  await page.getByRole('button', { name: '確認登入', exact: true }).click();
  await expect(page).toHaveURL(/\/beta\/welcome\?returnTo=%2Fbeta%2Factivities/);
});

test('beta blacklist gate renders Beta UI on /beta and preserves legacy UI on /activities', async ({ page, context }) => {
  await login(context, 'alice');
  await page.route('**/api/v2/session', async route => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({ response, json: { ...data, blocked: true } });
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/beta/activities');
  await expect(page.locator('.beta-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: '帳號已被拉黑' })).toBeVisible();
  await expect(page.getByRole('button', { name: '重新確認狀態' })).toBeVisible();
  await expect(page.getByRole('button', { name: '登出' })).toBeVisible();
  expect(await noOverflow(page)).toBe(true);

  await page.goto('/activities');
  await expect(page.locator('.beta-app')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '帳號已被拉黑' })).toBeVisible();
});

test('beta group access gate links to /beta/login and allows /beta/login recovery', async ({ page }) => {
  await page.route('**/api/v2/session', async route => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: { ...data, groupAccess: { mode: 'enforce', allowed: false, state: 'login_required' } },
    });
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/beta/activities');
  await expect(page.locator('.beta-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: '請先登入 QQ' })).toBeVisible();
  const qqLogin = page.getByRole('link', { name: 'QQ 登入', exact: true });
  await expect(qqLogin).toHaveAttribute('href', '/beta/login?returnTo=%2Fbeta%2Factivities');
  expect(await noOverflow(page)).toBe(true);

  await qqLogin.click();
  await expect(page).toHaveURL(/\/beta\/login\?returnTo=%2Fbeta%2Factivities$/);
  await expect(page.getByRole('heading', { name: '登入' })).toBeVisible();
});

test('beta music access gate renders inside BetaShell on /beta/activities', async ({ page }) => {
  await page.route('**/api/v2/session', async route => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: { ...data, musicAccess: { enabled: true, revision: 1, ready: false } },
    });
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/beta/activities');
  await expect(page.locator('.beta-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: '先填寫成分' })).toBeVisible();
  await expect(page.getByRole('link', { name: '登入並填寫成分' })).toHaveAttribute('href', /^\/beta\/login\?returnTo=/);
  expect(await noOverflow(page)).toBe(true);
});

test('beta register shows disabled state and switches cleanly to /beta/login', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/beta/register?returnTo=%2Fbeta%2Factivities');
  await expect(page.locator('.beta-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: '名稱註冊' })).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await page.getByRole('link', { name: '使用 QQ 登入' }).click();
  await expect(page).toHaveURL(/\/beta\/login\?returnTo=%2Fbeta%2Factivities$/);
});

test('beta group restriction supports pending recheck, qq bind, desktop and dark mode without overflow', async ({ page, context }) => {
  await login(context, 'alice');
  let state: 'pending' | 'qq_required' = 'pending';
  await page.route('**/api/v2/session', async route => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: { ...data, groupAccess: { mode: 'enforce', allowed: false, state } },
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/beta/activities');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(page.locator('.beta-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: '群組資格尚未確認', exact: true })).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await page.getByRole('button', { name: '重新核對資格', exact: true }).click();
  await expect(page.getByText('已重新核對，群組資格仍未確認。')).toBeVisible();

  state = 'qq_required';
  await page.setViewportSize({ width: 320, height: 680 });
  await page.reload();
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(page.getByRole('heading', { name: '請綁定群內的 QQ 帳號', exact: true })).toBeVisible();
  const bind = page.getByRole('link', { name: '綁定 QQ', exact: true });
  await expect(bind).toHaveAttribute('href', '/beta/login?returnTo=%2Fbeta%2Factivities&mode=bind');
  expect(await noOverflow(page)).toBe(true);
});

test('beta auth confirm allows cancelling login back to returnTo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/beta/login?returnTo=%2Fbeta%2Factivities');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: '前往 QQ 登入', exact: true }).click();
  await expect(page).toHaveURL(/\/beta\/auth\/confirm$/);
  await expect(page.getByRole('heading', { name: '確認 QQ 授權' })).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await page.getByRole('button', { name: '取消並返回', exact: true }).click();
  await expect(page).toHaveURL(/\/beta\/activities$/);
});

test('beta blacklist can be lifted in place and logout preserves query and hash',async({page,context})=>{
  await login(context,'alice');let blocked=true;
  await page.route('**/api/v2/session',async route=>{
    const response=await route.fetch(),data=await response.json();await route.fulfill({response,json:{...data,blocked:data.authenticated&&blocked}});
  });
  const destination='/beta/activities?tab=mine&q=music#guide';
  await page.goto(destination);await expect(page.getByRole('heading',{name:'帳號已被拉黑',exact:true})).toBeVisible();
  blocked=false;await page.getByRole('button',{name:'重新確認狀態',exact:true}).click();
  await expect(page.getByRole('button',{name:'已報名',exact:true})).toBeVisible();
  await expect(page.getByRole('searchbox',{name:'搜尋活動或地點',exact:true})).toBeFocused();
  expect(new URL(page.url()).pathname+new URL(page.url()).search+new URL(page.url()).hash).toBe(destination);
  blocked=true;await page.evaluate(()=>window.dispatchEvent(new CustomEvent('qgroup:panel-blocked',{detail:{code:'ACCOUNT_BLOCKED',status:403}})));
  await page.getByRole('button',{name:'登出',exact:true}).click();
  await expect(page).toHaveURL(/\/beta\/login\?/);expect(new URL(page.url()).searchParams.get('returnTo')).toBe(destination);
});

test('beta group gate recovers after a failed check and ignores old account responses',async({page,context})=>{
  await login(context,'alice');let state='pending',failure=false;
  await page.route('**/api/v2/session',async route=>{
    if(failure)return route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'核對服務暫時失敗'}});
    const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),groupAccess:{mode:'enforce',state,allowed:state==='allowed'}}});
  });
  await page.goto('/beta/activities?tab=past&q=music#guide');
  await expect(page.getByRole('heading',{name:'群組資格尚未確認',exact:true})).toBeVisible();
  failure=true;await page.getByRole('button',{name:'重新核對資格',exact:true}).click();
  await expect(page.getByText('核對服務暫時失敗',{exact:true})).toBeVisible();
  failure=false;state='allowed';await page.getByRole('button',{name:'重新核對資格',exact:true}).click();
  await expect(page.getByRole('button',{name:'往期',exact:true})).toBeVisible();
  expect(new URL(page.url()).search+new URL(page.url()).hash).toBe('?tab=past&q=music#guide');
  await page.evaluate(()=>{for(const code of ['GROUP_ACCESS_REQUIRED','ACCOUNT_BLOCKED'])window.dispatchEvent(new CustomEvent('qgroup:panel-blocked',{detail:{code,status:403,scope:'previous-account'}}));});
  await expect(page.getByRole('button',{name:'往期',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'帳號已被拉黑',exact:true})).toHaveCount(0);
});
