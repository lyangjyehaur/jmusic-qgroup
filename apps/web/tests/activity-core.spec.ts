import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';
import { damageDraft, durableRows } from './draft-helpers';

const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
async function login(context:BrowserContext,user='alice'){
  await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function headers(context:BrowserContext){
  const viewer=await(await context.request.get('/api/v2/session')).json();
  return {Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()};
}
async function published(context:BrowserContext,capacity=1){
  await login(context);
  const response=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{publish:true,confirm:true,acceptConditions:true,values:{title:'活動核心流程',category:'聚餐',location:'原地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-12T21:00:00+08:00',capacity,feePolicy:'按實際人數分攤'}}});
  expect(response.status()).toBe(200);return (await response.json()).id as string;
}
test('waitlist review can be cancelled without registering and explicitly confirms the allocation',async({page,context})=>{
  const id=await published(context);await login(context,'bob');let writes=0;
  page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/registration'))writes++;});
  await page.goto('/activities/'+id);await page.getByRole('button',{name:'本人加入候補',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'確認加入候補',exact:true});
  await expect(dialog).toContainText('這次只加入候補');await expect(dialog).toContainText('按實際人數分攤');expect(writes).toBe(0);
  await dialog.getByRole('button',{name:'返回修改',exact:true}).click();await expect(dialog).toHaveCount(0);expect(writes).toBe(0);
  expect((await(await context.request.get('/api/v2/activities/'+id+'/registration',{headers:await headers(context)})).json()).selfRegistered).toBe(false);
  await page.getByRole('button',{name:'本人加入候補',exact:true}).click();await dialog.getByRole('button',{name:'確認加入候補',exact:true}).click();
  await expect(page.getByRole('heading',{name:'候補第 1 位',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'我的報名'})).toContainText('尚未取得正式名額');expect(writes).toBe(1);
});
test('the server allocation requires waitlist review even when the displayed activity still has space',async({page,context})=>{
  const id=await published(context);await login(context,'bob');let writes=0;
  await page.route('**/api/v2/activities/'+id,async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),confirmed:0,waiting:0}});});
  page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/registration'))writes++;});
  await page.goto('/activities/'+id);await page.getByRole('button',{name:'本人報名',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'確認加入候補',exact:true})).toBeVisible();expect(writes).toBe(0);
});
test('full signup opens waitlist review and an unreadable submission reuses the original request after reload',async({page,context})=>{
  const id=await published(context);await login(context,'bob');const keys:string[]=[],bodies:unknown[]=[];
  await page.route('**/api/v2/activities/'+id+'/registration',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());
    const response=await route.fetch();await route.fulfill(keys.length===1?{response,body:'{'}:{response});
  });
  await page.goto('/activities/'+id+'/signup');await page.getByRole('button',{name:'本人報名',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'確認加入候補',exact:true});await expect(dialog).toBeVisible();expect(keys).toHaveLength(0);
  await dialog.getByRole('button',{name:'確認加入候補',exact:true}).click();await expect(page.getByRole('button',{name:'確認報名操作結果',exact:true})).toBeVisible();
  page.on('dialog',d=>void d.accept());await page.reload();await page.getByRole('button',{name:'確認報名操作結果',exact:true}).click();
  await expect(page).toHaveURL('/activities/'+id);await expect(page.getByRole('heading',{name:'候補第 1 位',exact:true})).toBeVisible();
  await expect(page.getByText('已加入候補，尚未取得正式名額。',{exact:true})).toBeVisible();
  expect(keys).toHaveLength(2);expect(keys[1]).toBe(keys[0]);expect(bodies[1]).toEqual(bodies[0]);
});
test('a confirmed arrangement save survives failed refresh and reload with no second write',async({page,context})=>{
  const id=await published(context);let writes=0,failRead=false;
  await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{
    if(route.request().method()==='PUT'){writes++;const response=await route.fetch();failRead=true;return route.fulfill({response});}
    if(failRead){failRead=false;return route.fulfill({status:503,json:{code:'TEST_UNAVAILABLE',message:'暫時無法讀取'}});}
    return route.continue();
  });
  await page.goto('/activities/'+id+'/arrangements');await page.getByLabel('地點',{exact:true}).fill('新的地點');
  await page.getByLabel('修改原因（重要安排或管理員協助必填）',{exact:true}).fill('更換場地');
  await page.getByRole('button',{name:'保存活動安排',exact:true}).click();
  await expect(page.getByText('活動安排已保存，但未能更新畫面。請按「重新讀取已保存安排」。',{exact:true})).toBeVisible();
  const rows=await durableRows(page);expect(rows.some(row=>row.key.includes('arrangements:')&&JSON.parse(row.raw).pending?.result?.id===id)).toBe(true);
  page.on('dialog',d=>void d.accept());await page.reload();await page.getByRole('button',{name:'重新讀取已保存安排',exact:true}).click();
  await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();expect(writes).toBe(1);
  await expect(page.getByLabel('地點',{exact:true})).toHaveValue('新的地點');
  await page.getByRole('button',{name:'完成，返回活動',exact:true}).click();await expect(page).toHaveURL('/activities/'+id);
});
test('an oversized restored reason is rejected before persisting a pending command or sending a request',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/arrangements'))writes++;});
  await page.goto('/activities/'+id+'/arrangements');await page.getByLabel('地點',{exact:true}).fill('修改地點');
  // Simulate an older local draft that allowed 400 characters.
  await expect.poll(async()=>(await durableRows(page)).some(row=>row.key.includes('arrangements:'))).toBe(true);
  const raw=JSON.parse((await durableRows(page)).find(row=>row.key.includes('arrangements:'))!.raw);raw.reason='原'.repeat(201);
  await damageDraft(page,'arrangements:',JSON.stringify(raw));page.on('dialog',d=>void d.accept());await page.reload();
  await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();
  await page.getByRole('button',{name:'保存活動安排',exact:true}).click();
  await expect(page.getByText('修改原因最多 200 字，請縮短後再保存。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  expect((await durableRows(page)).filter(row=>row.key.includes('arrangements:')).every(row=>!JSON.parse(row.raw).pending)).toBe(true);
});
test('authoring exposes capacity and fees while the overview keeps optional management and empty rooms out of the main flow',async({page,context})=>{
  await login(context);await page.goto('/activities/new');
  await expect(page.getByLabel('人數上限',{exact:true})).toBeHidden();await expect(page.getByLabel('費用規則',{exact:true})).toBeHidden();await page.getByRole('button',{name:'名額、費用與注意事項',exact:true}).click();await expect(page.getByLabel('費用規則',{exact:true})).toBeVisible();
  await expect(page.getByLabel('可見性',{exact:true})).not.toBeVisible();
  const id=await published(context);await page.goto('/activities/'+id);
  await expect(page.getByRole('link',{name:'編輯活動安排',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'暫停報名',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'取消活動',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'包間安排',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'更多活動操作',exact:true}).click();
  await page.getByRole('link',{name:'分房',exact:true}).click();await expect(page.getByRole('region',{name:'包間安排',exact:true})).toContainText('尚未安排包間');
});
