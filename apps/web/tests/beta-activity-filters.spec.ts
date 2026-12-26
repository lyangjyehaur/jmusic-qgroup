import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const status=(page:Page)=>page.getByRole('combobox',{name:'篩選活動狀態'});
async function select(page:Page,label:string){
  await status(page).click();await page.getByRole('option',{name:label,exact:true}).click();
}

test('status queries start at page one and use the server filtered collection',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin}]);
  const seen:{page:number;status:string}[]=[];
  await page.route('**/api/v2/activities?*',async route=>{
    const query=new URL(route.request().url()).searchParams;
    const number=Number(query.get('page')),filter=query.get('status')!;seen.push({page:number,status:filter});
    const response=await route.fetch({url:origin+'/api/v2/activities?page=1'}),result=await response.json();
    const event=result.events.find((e:{id:string})=>e.id==='listen');
    await route.fulfill({response,json:{...result,page:number,hasMore:filter==='all'&&number===1,
      events:filter==='all'?[{...event,id:'page-'+number,title:'一般活動 '+number}]:[{...event,title:'篩選後才出現的活動',registrationOpen:false}]}});
  });
  await page.goto('/beta/activities');
  await page.getByRole('button',{name:'更多活動',exact:true}).click();
  await expect(page.getByRole('link',{name:/一般活動 2/})).toBeVisible();
  await select(page,'未開放報名');
  await expect(page.getByRole('link',{name:/篩選後才出現的活動/})).toBeVisible();
  await expect(page.getByRole('link',{name:/一般活動/})).toHaveCount(0);
  expect(seen).toEqual([{page:1,status:'all'},{page:2,status:'all'},{page:1,status:'paused'}]);
});

test('personal search and status survive detail, back and reload',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin}]);
  const seen:string[]=[];
  page.on('request',request=>{if(request.url().includes('/api/v2/me/activities?'))seen.push(request.url());});
  const list='/beta/activities?tab=hosted&q='+encodeURIComponent('週末')+'&status=open&keep=1#saved';
  await page.goto(list);
  await expect(status(page)).toHaveText('報名中');
  const card=page.getByRole('link',{name:/週末一起聽日系音樂/});
  await card.click();await page.getByRole('button',{name:'活動列表',exact:true}).click();
  await expect(page).toHaveURL(origin+list);await expect(card).toBeFocused();
  await page.reload();await expect(card).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveValue('週末');
  await expect(status(page)).toHaveText('報名中');
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every(url=>new URL(url).searchParams.get('status')==='open')).toBe(true);
});

test('scope options retain compatible status and clear incompatible or empty filters',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin}]);
  await page.goto('/beta/activities?status=open&keep=1#saved');
  await page.getByRole('button',{name:'已報名',exact:true}).click();
  await expect(status(page)).toHaveText('報名中');
  await expect(page).toHaveURL(/status=open&keep=1&tab=mine#saved$/);
  await page.getByRole('button',{name:'往期',exact:true}).click();
  await expect(status(page)).toHaveText('全部狀態');
  await expect(page).toHaveURL(/keep=1&tab=past#saved$/);
  await status(page).click();
  await expect(page.getByRole('option',{name:'報名中',exact:true})).toHaveCount(0);
  await expect(page.getByRole('option',{name:'已歸檔',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/beta/activities?tab=hosted&q=不存在的活動&status=full&keep=1#saved');
  await expect(page.getByText('找不到符合的活動',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'清除篩選',exact:true}).click();
  await expect(page).toHaveURL(origin+'/beta/activities?tab=hosted&keep=1#saved');
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(status(page)).toHaveText('全部狀態');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.goto('/beta/activities?status=invalid');
  await expect(status(page)).toHaveText('全部狀態');
  await expect(page.getByRole('link',{name:/週末一起聽日系音樂/})).toBeVisible();
});

test('narrow filters and keyboard menu keep search independent',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin}]);
  await page.setViewportSize({width:320,height:680});
  await page.goto('/beta/activities?status=open');
  await page.getByRole('button',{name:'搜尋活動',exact:true}).click();
  await page.keyboard.type('/');await expect(page.getByRole('searchbox')).toHaveValue('/');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'搜尋活動',exact:true})).toBeFocused();
  await expect(status(page)).toHaveText('報名中');
  await status(page).focus();await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('listbox',{name:'篩選活動狀態'})).toBeVisible();
  await page.keyboard.press('Escape');await expect(status(page)).toBeFocused();
  await select(page,'未開放報名');
  await expect(status(page)).toHaveText('未開放報名');
  await expect(status(page)).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.getByRole('button',{name:'搜尋活動',exact:true}).click();
  const search=await page.getByRole('searchbox').boundingBox();expect(search!.width).toBeGreaterThan(50);
  await status(page).click();
  const popup=await page.getByRole('listbox',{name:'篩選活動狀態'}).boundingBox();
  expect(popup!.x).toBeGreaterThanOrEqual(0);expect(popup!.x+popup!.width).toBeLessThanOrEqual(320);
  await page.keyboard.press('Escape');
});

test('the compact toolbar keeps a visible first card and removes status independently',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin}]);
  await page.setViewportSize({width:320,height:640});
  await page.goto('/beta/activities');
  const first=page.locator('.slot .card').first();
  await expect(first).toBeVisible();
  expect((await first.boundingBox())!.y).toBeLessThan(220);
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.keyboard.press('/');
  await page.getByRole('searchbox').fill('週末');
  await expect(page).toHaveURL(/q=/);
  await select(page,'報名中');
  await page.locator('.beta-clear-status').click();
  await expect(page.getByRole('searchbox')).toHaveValue('週末');
  await expect(status(page)).toBeFocused();
  await expect(page).not.toHaveURL(/status=/);
});
