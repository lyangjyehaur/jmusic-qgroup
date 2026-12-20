import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test('queries blocked accounts: keeps management blocked immediately after blacklisting', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);let blocked=false;
  await page.route('**/api/v2/session',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),blocked,groupAccess:{mode:'enforce',state:'allowed',allowed:true}}});});
  await page.route('**/api/v2/appearance',route=>{blocked=true;return route.fulfill({status:403,json:{code:'ACCOUNT_BLOCKED',message:'此帳號已被拉黑'}});});
  await page.goto('/admin/access');await expect(page.getByRole('heading',{name:'帳號已被拉黑',exact:true})).toBeVisible();
  await expect(page.getByRole('tab',{name:'已拉黑',exact:true})).toHaveCount(0);
});
test('keeps verified management readable after group denials while restricting ordinary panel pages', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  await page.route('**/api/v2/session',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),groupAccess:{mode:'enforce',state:'pending',allowed:false}}});});
  await page.route('**/api/v2/appearance',route=>route.fulfill({status:403,json:{code:'GROUP_ACCESS_REQUIRED',message:'群組資格尚未確認'}}));
  await page.goto('/admin/access');await expect(page.getByRole('columnheader',{name:'最近群內確認',exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'已拉黑',exact:true}).click();await expect(page.getByRole('columnheader',{name:'拉黑時間',exact:true})).toBeVisible();
  await page.goto('/activities');await expect(page.getByRole('heading',{name:'群組資格尚未確認',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'週末一起聽日系音樂',exact:true})).toHaveCount(0);
});
test('queries blocked accounts after management changes and never presents disabled admission as a grant', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  await page.goto('/admin');await page.getByRole('link',{name:'准入名單',exact:true}).click();
  await expect(page.getByRole('tab',{name:'已放行',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.getByText('群組准入尚未啟用，無法查詢已放行名單。',{exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'已拉黑',exact:true}).click();await expect(page.getByText('沒有符合條件的帳號。',{exact:true})).toBeVisible();
  await page.goto('/admin/users/bob');await page.getByRole('checkbox',{name:'確認拉黑此帳號',exact:true}).check();await page.getByRole('button',{name:'拉黑帳號',exact:true}).click();
  await expect(page.getByRole('button',{name:'解除拉黑',exact:true})).toBeVisible();
  await page.goto('/admin/access?access=blocked&marker=kept');await expect(page.getByRole('link',{name:'小白',exact:true})).toBeVisible();
  await expect(page.getByRole('columnheader',{name:'拉黑時間',exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'未放行',exact:true}).click();
  await expect(page.getByRole('columnheader',{name:'未放行原因',exact:true})).toBeVisible();
  await expect(page.getByRole('row').filter({has:page.getByRole('link',{name:'小白',exact:true})})).toContainText('已拉黑');
  await expect(page.getByText('群組准入尚未啟用，未放行名單僅列已拉黑帳號。',{exact:true})).toBeVisible();
  expect(new URL(page.url()).searchParams.get('marker')).toBe('kept');
  await page.getByRole('tab',{name:'已拉黑',exact:true}).click();
  await page.getByLabel('搜尋使用者',{exact:true}).fill('無符合帳號');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  await expect(page.getByText('沒有符合條件的帳號。',{exact:true})).toBeVisible();expect(new URL(page.url()).searchParams.get('marker')).toBe('kept');
  await page.getByLabel('搜尋使用者',{exact:true}).fill('小白');await page.getByRole('button',{name:'搜尋',exact:true}).click();await expect(page.getByRole('link',{name:'小白',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'管理',exact:true}).click();await page.getByRole('checkbox',{name:'確認解除拉黑此帳號',exact:true}).check();await page.getByRole('button',{name:'解除拉黑',exact:true}).click();
  await expect(page.getByRole('button',{name:'拉黑帳號',exact:true})).toBeVisible();
  await page.goto('/admin/access?access=blocked');await page.getByRole('button',{name:'重新整理名單',exact:true}).click();await expect(page.getByText('沒有符合條件的帳號。',{exact:true})).toBeVisible();
});
test('shows unadmitted account reasons with search, paging, refresh and observer failure',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  let available=true,reads=0;
  await page.route('**/api/v2/admin/users?**',async route=>{
    const url=new URL(route.request().url());
    if(url.searchParams.get('access')!=='not_allowed')return route.continue();
    reads++;const original=new URL(url);original.searchParams.set('access','all');original.searchParams.set('search','');original.searchParams.set('offset','0');
    const response=await route.fetch({url:original.toString()}),data=await response.json();
    const reasons=['pending','removed','qq_required','conflict','blacklisted'] as const;
    const rows=Array.from({length:23},(_,n)=>({...data.users[0],id:'waiting-'+n,nickname:'待核對 '+n,blocked:n%5===4,accessReason:reasons[n%5]})).filter(row=>row.nickname.includes(url.searchParams.get('search')??''));
    const offset=Number(url.searchParams.get('offset')??0);
    await route.fulfill({response,json:{...data,users:rows.slice(offset,offset+20),total:rows.length,offset,admission:{mode:'enforce',available,checkedAt:new Date().toISOString(),authoritySince:'2026-12-15T16:01:11.168Z'}}});
  });
  await page.goto('/admin/access?access=not_allowed&marker=kept');
  await expect(page.getByRole('tab',{name:'未放行',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('row')).toHaveCount(21);
  await expect(page.getByRole('row').filter({has:page.getByRole('link',{name:'待核對 0',exact:true})})).toContainText('群組資格尚未確認');
  await expect(page.getByRole('row').filter({has:page.getByRole('link',{name:'待核對 1',exact:true})})).toContainText('已離開群組');
  await expect(page.getByRole('row').filter({has:page.getByRole('link',{name:'待核對 2',exact:true})})).toContainText('未綁定 QQ');
  await expect(page.getByRole('row').filter({has:page.getByRole('link',{name:'待核對 3',exact:true})})).toContainText('QQ 身份需要核對');
  await page.getByRole('button',{name:'下一頁',exact:true}).click();await expect(page.getByRole('row')).toHaveCount(4);
  await page.getByLabel('搜尋使用者',{exact:true}).fill('待核對 22');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  await expect(page.getByRole('row')).toHaveCount(2);await expect(page.getByRole('link',{name:'待核對 22',exact:true})).toBeVisible();
  expect(new URL(page.url()).searchParams.get('offset')).toBe('0');expect(new URL(page.url()).searchParams.get('marker')).toBe('kept');
  available=false;const before=reads;await page.getByRole('button',{name:'重新整理名單',exact:true}).click();await expect.poll(()=>reads).toBeGreaterThan(before);
  await expect(page.getByRole('alert')).toContainText('暫時無法核對的帳號不會列入');
  for(const width of [390,320]){await page.setViewportSize({width,height:850});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});
