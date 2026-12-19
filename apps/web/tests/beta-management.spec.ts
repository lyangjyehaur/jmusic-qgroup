import { test, expect } from './fixtures';
import { damageDraft, denyDraftWrites, durableRows } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const management=(page:Page)=>page.getByRole('region',{name:'活動管理',exact:true});
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const session=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':session.scope,'X-CSRF-Token':session.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function published(context:BrowserContext){
  await login(context);
  const response=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{values:{title:'Beta 管理活動',category:'约K',location:'原地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:5,feePolicy:'原費用'}}});
  expect(response.status()).toBe(200);const draft=await response.json();
  expect((await context.request.post('/api/v2/activities/'+draft.id+'/draft/publish',{headers:await headers(context),data:{revision:draft.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);
  return draft.id as string;
}
async function current(context:BrowserContext,id:string,kind='lifecycle'){const response=await context.request.get('/api/v2/activities/'+id+'/'+kind,{headers:await headers(context)});expect(response.status()).toBe(200);return response.json();}
async function change(context:BrowserContext,id:string,action='start'){const state=await current(context,id);expect((await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:state.revision,action,reason:'另一裝置操作',confirm:true}})).status()).toBe(200);}
async function openCancel(page:Page,id:string){await page.goto('/beta/activities/'+id);await management(page).getByRole('button',{name:'取消活動',exact:true}).click();await expect(page.getByRole('dialog',{name:'取消活動',exact:true})).toBeVisible();await expect(button(page,'確認取消活動')).toBeEnabled();}
async function reason(page:Page,value:string){await page.getByLabel('原因（必填）',{exact:true}).fill(value);}

test('editing saves arrangements and returns to the same detail position and focus on a narrow screen',async({page,context})=>{
  const id=await published(context);await page.setViewportSize({width:320,height:600});
  await page.goto('/beta/activities/'+id);const edit=management(page).getByRole('link',{name:'編輯活動',exact:true});await edit.scrollIntoViewIfNeeded();
  const y=await page.evaluate(()=>scrollY);await edit.click();await expect(page).toHaveURL('/beta/activities/'+id+'/edit');
  await expect(page.getByRole('heading',{name:'編輯活動',exact:true})).toBeVisible();await expect(button(page,'發布活動')).toHaveCount(0);
  await page.getByLabel('地點',{exact:true}).fill('新的集合地點');await button(page,'保存活動安排').click();
  await expect(page.getByText('重要安排變更請填寫原因，參加者需要重新確認',{exact:true})).toBeVisible();
  await expect(page.getByLabel('地點',{exact:true})).toHaveValue('新的集合地點');await page.getByLabel('修改原因（選填）',{exact:true}).fill('更換集合地點');
  await button(page,'保存活動安排').click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();
  const conditions=await current(context,id,'conditions');expect(conditions.history.map((item:{version:number})=>item.version)).toEqual([2,1]);
  expect((await current(context,id,'roster')).participants).toHaveLength(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await button(page,'完成，返回活動').click();await expect(page).toHaveURL('/beta/activities/'+id);await expect(edit).toBeFocused();
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThanOrEqual(y-2);await expect.poll(()=>page.evaluate(()=>scrollY)).toBeLessThanOrEqual(y+2);
  await expect(page.locator('.info')).toContainText('新的集合地點');
});

test('a lost arrangement reply retries the original request across reload without another arrangement version',async({page,context})=>{
  const id=await published(context),keys:string[]=[],bodies:unknown[]=[];
  await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{if(route.request().method()!=='PUT')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill(keys.length===1?{response,body:'{'}:{response});});
  await page.goto('/beta/activities/'+id+'/edit');await page.getByLabel('地點',{exact:true}).fill('原請求地點');await button(page,'進階設定').click();await page.getByLabel('修改原因（選填）',{exact:true}).fill('原請求原因');
  await button(page,'保存活動安排').click();await expect(button(page,'重試保存安排')).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();
  await expect(page.getByLabel('地點',{exact:true})).toBeDisabled();await button(page,'重試保存安排').click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();
  expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);expect((await current(context,id,'conditions')).history.map((item:{version:number})=>item.version)).toEqual([2,1]);
  await button(page,'完成，返回活動').click();await expect(page).toHaveURL('/beta/activities/'+id);
});

test('an arrangement conflict retains input and opens the existing Beta comparison',async({page,context})=>{
  const id=await published(context);await page.goto('/beta/activities/'+id+'/edit');await page.getByLabel('活動名稱',{exact:true}).fill('本機名稱');
  const saved=await current(context,id,'arrangements');expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context),data:{revision:saved.revision,values:{...saved.values,title:'另一裝置名稱'},reason:''}})).status()).toBe(200);
  await button(page,'保存活動安排').click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();
  await button(page,'核對目前安排，保留輸入').click();await expect(page.getByRole('dialog',{name:'目前已保存的活動安排'})).toContainText('另一裝置名稱');await page.keyboard.press('Escape');await expect(button(page,'核對目前安排，保留輸入')).toBeFocused();await expect(page.getByLabel('活動名稱',{exact:true})).toHaveValue('本機名稱');
  await button(page,'保存活動安排').click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();
});

test('participant access cannot edit or cancel, and owner-only controls retain their restrictions',async({page,context})=>{
  const id=await published(context);await login(context,'bob');await page.goto('/beta/activities/'+id);await expect(management(page)).toHaveCount(0);
  await page.goto('/beta/activities/'+id+'/edit');await expect(page.getByLabel('活動名稱',{exact:true})).toBeDisabled();await expect(button(page,'保存活動安排')).toBeDisabled();await expect(page.getByText('目前不能修改活動安排；請核對活動狀態與管理權限。',{exact:true})).toBeVisible();
  await login(context);await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{const response=await route.fetch(),arrangements=await response.json();await route.fulfill({response,json:{...arrangements,isOwner:false,canEdit:true}});});
  await page.reload();await expect(page.getByLabel('活動名稱',{exact:true})).toBeEnabled();await button(page,'進階設定').click();await expect(page.getByLabel('費用規則',{exact:true})).toBeDisabled();await expect(page.getByRole('combobox',{name:'可見性'})).toBeDisabled();await expect(button(page,'退出期限')).toBeDisabled();
});

test('cancel is explicit, retains an unsent reason on Escape and returns focus to its trigger',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/lifecycle'))writes++;});
  await page.setViewportSize({width:320,height:720});await openCancel(page,id);expect(writes).toBe(0);await button(page,'確認取消活動').click();await expect(page.getByText('此操作必須填寫原因。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  await reason(page,'先保留未提交原因');await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(management(page).getByRole('button',{name:'取消活動',exact:true})).toBeFocused();
  await management(page).getByRole('button',{name:'取消活動',exact:true}).click();await expect(page.getByLabel('原因（必填）',{exact:true})).toHaveValue('先保留未提交原因');
  await expect(button(page,'確認取消活動')).toBeEnabled();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await button(page,'確認取消活動').click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page).toHaveURL('/beta/activities/'+id);await expect(page.getByRole('heading',{name:'活動已取消',exact:true})).toBeVisible();await expect(page.locator('.info h1')).toBeFocused();expect(writes).toBe(1);
  expect((await current(context,id,'roster')).participants).toHaveLength(1);expect((await current(context,id)).cancellationReason).toBe('先保留未提交原因');expect((await current(context,id,'settlement')).bill).toBeNull();
});

test('a lost cancellation result remains reachable after reload and replays only its original transition',async({page,context})=>{
  const id=await published(context),keys:string[]=[],bodies:unknown[]=[];
  await page.route('**/api/v2/activities/'+id+'/lifecycle',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill(keys.length===1?{response,body:'{'}:{response});});
  await openCancel(page,id);await reason(page,'原取消原因');await button(page,'確認取消活動').click();await expect(button(page,'重試取消活動')).toBeVisible();const first=await current(context,id);
  page.on('dialog',dialog=>void dialog.accept());await page.reload();await management(page).getByRole('button',{name:'重試取消活動',exact:true}).click();await expect(page.getByLabel('原因（必填）',{exact:true})).toHaveValue('原取消原因');await expect(page.getByLabel('原因（必填）',{exact:true})).toBeDisabled();
  await page.getByRole('dialog').getByRole('button',{name:'重試取消活動',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);const second=await current(context,id);expect(second.revision).toBe(first.revision);expect(second.cancellationReason).toBe(first.cancellationReason);
});

test('a stale cancellation preserves its reason and requires checking the actual new state',async({page,context})=>{
  const id=await published(context);await openCancel(page,id);await reason(page,'保留的取消原因');await change(context,id);await button(page,'確認取消活動').click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();
  await button(page,'核對最新狀態，保留輸入').click();await expect(page.getByRole('dialog')).toContainText('目前狀態：實際進行中');await expect(page.getByLabel('原因（必填）',{exact:true})).toHaveValue('保留的取消原因');await button(page,'確認取消活動').click();await expect(page.getByRole('heading',{name:'活動已取消',exact:true})).toBeVisible();
});

test('Beta does not replay a different retained lifecycle action',async({page,context})=>{
  const id=await published(context);let writes=0;await page.route('**/api/v2/activities/'+id+'/lifecycle',async route=>{if(route.request().method()!=='POST')return route.continue();writes++;const response=await route.fetch();await route.fulfill({response,body:'{'});});
  await page.goto('/activities/'+id+'/lifecycle?preset=pause');await button(page,'確認暫停報名').click();await expect(button(page,'重試狀態變更')).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.goto('/beta/activities/'+id);await management(page).getByRole('button',{name:'取消活動',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('已保留另一項未完成操作：暫停報名');await expect(button(page,'確認取消活動')).toHaveCount(0);await expect(page.getByRole('dialog').getByRole('button',{name:'重試取消活動',exact:true})).toHaveCount(0);expect(writes).toBe(1);
});

test('storage failure and damaged cancellation drafts preserve evidence and block sending',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/lifecycle'))writes++;});await openCancel(page,id);await reason(page,'保存失敗原因');await denyDraftWrites(page,'lifecycle:');await button(page,'確認取消活動').click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const clean=await context.newPage();try{
    clean.on('dialog',dialog=>void dialog.accept());await openCancel(clean,id);await damageDraft(clean,'lifecycle:','damaged Beta cancellation');await clean.reload();await management(clean).getByRole('button',{name:'核對取消原稿',exact:true}).click();await expect(button(clean,'確認取消活動')).toBeDisabled();await button(clean,'保全原稿後繼續').click();expect((await durableRows(clean,'versions')).map(row=>row.raw)).toContain('damaged Beta cancellation');await expect(button(clean,'確認取消活動')).toBeEnabled();expect(writes).toBe(0);
  }finally{await clean.close();}
});

test('an account switch cannot submit the original cancellation',async({page,context})=>{
  const id=await published(context);await openCancel(page,id);await reason(page,'原帳號原因');await login(context,'bob');await button(page,'確認取消活動').click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();expect((await current(context,id)).lifecycle).toBe('scheduled');page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(management(page)).toHaveCount(0);
});
