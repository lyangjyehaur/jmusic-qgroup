import { test, expect } from './fixtures';
import { denyDraftWrites, damageDraft } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const management=(page:Page)=>page.getByRole('region',{name:'活動管理',exact:true});
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const session=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':session.scope,'X-CSRF-Token':session.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function published(context:BrowserContext,minimumParticipants=3){
  await login(context);
  const response=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{values:{title:'Beta 狀態活動',category:'约K',location:'原地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:5,minimumParticipants,feePolicy:'原費用'}}});
  expect(response.status()).toBe(200);const draft=await response.json();
  expect((await context.request.post('/api/v2/activities/'+draft.id+'/draft/publish',{headers:await headers(context),data:{revision:draft.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);
  return draft.id as string;
}
async function current(context:BrowserContext,id:string){const response=await context.request.get('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context)});expect(response.status()).toBe(200);return response.json();}
async function change(context:BrowserContext,id:string,action:string){const state=await current(context,id);expect((await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:state.revision,action,reason:'另一裝置操作',confirm:true}})).status()).toBe(200);}
async function open(page:Page,label:string){await button(page,'更多活動操作').click();await button(page,label).click();await expect(page.getByRole('dialog',{name:label,exact:true})).toBeVisible();}

test('organizer completes formation, registration switches, actual times and archive within Beta',async({page,context})=>{
  const id=await published(context),writes:string[]=[];page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/lifecycle'))writes.push(request.postData()!);});
  await page.setViewportSize({width:320,height:720});await page.goto('/beta/activities/'+id+'?view=overview');
  await open(page,'確認成團');expect(writes).toHaveLength(0);await button(page,'確認成團').click();
  await expect(page.getByText('此操作必須填寫原因。',{exact:true})).toBeVisible();expect(writes).toHaveLength(0);
  await page.getByLabel('原因（必填）',{exact:true}).fill('已協調仍決定成團');await page.keyboard.press('Escape');
  await expect(button(page,'更多活動操作')).toBeFocused();await open(page,'確認成團');await expect(page.getByLabel('原因（必填）',{exact:true})).toHaveValue('已協調仍決定成團');
  await button(page,'確認成團').click();await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await current(context,id)).formationState).toBe('confirmed');
  for(const label of ['暫停報名','恢復報名','標記實際開始','標記實際結束','歸檔活動','取消歸檔']){
    const before=await current(context,id);await open(page,label);expect(writes.length).toBeGreaterThan(0);
    expect(await page.getByRole('dialog').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
    await button(page,'確認'+label).click();await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.info h1')).toBeFocused();await expect(page).toHaveURL('/beta/activities/'+id+'?view=overview');
    expect((await current(context,id)).revision).toBe(before.revision+1);
  }
  const state=await current(context,id);expect(state.lifecycle).toBe('ended');expect(state.registrationOpen).toBe(false);
  expect(state.actualStartedAt).not.toBeNull();expect(state.actualEndedAt).not.toBeNull();expect(state.archivedAt).toBeNull();
  expect(writes.map(raw=>JSON.parse(raw).action)).toEqual(['formation','pause','resume','start','finish','archive','unarchive']);
  const roster=await(await context.request.get('/api/v2/activities/'+id+'/roster',{headers:await headers(context)})).json();expect(roster.participants).toHaveLength(1);expect(roster.participants[0].status).toBe('confirmed');
  const bill=await(await context.request.get('/api/v2/activities/'+id+'/settlement',{headers:await headers(context)})).json();expect(bill.bill).toBeNull();
});

test('server-reported automatic formation still offers explicit organizer confirmation',async({page,context})=>{
  const id=await published(context,1),before=await current(context,id);
  // Exercise the automatic-formation read boundary; writes use the real,
  // isolated API with a roster that already meets the formation minimum.
  for(const suffix of ['', '/lifecycle'])await page.route('**/api/v2/activities/'+id+suffix,async route=>{
    if(route.request().method()!=='GET')return route.continue();
    const response=await route.fetch(),data=await response.json(),state=suffix?data:data.capabilities.lifecycle;
    if(state.formationState==='pending')state.formationState='formed';await route.fulfill({response,json:data});
  });
  await page.goto('/beta/activities/'+id);await open(page,'確認成團');
  await expect(page.getByLabel('原因（選填）',{exact:true})).toBeVisible();await button(page,'確認成團').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);const after=await current(context,id);
  expect(after.formationState).toBe('confirmed');expect(after.revision).toBe(before.revision+1);
});

test('uncertain actual start survives closing and reload and retries the identical request',async({page,context})=>{
  const id=await published(context),keys:string[]=[],bodies:unknown[]=[];let fail=true;
  await page.route('**/api/v2/activities/'+id+'/lifecycle',async route=>{
    if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());
    const response=await route.fetch();await route.fulfill({response,...(fail?{body:'{'}:{})});fail=false;
  });
  await page.goto('/beta/activities/'+id);await open(page,'標記實際開始');await button(page,'確認標記實際開始').click();
  await expect(button(page,'重試標記實際開始')).toBeVisible();const first=await current(context,id);
  await button(page,'返回活動').click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(management(page).getByRole('button',{name:'重試標記實際開始',exact:true})).toBeVisible();
  page.on('dialog',dialog=>void dialog.accept());await page.reload();await management(page).getByRole('button',{name:'重試標記實際開始',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'重試標記實際開始',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);
  const second=await current(context,id);expect(second.revision).toBe(first.revision);expect(second.actualStartedAt).toBe(first.actualStartedAt);
});

test('stale state preserves the optional reason and requires a fresh confirmation',async({page,context})=>{
  const id=await published(context);await page.goto('/beta/activities/'+id);await open(page,'暫停報名');await page.getByLabel('原因（選填）',{exact:true}).fill('保留原因');
  await change(context,id,'start');await button(page,'確認暫停報名').click();
  await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();
  await button(page,'核對最新狀態，保留輸入').click();await expect(page.getByRole('dialog')).toContainText('目前狀態：實際進行中');
  await expect(page.getByLabel('原因（選填）',{exact:true})).toHaveValue('保留原因');await button(page,'確認暫停報名').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);expect((await current(context,id)).registrationOpen).toBe(false);
});

test('another operation and legacy finish-and-settle never get sent from the wrong dialog',async({page,context})=>{
  const id=await published(context);let writes=0;await page.route('**/api/v2/activities/'+id+'/lifecycle',async route=>{
    if(route.request().method()!=='POST')return route.continue();writes++;await route.fetch();await route.abort('failed');
  });
  await page.goto('/activities/'+id+'/lifecycle?preset=finish&next=settlement');await button(page,'確認結束並前往結算').click();await expect(button(page,'重試狀態變更')).toBeVisible();
  page.on('dialog',dialog=>void dialog.accept());await page.goto('/beta/activities/'+id);
  await expect(management(page).getByRole('link',{name:'核對原操作（舊版）',exact:true})).toHaveAttribute('href','/activities/'+id+'/lifecycle?preset=finish&next=settlement');
  await open(page,'取消活動');await expect(page.getByRole('dialog')).toContainText('已保留另一項未完成操作：標記實際結束');
  await expect(button(page,'確認取消活動')).toHaveCount(0);expect(writes).toBe(1);
});

test('failed draft commits block new operations and a switched account receives no rights',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/lifecycle'))writes++;});
  await page.goto('/beta/activities/'+id);await open(page,'暫停報名');await denyDraftWrites(page,'lifecycle:');await button(page,'確認暫停報名').click();
  await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const next=await context.newPage();try{
    await next.goto('/beta/activities/'+id);await open(next,'標記實際開始');await login(context,'bob');await button(next,'確認標記實際開始').click();
    await expect(next.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();
    next.on('dialog',dialog=>void dialog.accept());await next.reload();await expect(button(next,'更多活動操作')).toHaveCount(0);
  }finally{await next.close();}
});

test('damaged lifecycle drafts preserve evidence and disable submission from every operation',async({page,context})=>{
  const id=await published(context);await page.goto('/beta/activities/'+id);await open(page,'暫停報名');
  await page.getByLabel('原因（選填）',{exact:true}).fill('需保全的原稿');await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await damageDraft(page,'lifecycle:','damaged lifecycle');page.on('dialog',dialog=>void dialog.accept());await page.reload();
  await management(page).getByRole('button',{name:'核對狀態原稿',exact:true}).click();await expect(button(page,'確認取消活動')).toBeDisabled();
  await expect(page.getByRole('dialog')).toContainText('原稿');
});
