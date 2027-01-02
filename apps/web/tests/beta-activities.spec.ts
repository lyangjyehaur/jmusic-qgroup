import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
async function login(context: BrowserContext, account: string) {
  await context.addCookies([{name: 'kanban_session', value: 'fixture-' + account, url: origin}]);
}

test('legacy homepage links directly to Beta after opting out',async({page,context})=>{
  await login(context,'alice');
  await page.setViewportSize({width:320,height:720});
  const entry=page.getByRole('link',{name:'體驗新版',exact:true});
  await page.goto('/');
  await expect(page).toHaveURL('/beta/activities');
  await page.getByRole('button',{name:'我的選單',exact:true}).click();
  await page.getByRole('menuitem',{name:'切換至舊版',exact:true}).click();
  await expect(entry).toHaveAttribute('href','/beta/activities');
  await expect(entry).toBeInViewport();
  await expect(page.getByRole('button',{name:'發起活動',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await entry.click();
  await expect(page).toHaveURL(/\/beta\/activities$/);
  await page.getByRole('button',{name:'我的選單',exact:true}).click();
  await page.getByRole('menuitem',{name:'切換至舊版',exact:true}).click();
  await expect(page).toHaveURL(/\/activities$/);
  await expect(entry).toBeVisible();
  await page.goto('/activities?task=rooms');
  await expect(page.getByRole('heading',{name:'選擇活動分析成分'})).toBeVisible();
  await expect(entry).toHaveCount(0);
});

test('a short roster leaves no blank avatar slots before the first face or the count', async ({page,context})=>{
  await login(context,'alice');
  // The list can report more signups than the roster has distinct, non-host portraits.
  await page.route(/\/api\/v2\/activities\?/,async route=>{
    const response=await route.fetch(),data=await response.json();
    for(const event of data.events)if(event.id==='listen')event.confirmed=4;
    await route.fulfill({response,json:data});
  });
  await page.goto('/beta/activities');
  const card=page.locator('.card[href$="/activities/listen"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('.faces + .count')).toHaveText(/^4.*人參加/);
  await expect(card.locator('.faces .avatar')).toHaveCount(1);
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:760});
    const spacing=await card.locator('.bottom .flex').evaluate(row=>{
      const face=row.querySelector('.avatar')!.getBoundingClientRect();
      return {left:face.left-row.getBoundingClientRect().left,gap:row.querySelector('.count')!.getBoundingClientRect().left-face.right};
    });
    expect(spacing.left).toBeLessThanOrEqual(2);
    expect(spacing.gap).toBeGreaterThan(0);
    expect(spacing.gap).toBeLessThanOrEqual(9);
  }
});

test('beta keeps the signup, waiting list and withdrawal on the event page', async ({page, context}) => {
  await login(context, 'alice');
  await page.setViewportSize({width: 360, height: 760});
  await page.goto('/beta');
  await expect(page).toHaveURL(/\/beta\/activities$/);
  await page.getByRole('link', {name:'發起活動'}).click();
  await page.getByLabel('活動名稱').fill('週末唱歌');
  await page.getByRole('button',{name:'活動日期',exact:true}).click();
  await page.getByLabel('輸入日期').fill('2099-12-12');
  await page.getByRole('button',{name:'完成',exact:true}).click();
  await page.getByLabel('地點').fill('車站東口');
  await page.getByRole('button',{name:'進階設定'}).click();
  await page.getByRole('switch',{name:'發布後同步到 QQ 群'}).click();
  await page.getByLabel('人數上限',{exact:true}).fill('1');
  await page.getByLabel('注意事項').fill('平分');
  const action = (name: string) => page.getByRole('button', {name, exact:true});
  await action('發布活動').click();
  await expect(page.getByRole('heading', {name:'週末唱歌'})).toBeVisible();
  await expect(action('活動說明')).toHaveCount(0);
  await expect(page.getByText('平分', {exact:true})).toBeVisible();
  await expect(action('退出報名')).toBeVisible();
  const eventURL = page.url();
  expect(eventURL).toMatch(/\/beta\/activities\/[^/]+$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await login(context, 'bob');
  await page.reload();
  await action('加入候補').click();
  await expect(page.getByRole('heading',{name:'加入候補？',exact:true})).toBeFocused();
  await action('返回').click();
  await expect(action('加入候補')).toBeFocused();
  await action('加入候補').click();
  await action('確認加入候補').click();
  await expect(action('離開候補')).toBeVisible();
  await expect(page.locator('.rsvp .success')).toBeFocused();
  await action('離開候補').click();
  await expect(page.getByRole('heading',{name:'離開候補？',exact:true})).toBeFocused();
  await action('確認退出').click();
  await expect(action('加入候補')).toBeFocused();
  await login(context, 'alice');
  await page.reload();
  await action('退出報名').click();
  await expect(page.getByRole('heading',{name:'退出這場活動？',exact:true})).toBeFocused();
  await action('保留報名').click();
  await expect(action('退出報名')).toBeFocused();
  await expect(action('退出報名')).toBeInViewport();
  await action('退出報名').click();
  await action('確認退出').click();
  await expect(action('我要報名')).toBeFocused();
  await action('我要報名').click();
  await expect(action('退出報名')).toBeVisible();
  await expect(page.locator('.rsvp .success')).toBeFocused();
  await expect(page).toHaveURL(eventURL);
  await action('活動列表').click();
  await action('已報名').click();
  await action('搜尋活動').click();
  await page.getByRole('searchbox').fill('車站東口');
  await expect(page).toHaveURL(/q=/);
  const card=page.getByRole('link', {name:/週末唱歌/});
  await expect(card.locator('.category')).toHaveText('約 K');
  await expect(card.locator('.badge')).toContainText('已報名');
  await expect(card).toHaveCSS('animation-name','beta-card-in');
  const transitions:string[]=[];
  await page.exposeFunction('recordCardTransition',(name:string)=>transitions.push(name));
  const supported=await page.evaluate(()=>{
    document.addEventListener('animationstart',event=>{
      if(event.pseudoElement==='::view-transition-group(beta-card)'){
        const record=(window as Window & {recordCardTransition?:(name:string)=>void}).recordCardTransition;
        record?.(location.pathname);
      }
    });
    return 'startViewTransition' in document;
  });
  await card.click();
  await expect(page.locator('.info h1')).toHaveText('週末唱歌');
  if(supported)await expect.poll(()=>transitions).toEqual([new URL(eventURL).pathname]);
  await action('活動列表').click();
  await expect(page.getByRole('searchbox')).toHaveValue('車站東口');
  await expect(card).toBeFocused();
  await expect(page.locator('.beta-app .snap')).toHaveCount(0);
  if(supported)await expect.poll(()=>transitions).toEqual([new URL(eventURL).pathname,'/beta/activities']);
  await expect(action('已報名')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'我的選單',exact:true}).click();
  await page.getByRole('menuitem',{name:'切換至舊版',exact:true}).click();
  await expect(page).toHaveURL(/\/activities$/);
  await expect(page.locator('.beta-app')).toHaveCount(0);
});

test('beta retains activity defaults, distinguishes both nights and protects a local draft', async ({page,context})=>{
  await login(context,'alice');
  await page.goto('/beta/activities/new');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await expect(page.getByRole('combobox',{name:'持續時間'})).toHaveText('3 小時');
  await page.getByRole('combobox',{name:'活動類型'}).click();
  await page.getByRole('option',{name:'聚餐'}).click();
  await expect(page.getByRole('combobox',{name:'持續時間'})).toHaveText('2 小時');
  await page.getByLabel('活動名稱').fill('週末凌晨');
  await page.getByRole('button',{name:'活動日期',exact:true}).click();
  await page.getByLabel('輸入日期').fill('2099-12-31');
  await page.getByRole('button',{name:'完成',exact:true}).click();
  await page.getByLabel('地點').fill('東口');
  const dialog=page.getByRole('dialog');
  await button('開始時間').click();
  await expect(dialog).toHaveClass(/beta-dialog/);
  await button('凌晨').click();
  await button('30 分').click();
  await expect(dialog.getByRole('button',{name:/當天凌晨.*2099-12-31 01:30/})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button('開始時間')).toBeFocused();
  await expect(button('開始時間')).toHaveText('18:00');
  await button('開始時間').click();
  await button('凌晨').click();
  await button('30 分').click();
  await dialog.getByRole('button',{name:/當天凌晨.*2099-12-31 01:30/}).click();
  await expect(button('開始時間')).toHaveText('當天 01:30');
  await button('開始時間').click();
  await dialog.getByRole('button',{name:/次日凌晨.*2100-01-01 01:30/}).click();
  await expect(button('開始時間')).toHaveText('次日 01:30');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button',{name:/凌晨屬於哪一晚/})).toHaveCount(0);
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
  await page.getByRole('combobox',{name:'可見性'}).click();
  await page.getByRole('option',{name:'邀請可見'}).click();
  await expect(page.getByRole('switch',{name:'發布後同步到 QQ 群'})).toBeDisabled();
  await expect(page.getByRole('switch',{name:'發布後同步到 QQ 群'})).not.toBeChecked();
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
    await page.getByRole('button',{name:'活動日期',exact:true}).click();
    await page.getByLabel('輸入日期').fill('2099-12-12');
    await page.getByRole('button',{name:'完成',exact:true}).click();
    await page.getByLabel('地點').fill('車站東口');
    await page.getByRole('button',{name:'進階設定'}).click();
    await page.getByRole('switch',{name:'發布後同步到 QQ 群'}).click();
    await page.getByRole('button',{name:publish?'發布活動':'建立活動草稿',exact:true}).click();
    const retry=publish?'重試發布':'重試保存草稿';
    await expect(page.getByText(`伺服器回覆無法讀取，無法顯示操作結果。 請按「${retry}」再試。`,{exact:true})).toBeVisible();
    await expect(page.getByText('操作結果待確認',{exact:true})).toHaveCount(0);
    await expect(page.getByLabel('活動名稱')).toBeDisabled();
    await expect(page.getByRole('combobox',{name:'活動類型'})).toBeDisabled();
    await expect(page.getByRole('button',{name:'活動日期'})).toBeDisabled();
    await expect(page.getByRole('button',{name:'增加人數上限'})).toBeDisabled();
    page.on('dialog',dialog=>void dialog.accept());
    await page.reload();
    await page.getByRole('button',{name:retry,exact:true}).click();
    await expect(page).toHaveURL(publish?/\/beta\/activities\/[a-f0-9]{16}$/:/\/beta\/activities\/drafts\/[a-f0-9]{16}\/edit$/);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(bodies[0]).toEqual(bodies[1]);
    const id=new URL(page.url()).pathname.split('/')[publish?3:4]!;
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
  await expect(page.getByRole('navigation',{name:'主導航'})).toBeVisible();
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

test('Beta controls use minute precision, allow cancellation and keep menus in the viewport',async({page,context})=>{
  await login(context,'alice');
  await page.setViewportSize({width:320,height:680});
  await page.goto('/beta/activities/new');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog');
  await expect(page.locator('.beta-app select, .beta-app input:is([type=date],[type=time],[type=datetime-local],[type=number])')).toHaveCount(0);
  await button('活動日期').click();
  await page.getByLabel('輸入日期').fill('2099-02-29');
  await expect(button('完成')).toBeDisabled();
  await page.getByLabel('輸入日期').fill('2099-12-31');
  await button('2099-12-31').focus();
  await page.keyboard.press('ArrowRight');
  await expect(button('2100-01-01')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button('活動日期')).toHaveText('2100-01-01');
  await button('開始時間').click();
  await expect(page.getByLabel('秒',{exact:true})).toHaveCount(0);
  await button('上午').click();
  await expect(button('09 時')).toHaveAttribute('aria-pressed','true');
  await button('下午').click();
  await button('17 時').click();
  await button('晚上').click();
  await button('18 時').click();
  await button('45 分').click();
  await button('完成').click();
  await expect(button('開始時間')).toHaveText('18:45');
  const duration=page.getByRole('combobox',{name:'持續時間'});
  await duration.click();
  await page.keyboard.press('Escape');
  await expect(duration).toHaveAttribute('aria-expanded','false');
  await expect(duration).toBeFocused();
  await duration.press('Enter');
  const list=page.getByRole('listbox');
  await expect(list).toBeVisible();
  await expect(list).toBeInViewport({ratio:0.98});
  await expect(list.getByRole('option',{selected:true})).toBeFocused();
  await page.keyboard.press('End');
  await expect(list.getByRole('option',{name:'24 小時',exact:true})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(duration).toHaveText('24 小時');
  await button('增加人數上限').click();
  await expect(page.getByLabel('人數上限',{exact:true})).toHaveValue('1');
  await button('減少人數上限').click();
  await expect(button('減少人數上限')).toBeDisabled();
  await button('進階設定').click();
  await expect(button('報名截止')).toHaveText('2100-01-02 18:45');
  await button('報名截止').click();
  await button('00 分').click();
  await page.keyboard.press('Escape');
  await expect(button('報名截止')).toHaveText('2100-01-02 18:45');
  await button('退出期限').click();
  await button('15 分').click();
  await button('完成').click();
  await expect(button('退出期限')).toHaveText('2100-01-02 18:15');
  await button('退出期限').click();
  await button('清除').click();
  await expect(dialog).toHaveCount(0);
  await expect(button('退出期限')).toHaveText('跟隨報名截止');
});

test.describe('Beta touch controls',()=>{
  test.use({hasTouch:true,viewport:{width:360,height:720},colorScheme:'dark',reducedMotion:'reduce'});
  test('touch selection keeps manual duration and reconfirming the deadline preserves follow mode',async({page,context})=>{
    await login(context,'alice');
    await page.goto('/beta/activities/new');
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    const select=async(name:string,option:string)=>{
      await page.getByRole('combobox',{name}).tap();
      await page.getByRole('option',{name:option,exact:true}).tap();
    };
    await select('持續時間','4 小時');
    await select('活動類型','聚餐');
    await expect(page.getByRole('combobox',{name:'持續時間'})).toHaveText('4 小時');
    await button('進階設定').tap();
    await button('報名截止').tap();
    await button('完成').tap();
    await select('持續時間','5 小時');
    await expect(button('報名截止')).toContainText('23:00');
    await button('報名截止').tap();
    await button('15 分').tap();
    await button('完成').tap();
    await select('持續時間','6 小時');
    await expect(button('報名截止')).toContainText('23:15');
    await button('截止跟隨活動結束').tap();
    await expect(button('報名截止')).toContainText('00:00');
    await expect(page.locator('.beta-app')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
});

test('member cards load without per-card details and roster, unavailable sections keep deep links',async({page,context})=>{
  await login(context,'bob');
  const details:string[]=[];
  page.on('request',request=>{
    if(/\/api\/v2\/activities\/[^/]+(\/roster)?$/.test(new URL(request.url()).pathname))details.push(request.url());
  });
  await page.goto('/beta/activities');
  const card=page.locator('.card[href$="/activities/listen"]');
  await expect(card.locator('.host')).toContainText('發起');
  expect(details).toEqual([]);
  await card.click();
  await expect(page.locator('.info h1')).toBeVisible();
  await expect(page.getByRole('tab',{name:'歌單'})).toHaveCount(0);
  await expect(page.getByRole('tab',{name:'分房'})).toHaveCount(0);
  await page.getByRole('button',{name:'更多活動內容'}).click();
  await expect(page.getByRole('link',{name:'歷史',exact:true})).toBeVisible();
  await page.goto('/beta/activities/listen?view=rooms');
  await expect(page.getByRole('tab',{name:'分房'})).toBeVisible();
});

test('survey shows returned names inline and keeps private results anonymous',async({page,context})=>{
  await login(context,'bob');
  await page.setViewportSize({width:320,height:640});
  const id='plan-0123456789abcdef';
  let privateNames=false;
  await page.route('**/api/v2/activity-plans?*',route=>route.fulfill({json:{enabled:true,page:1,hasMore:false,plans:[{
    id,revision:1,organizer:false,owner:{name:'主辦',avatar:''},ballot:1,published:false,recipients:0,history:[],
    round:{title:'時間調查',category:'约K',location:'',description:'',privateNames,mode:'poll',deadline:'2099-01-01T00:00:00Z',
      slots:[{day:'2099-01-03'},{day:'2099-01-04'}]},
    closed:false,count:2,totals:[1,1],unavailable:0,undecided:0,mine:null,
    people:privateNames?[]:[{name:'第一位',avatar:'',choices:[0]},{name:'第二位',avatar:'',choices:[1]}]
  }]}}));
  await page.goto('/beta/activities/'+id);
  const roster=page.getByRole('region',{name:'回覆名單'});
  await expect(roster.locator('.plan-person')).toHaveCount(2);
  await expect(roster).toContainText('第二位');
  await page.locator('.plan-number').first().click();
  await expect(page.getByRole('dialog')).toContainText('第一位');
  await expect(page.getByRole('dialog')).not.toContainText('第二位');
  await page.keyboard.press('Escape');
  privateNames=true;
  await page.reload();
  await expect(page.getByText(/名單僅發起人可見/)).toBeVisible();
  await expect(roster).toHaveCount(0);
  await expect(page.locator('.plan-number')).toHaveCount(0);
});
