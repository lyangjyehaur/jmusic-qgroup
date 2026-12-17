import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
async function login(context: BrowserContext, account: string) {
  await context.addCookies([{name: 'kanban_session', value: 'fixture-' + account, url: origin}]);
}

test('beta keeps the signup, waiting list and withdrawal on the event page', async ({page, context}) => {
  await login(context, 'alice');
  await page.setViewportSize({width: 360, height: 760});
  await page.goto('/beta');
  await expect(page).toHaveURL(/\/beta\/activities$/);
  await page.getByRole('link', {name:'發起活動'}).click();
  await page.getByLabel('活動名稱').fill('週末唱歌');
  await page.getByLabel('活動日期').fill('2099-12-12');
  await page.getByLabel('地點').fill('車站東口');
  await page.getByRole('button',{name:'進階設定'}).click();
  await page.getByLabel('發布後同步到 QQ 群').uncheck();
  await page.getByLabel('人數上限').fill('1');
  await page.getByLabel('注意事項').fill('平分');
  const action = (name: string) => page.getByRole('button', {name, exact:true});
  await action('發布活動').click();
  await expect(page.getByRole('heading', {name:'週末唱歌'})).toBeVisible();
  await expect(page.getByText('平分', {exact:true})).toBeVisible();
  await expect(action('退出報名')).toBeVisible();
  const eventURL = page.url();
  expect(eventURL).toMatch(/\/beta\/activities\/[^/]+$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await login(context, 'bob');
  await page.reload();
  await action('加入候補').click();
  await action('返回').click();
  await action('加入候補').click();
  await action('確認加入候補').click();
  await expect(action('離開候補')).toBeVisible();
  await action('離開候補').click();
  await action('確認退出').click();
  await expect(action('加入候補')).toBeVisible();
  await login(context, 'alice');
  await page.reload();
  await action('退出報名').click();
  await action('保留報名').click();
  await action('退出報名').click();
  await action('確認退出').click();
  await action('我要報名').click();
  await expect(action('退出報名')).toBeVisible();
  await expect(page).toHaveURL(eventURL);
  await action('活動列表').click();
  await action('已報名').click();
  await action('搜尋活動').click();
  await page.getByRole('searchbox').fill('車站東口');
  await expect(page).toHaveURL(/q=/);
  await page.getByRole('link', {name:/週末唱歌/}).click();
  await action('活動列表').click();
  await expect(page.getByRole('searchbox')).toHaveValue('車站東口');
  await expect(page.getByRole('link', {name:/週末唱歌/})).toBeFocused();
  await expect(action('已報名')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('link', {name:/舊版/}).click();
  await expect(page).toHaveURL(/\/activities$/);
  await expect(page.locator('.beta-app')).toHaveCount(0);
});

test('beta retains activity defaults, distinguishes both nights and protects a local draft', async ({page,context})=>{
  await login(context,'alice');
  await page.goto('/beta/activities/new');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await expect(page.getByLabel('持續時間')).toHaveValue('3');
  await page.getByLabel('活動類型').selectOption('聚餐');
  await expect(page.getByLabel('持續時間')).toHaveValue('2');
  await page.getByLabel('活動名稱').fill('週末凌晨');
  await page.getByLabel('活動日期').fill('2099-12-31');
  await page.getByLabel('開始時間').fill('01:30');
  await page.getByLabel('地點').fill('東口');
  const night=page.getByRole('button',{name:/凌晨屬於哪一晚/});
  await night.click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toHaveClass(/beta-dialog/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(night).toBeFocused();
  await night.click();
  await dialog.getByRole('button',{name:/當天凌晨.*2099-12-31/}).click();
  await night.click();
  await dialog.getByRole('button',{name:/次日凌晨.*2100-01-01/}).click();
  await button('發布活動').click();
  await expect(dialog).toHaveAccessibleName('核對活動時間');
  await button('返回修改').click();
  await button('活動列表').click();
  await expect(dialog).toHaveAccessibleName('尚未提交的修改');
  await expect(dialog).toHaveClass(/beta-dialog/);
  await button('繼續編輯').click();
  await expect(page.getByLabel('活動名稱')).toHaveValue('週末凌晨');
  await button('活動列表').click();
  await button('保留原稿並離開').click();
  await page.getByRole('link',{name:'發起活動'}).click();
  const local=page.getByRole('region',{name:'本機草稿'});
  await expect(local.getByRole('heading',{name:'週末凌晨'})).toBeVisible();
  await expect(local).toContainText('東口');
  await expect(local).toContainText('2100年1月1日');
  await expect(page.getByLabel('活動名稱')).toHaveCount(0);
  await button('捨棄草稿').click();
  await expect(dialog).toHaveClass(/beta-dialog/);
  await button('保留草稿').click();
  await local.getByRole('button',{name:'繼續編輯'}).click();
  await expect(page.getByLabel('活動名稱')).toHaveValue('週末凌晨');
  await button('活動列表').click();
  await button('捨棄並離開').click();
  await expect(page).toHaveURL(/\/beta\/activities$/);
});

test('beta fits a narrow screen and keeps local discard separate from server drafts',async({page,context})=>{
  await login(context,'alice');
  await page.setViewportSize({width:320,height:720});
  await page.goto('/beta/activities/new');
  await page.getByLabel('活動名稱').fill('同好聚餐');
  await page.getByRole('button',{name:'進階設定'}).click();
  await page.getByLabel('可見性').selectOption('invitation');
  await expect(page.getByLabel('發布後同步到 QQ 群')).toBeDisabled();
  await expect(page.getByLabel('發布後同步到 QQ 群')).not.toBeChecked();
  await expect(page.getByLabel('報名截止',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'活動列表'}).click();
  await page.getByRole('button',{name:'保留原稿並離開'}).click();
  await page.getByRole('link',{name:'發起活動'}).click();
  await page.getByRole('button',{name:'捨棄草稿'}).click();
  await page.getByRole('button',{name:'確認捨棄'}).click();
  await expect(page.getByLabel('活動名稱')).toHaveValue('');
  await expect(page.getByRole('region',{name:'本機草稿'})).toHaveCount(0);
});

for(const publish of [false,true]){
  test(`beta retries ${publish?'publishing':'saving a draft'} with the same request after an unreadable reply`,async({page,context})=>{
    await login(context,'alice');
    const keys:string[]=[],bodies:unknown[]=[];
    await page.route('**/api/v2/activities/drafts',async route=>{
      keys.push(route.request().headers()['idempotency-key']!);
      bodies.push(route.request().postDataJSON());
      const response=await route.fetch();
      await route.fulfill(keys.length===1?{response,body:'{'}:{response});
    });
    await page.goto('/beta/activities/new');
    const title=publish?'重試發布活動':'重試保存活動';
    await page.getByLabel('活動名稱').fill(title);
    await page.getByLabel('活動日期').fill('2099-12-12');
    await page.getByLabel('地點').fill('車站東口');
    await page.getByRole('button',{name:'進階設定'}).click();
    await page.getByLabel('發布後同步到 QQ 群').uncheck();
    await page.getByRole('button',{name:publish?'發布活動':'建立活動草稿',exact:true}).click();
    const retry=publish?'重試發布':'重試保存草稿';
    await expect(page.getByText(`伺服器回覆無法讀取，無法顯示操作結果。 請按「${retry}」再試。`,{exact:true})).toBeVisible();
    await expect(page.getByText('操作結果待確認',{exact:true})).toHaveCount(0);
    await expect(page.getByLabel('活動名稱')).toBeDisabled();
    page.on('dialog',dialog=>void dialog.accept());
    await page.reload();
    await page.getByRole('button',{name:retry,exact:true}).click();
    await expect(page).toHaveURL(publish?/\/beta\/activities\/[a-f0-9]{16}$/:/\/activities\/[a-f0-9]{16}\/edit$/);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(bodies[0]).toEqual(bodies[1]);
    const id=new URL(page.url()).pathname.split('/')[publish?3:2]!;
    const viewer=await (await context.request.get('/api/v2/session')).json();
    const headers={'X-Account-Scope':viewer.scope};
    if(publish){
      await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
      const response=await context.request.get('/api/v2/activities/'+id,{headers});
      expect(response.status()).toBe(200);
      const detail=await response.json();
      expect(detail.confirmed).toBe(1);
    }else{
      const drafts=await (await context.request.get('/api/v2/me/activity-drafts',{headers})).json();
      expect(drafts.drafts.filter((draft:{title:string})=>draft.title===title)).toHaveLength(1);
    }
  });
}

test('Beta keeps keyboard filters, search and direct entry inside activities',async({page,context})=>{
  await login(context,'alice');
  await page.goto('/beta/activities');
  await expect(page.locator('.beta-app nav')).toHaveCount(0);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('近期').focus();
  await page.keyboard.press('ArrowRight');
  await expect(button('已報名')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/tab=mine/);
  await button('已報名').click();
  await expect(button('已報名')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button('搜尋活動')).toBeFocused();
  await page.goto('/beta/activities/new');
  await button('活動列表').click();
  await expect(page).toHaveURL(/\/beta\/activities$/);
});
