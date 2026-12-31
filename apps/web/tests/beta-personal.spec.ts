import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
import { expectOption } from './kimi-controls';
import { durableRows } from './draft-helpers';
const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
async function login(context: BrowserContext, user = 'alice') {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function add(page: Page, name = 'YOASOBI') {
  await page.getByRole('searchbox', { name: '搜尋音樂詞條' }).fill(name);
  await page.getByRole('button', { name: '加入 ' + name, exact: true }).click();
  await page.getByRole('button', { name: '清除搜尋', exact: true }).click();
  await expect(page.getByRole('combobox', { name: name + '喜歡程度', exact: true })).toBeEnabled();
}
async function level(page: Page, name: string, value: string) {
  await page.getByRole('combobox', { name: name + '喜歡程度', exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
  await expect(page.getByRole('combobox', { name: name + '喜歡程度', exact: true })).toContainText(value);
}

test('guest entry and narrow activity header stay usable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/beta/activities?q=listen');
  await expect(page.locator('.beta-header').getByRole('link', { name: '發起活動', exact: true })).toBeVisible();
  const link = page.locator('.beta-header').getByRole('link', { name: '登入', exact: true });
  await expect(link).toHaveAttribute('href', '/beta/login?returnTo=%2Fbeta%2Factivities%3Fq%3Dlisten');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await link.click(); await expect(page).toHaveURL(/\/beta\/login\?returnTo=/);
});

test('avatar opens the complete personal entry and Escape restores focus', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 320, height: 700 }); await page.goto('/beta/activities');
  const trigger = page.getByRole('button', { name: '我的選單', exact: true });
  await expect(trigger.locator('.avatar')).toHaveCSS('width', '30px'); await expect(trigger.locator('.avatar')).toHaveCSS('border-radius', '50%');
  // The loading shell renders the same avatar with account actions disabled.
  await expect(trigger).toBeEnabled();
  await trigger.focus(); await trigger.press('Enter');
  await expect(page.getByRole('menuitem', { name: '我的', exact: true })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  await trigger.click(); await page.getByRole('menuitem', { name: '我的', exact: true }).click();
  await expect(page).toHaveURL(origin + '/beta/me');
  await expect(page.getByRole('heading', { name: '我的', exact: true })).toBeVisible();
  for (const [name, href] of [['已報名', '/beta/activities?tab=mine'], ['我發起的', '/beta/activities?tab=hosted'], ['活動草稿', '/beta/activities/drafts'], ['我的成分', '/beta/me/music'], ['我的番劇', '/beta/me/anime'], ['我的歌單', '/beta/me/songs'], ['站內稱呼', '/beta/me/profile'], ['帳號與 QQ 綁定', '/me/accounts'], ['登入裝置', '/beta/me/devices'], ['我的收款碼', '/beta/me/payment-codes'], ['收件匣', '/beta/inbox'], ['外觀', '/beta/me/appearance'], ['應用程式', '/me/app'], ['資料與隱私', '/me/privacy']]) {
    await expect(page.locator('.beta-personal-groups').getByRole('link', { name: new RegExp('^' + name) })).toHaveAttribute('href', href!);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('.beta-personal-groups').getByRole('link', { name: '我的成分', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: '搜尋音樂詞條' })).toBeVisible();
});

test('same-page add and degree edits save using the legacy music contract', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/music'); await add(page);
  const degree = page.getByRole('combobox', { name: 'YOASOBI喜歡程度' });
  for (const [index, label] of ['只聽過幾首', '聽過一些', '常聽', '本命'].entries()) {
    await level(page, 'YOASOBI', label);
    await expect(degree.locator('circle')).toHaveCount(4);
    await expect(degree.locator('circle[fill="currentColor"]')).toHaveCount(index + 1);
  }
  await page.getByRole('button', { name: '保存成分', exact: true }).click();
  await expect(page.getByRole('heading', { name: '我的成分', exact: true })).toBeFocused();
  await expect(page.locator('.beta-music-save')).toHaveCount(0);
  const session = await (await context.request.get('/api/v2/session')).json();
  const profile = await (await context.request.get('/api/v2/me/music', { headers: { 'X-Account-Scope': session.scope } })).json();
  expect(profile.selections).toEqual([{ entryId: 'sub-0', level: 4 }]);
  await page.reload(); await expect(page.getByRole('combobox', { name: 'YOASOBI喜歡程度' })).toContainText('本命');
});

test('Beta and old editor share the same durable draft across navigation', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/music'); await add(page); await level(page, 'YOASOBI', '聽過一些');
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '尚未提交的修改' })).toBeVisible();
  await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click(); await expect(page).toHaveURL(origin + '/beta/me');
  await page.locator('.beta-personal-groups').getByRole('link', { name: '我的成分', exact: true }).click();
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'YOASOBI喜歡程度' })).toContainText('聽過一些');
  await page.getByRole('button', { name: '更多成分功能' }).click(); await page.getByRole('menuitem', { name: /^分享成分/ }).click();
  await page.getByRole('button', { name: '保留原稿並離開', exact: true }).click(); await expect(page).toHaveURL(origin+'/beta/me/music/share');
  await page.goto('/me/music');
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  await expectOption(page, 'YOASOBI喜歡程度', '2');
  expect((await durableRows(page)).filter(row => row.key.includes('music:v1:'))).toHaveLength(1);
});

test('uncertain save retries the original request and body', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/music'); await add(page);
  const attempts: { key: string | undefined; body: unknown }[] = [];
  await page.route('**/api/v2/me/music', async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    attempts.push({ key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON() });
    const response = await route.fetch(); await route.fulfill(attempts.length === 1 ? { response, body: '{' } : { response });
  });
  await page.getByRole('button', { name: '保存成分', exact: true }).click();
  await expect(page.getByRole('button', { name: '重試保存', exact: true })).toBeEnabled();
  await expect(page.getByRole('combobox', { name: 'YOASOBI喜歡程度' })).toBeDisabled();
  await page.getByRole('button', { name: '重試保存', exact: true }).click();
  await expect(page.locator('.beta-music-save')).toHaveCount(0);
  expect(attempts).toHaveLength(2); expect(attempts[0]!.key).toBeTruthy(); expect(attempts[1]).toEqual(attempts[0]);
});

test('a conflicting revision keeps choices for explicit rebase', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/music'); await add(page);
  let rejected = false;
  await page.route('**/api/v2/me/music', async route => {
    if (route.request().method() === 'PUT' && !rejected) { rejected = true; return route.fulfill({ status: 409, json: { code: 'REVISION_CONFLICT', message: '版本不同' } }); }
    return route.continue();
  });
  await page.getByRole('button', { name: '保存成分', exact: true }).click();
  await page.getByRole('button', { name: '讀取最新版本', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'YOASOBI喜歡程度' })).toContainText('常聽');
  await page.getByRole('button', { name: '保存成分', exact: true }).click(); await expect(page.locator('.beta-music-save')).toHaveCount(0);
});

test('explicit activity return keeps query and hash, hostile return stays local', async ({ page, context }) => {
  await login(context); const destination = '/beta/activities/listen?tab=mine#participants';
  await page.goto('/beta/me/music?returnTo=' + encodeURIComponent(destination)); await add(page);
  await page.getByRole('button', { name: '保存並返回', exact: true }).click(); await expect(page).toHaveURL(origin + destination);
  await page.goto('/beta/me/music?returnTo=' + encodeURIComponent('https://outside.test/path'));
  await page.getByRole('button', { name: '返回', exact: true }).click(); await expect(page).toHaveURL(origin + '/beta/me');
});

test('personal rows and degree menus fit narrow light and dark screens', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/music'); await add(page); await add(page, 'ずっと真夜中でいいのに。');
  for (const theme of ['light', 'dark']) for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 740 }); await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const trigger = page.getByRole('combobox', { name: 'ずっと真夜中でいいのに。喜歡程度' });
    await trigger.click(); await expect(page.getByRole('listbox')).toBeInViewport(); await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  }
});

test('logout confirmation can be cancelled and completed', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me');
  await page.getByRole('button', { name: '我的選單' }).click(); await page.getByRole('menuitem', { name: '登出', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '登出此裝置' })).toContainText('本機草稿');
  await page.getByRole('button', { name: '取消', exact: true }).click(); await expect(page.getByRole('button', { name: '我的選單' })).toBeFocused();
  await page.getByRole('button', { name: '我的選單' }).click(); await page.getByRole('menuitem', { name: '登出', exact: true }).click();
  await page.getByRole('button', { name: '確認登出', exact: true }).click(); await expect(page).toHaveURL(origin + '/beta/activities');
  await expect(page.locator('.beta-header').getByRole('link', { name: '登入', exact: true })).toBeVisible();
  const session = await (await context.request.get('/api/v2/session')).json(); expect(session.authenticated).toBe(false);
});

test('switching accounts does not show the previous music selections', async ({ page, context }) => {
  await login(context); await page.goto('/beta/me/music'); await add(page);
  await login(context, 'bob'); await page.reload();
  await expect(page.getByRole('searchbox', { name: '搜尋音樂詞條' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'YOASOBI喜歡程度' })).toHaveCount(0);
});

test('returning from an old setting restores the personal position and link', async ({ page, context }) => {
  await login(context); await page.setViewportSize({ width: 390, height: 600 }); await page.goto('/beta/me');
  await expect(page.getByRole('button', { name: '我的選單' }).locator('.avatar')).toHaveCSS('width', '30px');
  await expect(page.getByRole('button', { name: '我的選單' }).locator('.avatar')).toHaveCSS('border-radius', '50%');
  const link = page.locator('.beta-personal-groups').getByRole('link', { name: /^資料與隱私/ });
  await link.scrollIntoViewIfNeeded(); await link.focus(); const before = await page.evaluate(() => scrollY);
  await link.click(); await expect(page).toHaveURL(origin + '/me/privacy');
  await page.goBack(); await expect(page).toHaveURL(origin + '/beta/me'); await expect(link).toBeFocused();
  await expect.poll(() => page.evaluate(previous => Math.abs(scrollY - previous), before)).toBeLessThan(3);
});

test('personal home keeps primary actions together and account editing has one target',async({page,context})=>{
  await login(context);await page.setViewportSize({width:320,height:640});await page.goto('/beta/me');
  const main=page.getByRole('main');
  const shortcuts=main.getByRole('navigation',{name:'活動',exact:true}).getByRole('link');
  await expect(shortcuts).toHaveCount(3);
  for(const link of await shortcuts.all())await expect(link).toBeInViewport({ratio:1});
  await expect(main.getByRole('link',{name:'我的成分',exact:true})).toBeInViewport({ratio:1});
  await expect(main.locator('a[href="/beta/me/profile"]')).toHaveCount(1);
});

test('personal home finds the earliest registration across pages and returns from its workspace',async({page,context})=>{
  await login(context);
  await page.route('**/api/v2/me/activities?*',async route=>{
    const n=Number(new URL(route.request().url()).searchParams.get('page'));
    const response=await route.fetch({url:origin+'/api/v2/activities?page=1'});
    const data=await response.json(),event=data.events.find((item:{id:string})=>item.id==='listen');
    const record={...event,myRegistration:'confirmed',archived:false,estimatedOver:false,phase:'scheduled'};
    const events=n===1?[{...record,id:'later',startsAt:'2040-01-01T10:00:00Z',title:'較晚的一場'},
      {...record,id:'cancelled',phase:'cancelled',title:'已取消的場次'}]:[{...record,title:'我的下一場',startsAt:'2030-01-01T10:00:00Z'}];
    await route.fulfill({response,json:{...data,page:n,total:3,events,hasMore:n===1}});
  });
  await page.goto('/beta/me');
  const next=page.locator('.beta-next-event');
  await expect(next).toContainText('我的下一場');
  await next.click();await page.getByRole('tab',{name:'分房',exact:true}).click();
  await page.getByRole('button',{name:'我的',exact:true}).click();
  await expect(page).toHaveURL('/beta/me');await expect(next).toBeFocused();
});

test('personal history separates past signups, hides cancellations, and loads company on demand',async({page,context})=>{
  await login(context);await page.setViewportSize({width:320,height:700});
  let requests=0;
  await page.route('**/api/v2/me/activities?*',async route=>{
    const response=await route.fetch({url:origin+'/api/v2/activities?page=1'});
    const data=await response.json(),event=data.events.find((item:{id:string})=>item.id==='listen');
    const record={...event,myRegistration:'confirmed',archived:false,estimatedOver:true,phase:'ended',visibility:'public',minimumParticipants:0};
    const events=[{...record,title:'過去的歌會'},{...record,id:'cancelled',phase:'cancelled',title:'取消歌會'},
      {...record,id:'other',myRegistration:'waiting',title:'候補歌會'},{...record,id:'secret',visibility:'invitation',title:'私人歌會'}];
    await route.fulfill({response,json:{...data,page:1,total:4,events,hasMore:false}});
  });
  await page.route('**/api/v2/activities/listen/roster*',async route=>{requests++;await route.continue();});
  await page.goto('/beta/me');
  const history=page.getByRole('region',{name:'活動足跡'});
  await expect(history).toContainText('過往報名 · 2 場');
  await expect(history.locator('.past-entry a')).toHaveCount(2);
  await expect(history.getByRole('button')).toHaveCount(1);
  expect(requests).toBe(0);
  const company=history.getByRole('button',{name:'過去的歌會的同場同好'});
  await company.click();await expect.poll(()=>requests).toBe(1);
  await expect(company).toHaveAttribute('aria-expanded','true');
  await company.click();await expect(company).toHaveAttribute('aria-expanded','false');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('personal home uses the next registration and only loads another history page on demand',async({page,context})=>{
  await login(context);
  const pages:number[]=[];
  await page.route('**/api/v2/me/activities?*',async route=>{
    const query=new URL(route.request().url()).searchParams;
    expect(query.get('view')).toBe('home');
    const n=Number(query.get('page'));pages.push(n);
    const response=await route.fetch({url:origin+'/api/v2/activities?page=1'});
    const data=await response.json(),event=data.events.find((item:{id:string})=>item.id==='listen');
    const next={...event,myRegistration:'confirmed',archived:false,estimatedOver:false,phase:'scheduled',title:'下一場歌會'};
    const events=Array.from({length:n===1?13:1},(_,i)=>({...next,id:'past-'+n+'-'+i,estimatedOver:true,phase:'ended',minimumParticipants:0}));
    await route.fulfill({response,json:{...data,agenda:[next],events,page:n,total:14,hasMore:n===1}});
  });
  await page.goto('/beta/me');
  await expect(page.locator('.beta-next-event')).toContainText('下一場歌會');
  const history=page.getByRole('region',{name:'活動足跡'});
  const more=history.getByRole('button',{name:'查看更多活動'});
  await expect(history.locator('.past-entry a')).toHaveCount(3);
  await more.click();await expect(history.locator('.past-entry a')).toHaveCount(13);
  expect(pages).toEqual([1]);
  await more.click();await expect(history.locator('.past-entry a')).toHaveCount(14);
  expect(pages).toEqual([1,2]);
});
