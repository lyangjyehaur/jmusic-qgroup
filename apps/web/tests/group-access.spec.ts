import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const states = [
  ['login_required', '請先登入 QQ', 'QQ 登入'],
  ['qq_required', '請綁定群內的 QQ 帳號', '綁定 QQ'],
  ['pending', '群組資格尚未確認', ''],
  ['removed', '已離開群組', ''],
  ['unavailable', '暫時無法核對群組資格', ''],
  ['conflict', 'QQ 身分需要核對', '聯絡營運者'],
] as const;
for (const [state, title, action] of states) test(`guides ${state} without exposing the panel`, async ({ page, context }) => {
  if (state !== 'login_required') await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  await page.route('**/api/v2/session',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),groupAccess:{mode:'enforce',state,allowed:false}}});});
  await page.goto('/anime?marker=kept#guide');
  await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(0);
  await expect(page.locator('.group-access')).not.toContainText('面板');
  await expect(page.getByRole('link',{name:/^(?:重新)?加入 QQ 群$|^切換 QQ 帳號$/})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'登出',exact:true})).toHaveCount(state === 'login_required' ? 0 : 1);
  if (action) await expect(page.getByRole('link',{name:action,exact:true})).toBeVisible();
  if (state === 'login_required' || state === 'qq_required') {
    const url = new URL(await page.getByRole('link',{name:action,exact:true}).getAttribute('href') ?? '',origin);
    expect(url.pathname).toBe('/login');expect(url.searchParams.get('returnTo')).toBe('/anime?marker=kept#guide');
    expect(url.searchParams.get('mode')).toBe(state === 'qq_required' ? 'bind' : null);
    await page.getByRole('link',{name:action,exact:true}).click();
    await expect(page.locator('.group-access')).toHaveCount(0);
    await page.goBack();await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
  }
  if (state === 'pending') { await expect(page.getByRole('listitem').nth(1)).toHaveText('在群裡發送任意一條消息，讓系統確認你的群組資格。');await expect(page.getByText('確認後資格會長期保存，退群時收回。',{exact:true})).toHaveCount(0); }
  if (state === 'removed') await expect(page.getByRole('listitem').first()).toHaveText('先重新加入「霧都日音約K」QQ 群。');
  if (state === 'unavailable') { await expect(page.getByText('已保存的放行資格會保留，核對恢復後即可繼續使用；不必重新入群或重做 QQ 授權。',{exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'加入 QQ 群',exact:true})).toHaveCount(0); }
  if (state === 'conflict') await expect(page.getByRole('link',{name:action,exact:true})).toHaveAttribute('href','mailto:203008876@qq.com');
  for (const width of [320,390,1440]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const frame=await page.locator('.panel-access-content').boundingBox();expect(frame!.width).toBeLessThanOrEqual(480);
  }
  await page.getByRole('button',{name:'重新核對資格',exact:true}).click();
  await expect(page.locator('.group-access-result')).toBeVisible();
});
test('recheck reports failure and restores the requested page once admitted', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);let state='pending',failure=false;
  await page.route('**/api/v2/session',async route=>{
    if(failure) return route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'核對服務暫時失敗'}});
    const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),groupAccess:{mode:'enforce',state,allowed:state==='allowed'}}});
  });
  await page.goto('/activities?marker=kept#guide');await expect(page.getByRole('heading',{name:'群組資格尚未確認',exact:true})).toBeVisible();
  failure=true;await page.getByRole('button',{name:'重新核對資格',exact:true}).click();
  await expect(page.getByText('核對服務暫時失敗',{exact:true})).toBeVisible();
  failure=false;state='allowed';await page.getByRole('button',{name:'重新核對資格',exact:true}).click();
  await expect(page.getByRole('heading',{name:'週末一起聽日系音樂',exact:true})).toBeVisible();
  expect(new URL(page.url()).search).toBe('?marker=kept');expect(new URL(page.url()).hash).toBe('#guide');
  await expect(page.locator('.app-shell')).toHaveCount(1);
});
test('blacklist takes priority over group guidance', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);let blocked=false;
  await page.route('**/api/v2/session',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),blocked,groupAccess:{mode:'enforce',state:'pending',allowed:false}}});});
  await page.goto('/activities');await expect(page.getByRole('heading',{name:'群組資格尚未確認',exact:true})).toBeVisible();
  blocked=true;await page.evaluate(()=>window.dispatchEvent(new CustomEvent('qgroup:panel-blocked',{detail:{code:'ACCOUNT_BLOCKED'}})));
  await expect(page.getByRole('heading',{name:'帳號已被拉黑',exact:true})).toBeVisible();await expect(page.getByText('此帳號無法使用看板，包括活動、成分站及我的同好。',{exact:true})).toBeVisible();await expect(page.locator('.group-access')).toHaveCount(0);
});
test('logout keeps the original return destination', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  await page.route('**/api/v2/session',async route=>{const response=await route.fetch();const viewer=await response.json();await route.fulfill({response,json:{...viewer,groupAccess:{mode:'enforce',state:viewer.authenticated?'pending':'login_required',allowed:false}}});});
  await page.goto('/anime?marker=kept#guide');await expect(page.getByRole('heading',{name:'群組資格尚未確認',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'登出',exact:true}).click();
  await expect(page).toHaveURL(/\/login\?/);expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/anime?marker=kept#guide');
  await expect(page.getByRole('button',{name:'前往 QQ 登入',exact:true})).toBeVisible();
});

test('recovers from a transient rejection when the confirmed session is unchanged', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  let viewer: Record<string, unknown> | undefined, checks=0;
  await page.route('**/api/v2/session', async route => {
    if (!viewer) viewer = {...await (await route.fetch()).json(),groupAccess:{mode:'enforce',state:'allowed',allowed:true}};
    checks++; await route.fulfill({json:viewer});
  });
  await page.goto('/activities?marker=kept#guide');
  await expect(page.getByRole('heading',{name:'週末一起聽日系音樂',exact:true})).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(1);
  const before = checks;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('qgroup:panel-blocked',{detail:{code:'GROUP_ACCESS_REQUIRED',status:503}})));
  await expect.poll(() => checks).toBeGreaterThan(before);
  await expect(page.locator('.group-access')).toHaveCount(0);
  await expect(page.locator('.app-shell')).toHaveCount(1);
  expect(new URL(page.url()).search + new URL(page.url()).hash).toBe('?marker=kept#guide');
});

test('shows temporary verification failure and recovers after a failed recheck without refreshing', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  let viewer: Record<string, unknown> | undefined, failure=false;
  await page.route('**/api/v2/session', async route => {
    if(failure) return route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'核對服务暫時失敗'}});
    if (!viewer) viewer = {...await (await route.fetch()).json(),groupAccess:{mode:'enforce',state:'allowed',allowed:true}};
    await route.fulfill({json:viewer});
  });
  await page.goto('/activities');await expect(page.locator('.app-shell')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'週末一起聽日系音樂',exact:true})).toBeVisible();
  failure=true;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('qgroup:panel-blocked',{detail:{code:'GROUP_ACCESS_REQUIRED',status:503}})));
  await expect(page.getByRole('heading',{name:'暫時無法核對群組資格',exact:true})).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(0);
  failure=false;await page.getByRole('button',{name:'重新核對資格',exact:true}).click();
  await expect(page.locator('.group-access')).toHaveCount(0);await expect(page.locator('.app-shell')).toHaveCount(1);
});

test('ignores restriction responses from a previous account scope', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  await page.route('**/api/v2/session',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),groupAccess:{mode:'enforce',state:'allowed',allowed:true}}});});
  await page.goto('/activities');await expect(page.locator('.app-shell')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'週末一起聽日系音樂',exact:true})).toBeVisible();
  await page.evaluate(() => {
    for (const code of ['GROUP_ACCESS_REQUIRED','ACCOUNT_BLOCKED']) window.dispatchEvent(new CustomEvent('qgroup:panel-blocked',{detail:{code,status:403,scope:'previous-account'}}));
  });
  await expect(page.locator('.app-shell')).toHaveCount(1);await expect(page.locator('.panel-access')).toHaveCount(0);
});
