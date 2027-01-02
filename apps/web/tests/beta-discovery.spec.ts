import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
async function login(context: BrowserContext) {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
test.use({ musicMatches: true });

test('mobile interests switch between peers and respect hidden counts', async ({ page, context }) => {
  await login(context);
  await page.setViewportSize({width:320,height:700});
  await page.route('**/api/v2/anime*', route => route.fulfill({json:{entries:[{
    id:'a1', sourceId:null, title:'測試番劇', originalTitle:'原作名', aliases:[], airDate:'2020-10-01', format:'TV',
    episodes:12, summary:'', posterUrl:null, createdAt:'2020-10-01T12:00:00Z', revision:1, viewerCount:null,
  }]}}));
  await page.goto('/beta/activities');
  const nav=page.getByRole('navigation',{name:'主導航'});
  await expect(nav.getByRole('link')).toHaveCount(4);
  await nav.getByText('興趣').click();
  await expect(page).toHaveURL(origin+'/beta/interests/music');
  const categories=page.getByRole('navigation',{name:'興趣類別'});
  await expect(categories.getByRole('link')).toHaveCount(2);
  await categories.getByText('番劇').click();
  await expect(nav.getByText('興趣')).toHaveAttribute('aria-current','page');
  await page.getByRole('button',{name:'搜尋番劇',exact:true}).click();
  await page.getByRole('searchbox',{name:'搜尋番劇'}).fill('原作名');
  const row=page.getByRole('link',{name:/測試番劇/});
  await expect(row).toHaveAttribute('href','/beta/interests/anime/a1');
  await expect(row).not.toContainText('人');
  await page.getByRole('combobox',{name:'排序'}).click();
  await expect(page.getByRole('option',{name:'年份：新到舊'})).toBeVisible();
  await expect(page.getByRole('option',{name:'觀看人數：多到少'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link',{name:/我的番劇/})).toHaveAttribute('href','/beta/me/anime');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('search covers later pages and personal return keeps the filter', async ({page,context})=>{
  await login(context);
  await page.route('**/api/v2/music/catalog*',async route=>{
    const data=await (await route.fetch()).json();
    const entries=Array.from({length:36},(_,i)=>({...data.entries[0],id:'artist-'+i,name:'歌手'+i,aliases:['alias'+i],count:36-i}));
    await route.fulfill({json:{...data,entries}});
  });
  await page.goto('/beta/interests/music');
  const rows=page.getByRole('list',{name:'音樂'}).getByRole('link');
  await expect(rows).toHaveCount(24);
  await page.getByRole('button',{name:/顯示更多/}).click();
  await expect(rows).toHaveCount(36);
  await page.getByRole('button',{name:'搜尋音樂',exact:true}).click();
  await page.getByRole('searchbox',{name:'搜尋音樂'}).fill('alias35');
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAttribute('href','/beta/interests/music/artist-35');
  await page.getByRole('link',{name:'我的成分',exact:true}).click();
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page).toHaveURL(origin+'/beta/interests/music?q=alias35');
  await expect(rows).toContainText('歌手35');
});

test('recommendations keep the two groups separate and support changing sort',async({page,context})=>{
  await login(context);
  await page.goto('/beta/people');
  const list=page.getByRole('list',{name:'同好推薦'});
  await expect(list.getByRole('link')).toHaveCount(6);
  await expect(list.getByRole('link').first()).toContainText('共同最多');
  await expect(page.getByRole('list',{name:'資料較少的同好'})).toBeVisible();
  await page.getByRole('combobox',{name:'推薦排序'}).click();
  await page.getByRole('option',{name:'熟悉度優先'}).click();
  await expect(page).toHaveURL(origin+'/beta/people?sort=familiar');
  await expect(list.getByRole('link')).toHaveCount(6);
});
test('people results align with the heading across search states and tabs',async({page,context})=>{
  await login(context);
  const heading=page.locator('.discovery-heading');
  const toolbar=page.locator('.discovery-toolbar');
  async function expectAligned(){
    await expect(toolbar).toBeVisible();
    const bounds=await heading.boundingBox();
    await expect.poll(async()=>{
      const box=await toolbar.boundingBox();
      return [box?.x,box?.width];
    }).toEqual([bounds!.x,bounds!.width]);
  }
  for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:800});
    await page.goto('/beta/people');
    const list=page.getByRole('list',{name:'同好推薦'});
    await expect(list).toBeVisible();
    await expectAligned();
    await page.getByRole('button',{name:'搜尋同好',exact:true}).click();
    const search=page.getByRole('searchbox',{name:'搜尋同好'});
    await search.fill('no-such-person');
    await expect(page.getByText('沒有符合的同好。')).toBeVisible();
    await expectAligned();
    await search.fill('20003');
    await expect(page.getByRole('button',{name:'查詢 QQ 成分'})).toBeVisible();
    await expectAligned();
    await search.press('Escape');
    await expect(list).toBeVisible();
    await expectAligned();
    await page.getByRole('button',{name:'番劇',exact:true}).click();
    await expect(page.getByRole('button',{name:'搜尋番劇同好'})).toBeVisible();
    await expectAligned();
  }
});

test('guest does not fetch recommendations',async({page})=>{
  const requests:string[]=[];
  page.on('request',req=>{if(req.url().includes('/music/matches'))requests.push(req.url());});
  await page.goto('/beta/people');
  await expect(page.locator('main').getByRole('link',{name:/登入/}).first()).toBeVisible();
  expect(requests).toEqual([]);
});

test('members without a saved profile stay in Beta to set it up',async({page,context})=>{
  await login(context);
  await page.route('**/api/v2/me/music',route=>route.fulfill({contentType:'application/json',body:'null'}));
  await page.goto('/beta/people?sort=familiar');
  await page.getByRole('link',{name:'設定我的成分'}).click();
  await expect(page).toHaveURL(origin+'/beta/me/music');
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page).toHaveURL(origin+'/beta/people?sort=familiar');
});
