import { test, expect } from './fixtures';
import { selectControl } from './kimi-controls';

test('switching browse periods resets an incompatible status and empty filters can be cleared',async({page})=>{
  await page.goto('/activities');
  await selectControl(page.getByRole('combobox',{name:'篩選活動狀態',exact:true}),'ended');
  await expect(page.getByRole('button',{name:'清除搜尋與篩選',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'往期與歸檔',exact:true}).click();await expect(page).toHaveURL('/activities?period=history');
  await page.getByRole('link',{name:'近期活動',exact:true}).click();
  await page.getByRole('searchbox',{name:'搜尋活動或地點',exact:true}).fill('沒有這個活動');
  await page.getByRole('searchbox',{name:'搜尋活動或地點',exact:true}).press('Enter');
  await page.getByRole('button',{name:'清除搜尋與篩選',exact:true}).click();
  await expect(page).toHaveURL('/activities');await expect(page.getByRole('link',{name:'週末一起聽日系音樂',exact:true})).toBeVisible();
});

test('pagination reveals and focuses the replacement list on mobile',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let original: Record<string,unknown>;
  await page.route('**/api/v2/activities?*',async route=>{
    const response=await route.fetch(),data=await response.json(),pageNumber=Number(new URL(route.request().url()).searchParams.get('page')??1);
    original ??= data.events[0];
    await route.fulfill({response,json:{...data,page:pageNumber,total:40,hasMore:pageNumber===1,events:Array.from({length:20},(_,index)=>({...original,id:'page-'+pageNumber+'-'+index,title:'分頁活動 '+pageNumber+'-'+index}))}});
  });
  await page.goto('/activities');const next=page.getByRole('button',{name:'下一頁',exact:true});await next.scrollIntoViewIfNeeded();
  expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(500);await next.click();
  const list=page.getByRole('region',{name:'活動列表',exact:true});await expect(list.getByRole('link',{name:'分頁活動 2-0',exact:true})).toBeVisible();
  await expect(list).toBeFocused();expect((await list.boundingBox())!.y).toBeGreaterThanOrEqual(0);expect((await list.boundingBox())!.y).toBeLessThan(130);
});

test.describe('poll card navigation',()=>{
  test.use({pollExamples:true});
  test('the complete poll row is clickable and keeps one keyboard link',async({page})=>{
    await page.setViewportSize({width:320,height:740});await page.goto('/time-polls');
    const row=page.locator('.time-poll-row').first();await expect(row.getByRole('link')).toHaveCount(1);
    const target=await row.getByRole('link').getAttribute('href');const box=await row.boundingBox();
    await row.click({position:{x:box!.width-8,y:box!.height-8}});await expect(page).toHaveURL(new RegExp(target!+'$'));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
});
