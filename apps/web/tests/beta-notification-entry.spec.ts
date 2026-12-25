import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
import { expectControlValue } from './kimi-controls';
const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082), key = 'qgroup:ui-version:v1';
async function login(context: BrowserContext, id = 'alice') {
  await context.addCookies([{name:'kanban_session',value:'fixture-' + id,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function optIn(page: Page) { await page.addInitScript(key => localStorage.setItem(key,'beta'), key); }

for (const [action, suffix, region] of [
  ['join','?view=roster&mode=signup','名冊管理'],
  ['conditions','?view=roster&mode=conditions','名冊管理'],
  ['settlement','?view=settlement','結算'],
  ['finance','?view=finance','收付款'],
  ['report','?preset=report&view=finance#finance-operation','收付款'],
  ['onsite','?preset=onsite&view=roster&mode=attendance','名冊管理'],
] as const) test('remembered Beta opens bot ' + action + ' at the intended page without writes', async ({page,context}) => {
  await login(context); await optIn(page);
  const writes: string[] = []; page.on('request', r => { if (!['GET','HEAD'].includes(r.method())) writes.push(r.url()); });
  await page.goto('/guide'); await page.goto('/?event=listen&action=' + action);
  await expect(page).toHaveURL('/beta/activities/listen' + suffix);
  await expect(page.getByRole('region',{name:region,exact:true})).toBeVisible();
  if (action === 'report') await expectControlValue(page.locator('#finance-command'),'report');
  await page.goBack(); await expect(page).toHaveURL('/guide'); expect(writes).toEqual([]);
});

test('canonical arrangement targets keep person and history when manually returning to legacy', async ({page,context}) => {
  await login(context); await page.goto('/beta/activities/listen');
  await page.evaluate(key => localStorage.setItem(key,'beta'),key);
  await page.goto('/activities/listen/conditions?person=missing&page=2');
  await expect(page).toHaveURL('/beta/activities/listen?person=missing&page=2&view=roster&mode=conditions');
  const legacy = page.getByRole('link',{name:'舊版',exact:true});
  await expect(legacy).toHaveAttribute('href','/activities/listen/conditions?person=missing&page=2');
  await legacy.click(); await expect(page).toHaveURL('/activities/listen/conditions?person=missing&page=2');
  expect(await page.evaluate(key => localStorage.getItem(key),key)).toBeNull();
  await page.goto('/?event=listen&action=finance'); await expect(page).toHaveURL('/activities/listen/finance');
});

test('remembered Beta preserves the existing party draft and all unreviewed entry semantics', async ({page,context}) => {
  await login(context,'bob'); await page.goto('/activities/listen/signup?preset=party');
  await page.getByLabel('稱呼',{exact:true}).fill('原同行草稿');
  await page.evaluate(key => localStorage.setItem(key,'beta'),key);
  const writes:string[]=[];page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.url());});
  await page.goto('/?event=listen&action=party');
  await expect(page).toHaveURL('/beta/activities/listen?preset=party&view=roster&mode=signup');
  await expect(page.getByLabel('稱呼',{exact:true})).toHaveValue('原同行草稿');
  // The existing draft remains guarded when leaving the form.
  page.on('dialog',dialog=>void dialog.accept());
  for(const path of ['/?event=listen&action=manage','/?event=listen&action=claim','/activities/listen?view=rooms&view=songs']) {
    await page.goto(path); await expect(page.locator('.beta-header')).toHaveCount(0);
  }
  await page.goto('/?event=listen&action=join&action=finance');
  await expect(page.getByText('連結不完整或包含衝突的操作，請重新取得連結。',{exact:true})).toBeVisible();
  expect(writes).toEqual([]);
});

test.describe('notice destinations', () => {
  test.use({inboxExamples:true});
  test('Beta inbox selects the right notification page and restores unread filtering and focus', async ({page,context}) => {
    await login(context);
    const kinds=['settlement_updated','finance_updated','withdrawal_request','conditions_changed','promoted','unknown'];
    await page.route('**/api/v2/me/notifications',async route=>{
      const response=await route.fetch(),data=await response.json();
      await route.fulfill({response,json:{...data,notifications:data.notifications.slice(0,kinds.length).map((n:object,i:number)=>({...n,kind:kinds[i],message:'通知入口 '+i}))}});
    });
    await page.goto('/beta/inbox?tab=unread');
    const region=page.getByRole('region',{name:'站內通知',exact:true});
    const suffixes=['?view=settlement','?view=finance','?view=roster','?view=roster&mode=conditions','#participants',''];
    for(let i=0;i<kinds.length;i++)await expect(region.getByRole('link').nth(i)).toHaveAttribute('href','/beta/activities/listen'+suffixes[i]);
    const writes:string[]=[];page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.url());});
    const entry=region.getByRole('link').first();await entry.click();
    await expect(page.getByRole('region',{name:'結算',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'收件匣',exact:true}).click();
    await expect(page).toHaveURL('/beta/inbox?tab=unread');await expect(entry).toBeFocused();
    await expect(page.getByRole('button',{name:/未讀 105/})).toHaveAttribute('aria-pressed','true');expect(writes).toEqual([]);
  });
});
