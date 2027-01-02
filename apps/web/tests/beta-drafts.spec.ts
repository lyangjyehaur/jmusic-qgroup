import { test, expect } from './fixtures';
import { durableRows } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const drafts='/beta/activities/drafts';
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin}]);}
async function create(page:Page,name='Beta 草稿'){
  await page.goto('/beta/activities/new');
  await page.getByLabel('活動名稱',{exact:true}).fill(name);
  await page.getByLabel('地點',{exact:true}).fill('車站東口');
  await button(page,'活動日期').click();await page.getByLabel('輸入日期').fill('2099-12-12');await button(page,'完成').click();
  await button(page,'進階設定').click();await page.getByRole('switch',{name:'發布後同步到 QQ 群'}).click();
  await button(page,'建立活動草稿').click();await expect(page).toHaveURL(/\/beta\/activities\/drafts\/[a-f0-9]{16}\/edit$/);
  return new URL(page.url()).pathname.split('/')[4]!;
}

for(const width of [320,390,1280])test('Beta toast stays at the viewport top when a dialog opens at '+width+'px',async({page,context})=>{
  await login(context);
  if(width===320)await page.addInitScript(()=>{
    Object.defineProperty(HTMLElement.prototype,'showPopover',{value:undefined});
  });
  await page.setViewportSize({width,height:740});
  await create(page);
  await page.getByLabel('活動名稱').fill('提示位置驗證');
  await page.clock.install();
  await button(page,'保存活動草稿').click();
  const toast=page.locator('.beta-toasts');
  await expect(toast.getByRole('status')).toHaveText('活動草稿已保存。');
  const position=()=>toast.evaluate(el=>{
    const {top,left,width}=el.getBoundingClientRect();
    return [Math.round(top),Math.round(left+width/2)];
  });
  const initial=await position();
  expect(initial[0]).toBeLessThan(40);
  expect(initial[1]).toBe(width/2);
  await button(page,'活動日期').click();
  const dialog=page.getByRole('dialog',{name:'活動日期'});
  await expect(dialog.locator('.beta-toasts')).toBeVisible();
  await expect.poll(position,{timeout:1500}).toEqual(initial);
  await button(page,'取消選擇').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(position).toEqual(initial);
  await button(page,'活動日期').click();
  await expect(dialog.locator('.beta-toasts')).toBeVisible();
  await page.setViewportSize({width,height:330});
  await dialog.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await expect.poll(position).toEqual(initial);
  const close=toast.getByRole('button',{name:'關閉提示'});
  await close.focus();await expect(close).toBeFocused();
  await page.clock.fastForward(6000);
  await close.click();await expect(toast).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await button(page,'取消選擇').click();await expect(button(page,'活動日期')).toBeFocused();
});

test('hosted scans personal pages, excludes drafts and other organizers, and restores search and card focus',async({page,context})=>{
  await login(context);
  const seen:number[]=[];
  await page.route('**/api/v2/me/activities?*',async route=>{
    const response=await route.fetch({url:origin+'/api/v2/me/activities?page=1'}),result=await response.json(),event=result.events.find((e:{id:string})=>e.id==='listen');
    const number=Number(new URL(route.request().url()).searchParams.get('page'));seen.push(number);
    await route.fulfill({response,json:{...result,page:number,hasMore:number===1,events:number===1?
      Array.from({length:20},(_,i)=>({...event,id:'other-'+i,title:'其他人的活動 '+i,isOrganizer:false,myRegistration:'confirmed'})):
      [{...event,isOrganizer:true},{...event,id:'past',title:'我發起的往期活動',phase:'ended',estimatedOver:true,isOrganizer:true},{...event,id:'draft',phase:'draft',isOrganizer:true}]}});
  });
  await page.setViewportSize({width:320,height:720});await page.goto('/beta/activities?tab=hosted&q=車站');
  await expect(button(page,'我發起的')).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('link',{name:/週末一起聽日系音樂/})).toBeVisible();
  await expect(page.getByRole('link',{name:/我發起的往期活動/})).toBeVisible();
  await expect(page.getByRole('link',{name:/其他人的活動/})).toHaveCount(0);expect(seen).toEqual([1,2]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const card=page.getByRole('link',{name:/週末一起聽日系音樂/});await card.click();await button(page,'活動列表').click();
  await expect(page).toHaveURL(/tab=hosted&q=/);await expect(card).toBeFocused();await expect(page.locator('.beta-app .snap')).toHaveCount(0);
  await page.getByRole('link',{name:'活動草稿',exact:true}).click();await button(page,'活動列表').click();
  await expect(page).toHaveURL(/tab=hosted&q=/);await expect(page.getByRole('link',{name:'活動草稿',exact:true})).toBeFocused();
});

test('draft create, save, return, publish and deletion stay within Beta and use confirmation focus',async({page,context})=>{
  await login(context);await page.setViewportSize({width:320,height:720});const id=await create(page);
  await expect(button(page,'發布活動')).toBeEnabled();await expect(button(page,'保存活動草稿')).toBeDisabled();
  await page.getByLabel('活動名稱').fill('調整後的草稿');await expect(button(page,'發布活動')).toBeDisabled();
  await button(page,'保存活動草稿').click();await expect(page.getByText('活動草稿已保存。',{exact:true})).toBeVisible();
  await button(page,'活動草稿').click();await expect(page).toHaveURL(drafts);
  const row=page.getByRole('link',{name:/調整後的草稿/});await row.click();await button(page,'活動草稿').click();await expect(row).toBeFocused();
  await row.click();await button(page,'刪除活動草稿').click();await expect(page.getByRole('dialog',{name:'刪除活動草稿？'})).toHaveClass(/beta-dialog/);
  await button(page,'保留草稿').click();await expect(button(page,'刪除活動草稿')).toBeFocused();
  await button(page,'發布活動').click();await button(page,'返回修改').click();await expect(button(page,'發布活動')).toBeFocused();
  await button(page,'發布活動').click();await button(page,'確認發布').click();await expect(page).toHaveURL('/beta/activities/'+id);
  await expect(page.getByRole('heading',{name:'調整後的草稿',exact:true})).toBeVisible();
  await page.goto(drafts);await expect(page.getByRole('link',{name:/調整後的草稿/})).toHaveCount(0);
  const removed=await create(page,'刪除的 Beta 草稿');await button(page,'刪除活動草稿').click();await button(page,'確認刪除').click();
  await expect(page).toHaveURL(drafts);await expect(page.getByRole('link',{name:/刪除的 Beta 草稿/})).toHaveCount(0);
  expect((await durableRows(page)).some(row=>row.key.endsWith(':'+removed)&&row.raw!==null)).toBe(false);
});

test('draft list resumes the existing local creation record and preserves pending input on departure',async({page,context})=>{
  await login(context);await page.goto('/beta/activities/new');await page.getByLabel('活動名稱').fill('本機唱歌草稿');
  await page.getByRole('link',{name:'活動草稿',exact:true}).click();await button(page,'保留原稿並離開').click();
  const local=page.getByRole('link',{name:/本機唱歌草稿/});await expect(local).toContainText('本機草稿');await local.click();
  await expect(page.getByRole('region',{name:'本機草稿'})).toBeVisible();await button(page,'繼續編輯').click();await expect(page.getByLabel('活動名稱')).toHaveValue('本機唱歌草稿');
  await button(page,'活動草稿').click();await button(page,'保留原稿並離開').click();
  await expect(local).toBeFocused();
  await local.click();await button(page,'捨棄草稿').click();await button(page,'確認捨棄').click();await button(page,'活動草稿').click();await expect(local).toHaveCount(0);
});

test('an unreadable saved reply preserves the request and reason across reload',async({page,context})=>{
  await login(context);const id=await create(page),keys:string[]=[],bodies:unknown[]=[];
  await page.route('**/api/v2/activities/'+id+'/draft',async route=>{
    if(route.request().method()!=='PUT')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());
    const response=await route.fetch();await route.fulfill(keys.length===1?{response,body:'{'}:{response});
  });
  await page.getByLabel('活動名稱').fill('重試草稿');await button(page,'進階設定').click();await page.getByLabel('修改原因（選填）').fill('調整集合');
  await button(page,'保存活動草稿').click();await expect(button(page,'重試保存草稿')).toBeVisible();await expect(page.getByLabel('活動名稱')).toBeDisabled();
  page.on('dialog',dialog=>void dialog.accept());await page.reload();await button(page,'重試保存草稿').click();
  await expect(page.getByText('活動草稿已保存。',{exact:true})).toBeVisible();expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);
  await expect(page.getByLabel('活動名稱')).toHaveValue('重試草稿');
});

for(const publish of [false,true])test(`unknown ${publish?'publication':'removal'} recovers its receipt inside Beta without another write`,async({page,context})=>{
  await login(context);const id=await create(page),path=publish?'publish':'remove';let writes=0;
  await page.route('**/api/v2/activities/'+id+'/draft/'+path,async route=>{writes++;const response=await route.fetch();await route.fulfill({response,body:'{'});});
  await button(page,publish?'發布活動':'刪除活動草稿').click();await button(page,publish?'確認發布':'確認刪除').click();
  await expect(button(page,publish?'重試發布':'重試刪除草稿')).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();
  await button(page,publish?'查詢發布結果':'查詢刪除結果').click();await expect(page).toHaveURL(publish?'/beta/activities/'+id:drafts);expect(writes).toBe(1);
});

test('a revision conflict keeps local input while the Beta comparison shows the current saved draft',async({page,context,browser})=>{
  await login(context);const id=await create(page),remote=await browser.newContext({baseURL:origin});await login(remote);
  try{
    await page.getByLabel('活動名稱').fill('本機修改');const other=await remote.newPage();await other.goto(drafts+'/'+id+'/edit');await other.getByLabel('活動名稱').fill('另一裝置修改');
    await button(other,'保存活動草稿').click();await expect(other.getByText('活動草稿已保存。',{exact:true})).toBeVisible();
    await button(page,'保存活動草稿').click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();
    await button(page,'核對目前安排，保留輸入').click();const dialog=page.getByRole('dialog',{name:'目前已保存的活動安排'});await expect(dialog).toContainText('另一裝置修改');
    await page.keyboard.press('Escape');await expect(button(page,'核對目前安排，保留輸入')).toBeFocused();await expect(page.getByLabel('活動名稱')).toHaveValue('本機修改');
    await button(page,'保存活動草稿').click();await expect(page.getByText('活動草稿已保存。',{exact:true})).toBeVisible();
  }finally{await remote.close();}
});

test('draft viewing honors existing edit and owner capabilities',async({page,context})=>{
  await login(context);let writes=0;page.on('request',request=>{if(['POST','PUT'].includes(request.method())&&request.url().includes('/draft'))writes++;});
  await page.route('**/api/v2/activities/draft/draft',async route=>{const response=await route.fetch(),draft=await response.json();await route.fulfill({response,json:{...draft,isOwner:false,canEdit:false,canRemove:false}});});
  await page.goto(drafts+'/draft/edit');await expect(page.getByLabel('活動名稱')).toBeDisabled();await expect(button(page,'發布活動')).toHaveCount(0);await expect(button(page,'刪除活動草稿')).toHaveCount(0);expect(writes).toBe(0);
  await page.unroute('**/api/v2/activities/draft/draft');
  await page.route('**/api/v2/activities/draft/draft',async route=>{const response=await route.fetch(),draft=await response.json();await route.fulfill({response,json:{...draft,isOwner:false,canEdit:true,canRemove:false}});});
  await page.reload();await expect(page.getByLabel('活動名稱')).toBeEnabled();await button(page,'進階設定').click();
  await expect(page.getByRole('combobox',{name:'可見性'})).toBeDisabled();await expect(page.getByRole('switch',{name:'發布後同步到 QQ 群'})).toBeDisabled();
  await expect(button(page,'退出期限')).toBeDisabled();
});

test('draft pagination preserves URL and restores the selected row on return',async({page,context})=>{
  await login(context);
  await page.route('**/api/v2/me/activity-drafts?*',async route=>{
    const response=await route.fetch({url:origin+'/api/v2/me/activity-drafts?page=1'}),result=await response.json(),number=Number(new URL(route.request().url()).searchParams.get('page'));
    await route.fulfill({response,json:{...result,page:number,hasMore:number===1,drafts:result.drafts.map((draft:unknown)=>({...draft as object,title:number===1?'第一頁草稿':'第二頁草稿'}))}});
  });
  await page.goto(drafts+'?keep=1');await button(page,'下一頁').click();await expect(page).toHaveURL(/keep=1&page=2/);
  const row=page.getByRole('link',{name:/第二頁草稿/});await row.click();await button(page,'活動草稿').click();await expect(page).toHaveURL(/keep=1&page=2/);await expect(row).toBeFocused();
  await button(page,'上一頁').click();await expect(page).toHaveURL(drafts+'?keep=1');
});

test('a scrolled draft list returns to the same row and position',async({page,context})=>{
  await login(context);await page.setViewportSize({width:390,height:720});
  await page.route('**/api/v2/me/activity-drafts?*',async route=>{
    const response=await route.fetch(),result=await response.json(),draft=result.drafts[0];
    await route.fulfill({response,json:{...result,drafts:[...Array.from({length:18},(_,i)=>({...draft,id:'before-'+i,title:'較前的草稿 '+i})),{...draft,title:'返回這份草稿'}]}});
  });
  await page.goto(drafts);const row=page.getByRole('link',{name:/返回這份草稿/});await row.scrollIntoViewIfNeeded();
  const y=await page.evaluate(()=>scrollY);expect(y).toBeGreaterThan(500);await row.click();await button(page,'活動草稿').click();
  await expect(row).toBeFocused();await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(y-2);await expect.poll(()=>page.evaluate(()=>scrollY)).toBeLessThan(y+2);
});

test('private draft login keeps its complete Beta return destination',async({page})=>{
  await page.goto(drafts+'?page=2#saved');await expect(page.getByRole('heading',{name:'請先登入',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'前往登入',exact:true})).toHaveAttribute('href','/beta/login?returnTo='+encodeURIComponent(drafts+'?page=2#saved'));
});

test('drafts opened from the composer name the correct return destination',async({page,context})=>{
  await login(context);await page.goto('/beta/activities/new');
  await page.getByRole('link',{name:'活動草稿',exact:true}).click();
  await button(page,'返回發起活動').click();await expect(page).toHaveURL('/beta/activities/new');
});

test('repeat from activity keeps the original arrangement but requires a fresh schedule',async({page,context})=>{
  await login(context);
  await page.setViewportSize({width:320,height:720});
  await page.goto('/beta/activities/listen');
  const more=button(page,'更多活動內容');
  await more.click();
  await page.getByRole('link',{name:'再辦一次'}).click();
  await expect(page).toHaveURL('/beta/activities/new?copyFrom=listen');
  const title=page.getByLabel('活動名稱',{exact:true});
  await expect(title).toHaveValue('週末一起聽日系音樂');
  await expect(button(page,'活動日期')).toHaveText('請選擇');
  await expect(button(page,'開始時間')).toHaveText('請選擇');
  await expect(page.getByRole('link',{name:'舊版',exact:true})).toHaveAttribute('href','/activities/new?copyFrom=listen');
  await button(page,'返回活動').click();
  await expect(more).toBeFocused();
  await page.goto('/beta/activities/new');
  await button(page,'再辦一次').click();
  const source=page.getByRole('dialog').getByRole('link',{name:/週末一起聽日系音樂/});
  await expect(source).toBeVisible();
  await source.click();
  await expect(title).toHaveValue('週末一起聽日系音樂');
  await title.fill('只沿用安排');
  await expect.poll(async()=>JSON.stringify(await durableRows(page))).toContain('只沿用安排');
  page.on('dialog',dialog=>void dialog.accept());
  await page.reload();
  await button(page,'繼續編輯').click();
  await expect(title).toHaveValue('只沿用安排');
  await button(page,'活動日期').click();await page.getByLabel('輸入日期').fill('2099-12-12');await button(page,'完成').click();
  await button(page,'開始時間').click();await button(page,'下午').click();await button(page,'完成').click();
  await button(page,'進階設定').click();await page.getByRole('switch',{name:'發布後同步到 QQ 群'}).click();
  await button(page,'建立活動草稿').click();
  await expect(page).toHaveURL(/\/beta\/activities\/drafts\/[a-f0-9]{16}\/edit$/);
  await expect(title).toHaveValue('只沿用安排');
  await page.goto('/beta/activities/new');
  await expect(title).toHaveValue('');
});

test('repeat never substitutes an unrelated draft for an inaccessible activity',async({page,context})=>{
  await login(context);
  await page.goto('/beta/activities/new?copyFrom=missing');
  await expect(button(page,'重新讀取')).toBeVisible();
  await expect(page.getByLabel('活動名稱',{exact:true})).toHaveCount(0);
});
