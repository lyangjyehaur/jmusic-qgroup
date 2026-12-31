import { test, expect } from './fixtures';
import { denyDraftWrites, damageDraft, durableRows } from './draft-helpers';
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
test('successful lifecycle changes refresh history while its previous cache is still fresh',async({page,context})=>{
  const id=await published(context),historyPath='/api/v2/activities/'+id+'/history';let historyReads=0;
  // Keep QueryClient's freshness clock fixed; network and UI timers still run.
  await page.clock.setFixedTime(Date.now());
  page.on('request',request=>{if(request.method()==='GET'&&new URL(request.url()).pathname===historyPath)historyReads++;});
  await page.goto('/beta/activities/'+id+'?view=history');
  await expect(page.locator('.history-entry').first()).toContainText('發布草稿');expect(historyReads).toBe(1);
  await page.getByRole('tab',{name:'活動',exact:true}).click();await open(page,'結束活動');
  await button(page,'確認結束活動').click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page,'更多活動內容').click();await page.getByRole('link',{name:'歷史',exact:true}).click();
  await expect(page.locator('.history-entry').first()).toContainText('確認實際結束');expect(historyReads).toBe(2);
  await page.getByRole('tab',{name:'活動',exact:true}).click();await button(page,'更多活動內容').click();await page.getByRole('link',{name:'歷史',exact:true}).click();
  await expect(page.locator('.history-entry').first()).toContainText('確認實際結束');expect(historyReads).toBe(2);
});
async function change(context:BrowserContext,id:string,action:string){const state=await current(context,id);expect((await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:state.revision,action,reason:'另一裝置操作',confirm:true}})).status()).toBe(200);}
const nextStep=(page:Page)=>page.getByRole('checkbox',{name:'結束後前往結算',exact:true});
async function openForSettlement(page:Page){await open(page,'結束活動');}

test('finish has one entry, two explicit destinations and a separate cancellation action',async({page,context})=>{
  const id=await published(context),before=await current(context,id);
  await page.goto('/beta/activities/'+id);await button(page,'更多活動操作').click();
  await expect(button(page,'結束並前往結算')).toHaveCount(0);
  await expect(page.locator('.beta-management-danger').getByRole('button',{name:'取消活動',exact:true})).toBeVisible();
  await button(page,'結束活動').click();await expect(nextStep(page)).toHaveCount(0);
  await expect(button(page,'確認結束並前往結算')).toBeEnabled();
  await expect(button(page,'確認結束活動')).toBeEnabled();
  await button(page,'返回活動').click();await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await current(context,id)).revision).toBe(before.revision);
});

async function open(page:Page,label:string){await expect(management(page)).toBeVisible();if(!await button(page,label).isVisible())await button(page,'更多活動操作').click();await button(page,label).click();await expect(page.getByRole('dialog',{name:label,exact:true})).toBeVisible();}

test('finish-and-settle opens the Beta editor without publishing and retains the list return',async({page,context})=>{
  const id=await published(context),writes:string[]=[];page.on('request',request=>{if(request.method()==='POST')writes.push(new URL(request.url()).pathname);});
  await page.setViewportSize({width:320,height:720});await page.goto('/beta/activities?tab=hosted&q=Beta');
  await page.getByRole('link').filter({has:page.getByRole('heading',{name:'Beta 狀態活動',exact:true})}).click();
  await openForSettlement(page);await expect(button(page,'確認結束並前往結算')).toBeEnabled();await page.keyboard.press('Escape');await expect(button(page,'更多活動操作')).toBeFocused();
  await open(page,'結束活動');await button(page,'確認結束並前往結算').click();
  await expect(page).toHaveURL('/beta/activities/'+id+'?view=settlement&edit=1');
  await expect(page.getByRole('dialog',{name:'核對逐人結算',exact:true})).toBeVisible();
  await expect.poll(async()=>(await durableRows(page)).filter(row=>row.key.includes('lifecycle:')).every(row=>!JSON.parse(row.raw).continueToSettlement)).toBe(true);
  expect(writes).toEqual(['/api/v2/activities/'+id+'/lifecycle']);expect((await current(context,id)).actualEndedAt).not.toBeNull();
  expect((await(await context.request.get('/api/v2/activities/'+id+'/settlement',{headers:await headers(context)})).json()).bill).toBeNull();
  await button(page,'關閉結算核對').click();await expect(page.getByRole('heading',{name:'結算',exact:true})).toBeFocused();
  await button(page,'活動列表').click();await expect(page).toHaveURL('/beta/activities?tab=hosted&q=Beta');
  await expect(page.getByRole('link').filter({has:page.getByRole('heading',{name:'Beta 狀態活動',exact:true})})).toBeFocused();
});

test('uncertain finish-and-settle survives closing and reload and retries only its exact request',async({page,context})=>{
  const id=await published(context),requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/lifecycle',async route=>{
    if(route.request().method()!=='POST')return route.continue();requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});
    const response=await route.fetch();await route.fulfill(requests.length===1?{response,body:'{'}:{response});
  });
  await page.goto('/beta/activities/'+id+'?marker=kept');await openForSettlement(page);await button(page,'確認結束並前往結算').click();
  await expect(page.getByRole('dialog').getByRole('button',{name:'重試結束並前往結算',exact:true})).toBeVisible();const first=await current(context,id);
  await button(page,'返回活動').click();page.on('dialog',dialog=>void dialog.accept());await page.reload();
  await open(page,'取消活動');await expect(page.getByRole('dialog')).toContainText('請返回活動核對「結束並前往結算」');await expect(button(page,'確認取消活動')).toHaveCount(0);await button(page,'返回活動').click();
  await management(page).getByRole('button',{name:'重試結束並前往結算',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'重試結束並前往結算',exact:true}).click();
  await expect(page).toHaveURL('/beta/activities/'+id+'?marker=kept&view=settlement&edit=1');await expect(page.getByRole('dialog',{name:'核對逐人結算',exact:true})).toBeVisible();
  expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);expect((await current(context,id)).revision).toBe(first.revision);expect((await current(context,id)).actualEndedAt).toBe(first.actualEndedAt);
});

test('a completed finish with failed settlement reads resumes without sending another finish',async({page,context})=>{
  const id=await published(context);let unavailable=true,writes=0;
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/lifecycle'))writes++;});
  await page.route('**/api/v2/activities/'+id+'/settlement',route=>unavailable?route.fulfill({status:503,json:{code:'UNAVAILABLE'}}):route.continue());
  await page.goto('/beta/activities/'+id);await openForSettlement(page);await button(page,'確認結束並前往結算').click();
  await expect(page.getByRole('dialog',{name:'活動已結束',exact:true})).toBeVisible();await expect(button(page,'重新讀取')).toBeVisible();
  await button(page,'返回活動').click();await expect(management(page).getByRole('button',{name:'繼續前往結算',exact:true})).toBeVisible();
  await page.reload();unavailable=false;await management(page).getByRole('button',{name:'繼續前往結算',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'核對逐人結算',exact:true})).toBeVisible();expect(writes).toBe(1);
});

test('finish-and-settle with no settlement authority keeps a view-only continuation',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',request=>{if(request.method()==='POST')writes++;});
  await page.route('**/api/v2/activities/'+id+'/settlement',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),can_manage:false}});});
  await page.goto('/beta/activities/'+id);await openForSettlement(page);await button(page,'確認結束並前往結算').click();
  await expect(page.getByRole('dialog',{name:'活動已結束',exact:true})).toContainText('由發起者或指定結算人核對並發布結算。');
  await expect(page).toHaveURL('/beta/activities/'+id);await button(page,'返回活動').click();await management(page).getByRole('button',{name:'繼續前往結算',exact:true}).click();
  await page.getByRole('link',{name:'查看活動結算',exact:true}).click();await expect(page).toHaveURL('/beta/activities/'+id+'?view=settlement');await expect(button(page,'核對並發布結算')).toHaveCount(0);
  await expect.poll(async()=>(await durableRows(page)).filter(row=>row.key.includes('lifecycle:')).every(row=>!JSON.parse(row.raw).continueToSettlement)).toBe(true);
  await page.getByRole('tab',{name:'活動',exact:true}).click();await open(page,'歸檔活動');await expect(button(page,'確認歸檔活動')).toBeEnabled();expect(writes).toBe(1);
});

test('failed result persistence keeps the original finish-and-settle request for an explicit retry',async({page,context})=>{
  const id=await published(context),keys:string[]=[];
  await page.route('**/api/v2/activities/'+id+'/lifecycle',async route=>{
    if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);const response=await route.fetch();if(keys.length===1)await denyDraftWrites(page,'lifecycle:');await route.fulfill({response});
  });
  await page.goto('/beta/activities/'+id);await openForSettlement(page);await button(page,'確認結束並前往結算').click();
  await expect(page.getByText('操作已成功，但本機未能記錄結果；請重新讀取結果。',{exact:true})).toBeVisible();
  page.on('dialog',dialog=>void dialog.accept());await page.reload();await management(page).getByRole('button',{name:'重試結束並前往結算',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'重試結束並前往結算',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'核對逐人結算',exact:true})).toBeVisible();expect(keys).toHaveLength(2);expect(keys[1]).toBe(keys[0]);
});

test('the new Beta entry preserves a clean legacy finish-and-settle draft without adopting it',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',request=>{if(request.method()==='POST')writes++;});
  await page.goto('/activities/'+id+'/lifecycle?preset=finish&next=settlement');await button(page,'確認結束並前往結算').waitFor({state:'visible'});
  await page.getByText('補充原因（選填）',{exact:true}).click();await page.getByLabel('原因（選填）',{exact:true}).fill('暫存');await page.getByLabel('原因（選填）',{exact:true}).fill('');
  await expect.poll(async()=>(await durableRows(page)).some(row=>row.key.includes('lifecycle:')&&JSON.parse(row.raw).finishThenSettle&&JSON.parse(row.raw).reason==='')).toBe(true);
  await page.goto('/beta/activities/'+id);await open(page,'結束活動');await expect(page.getByRole('link',{name:'核對原操作（舊版）',exact:true})).toHaveAttribute('href','/activities/'+id+'/lifecycle?preset=finish&next=settlement');
  await expect(button(page,'確認結束並前往結算')).toHaveCount(0);expect(writes).toBe(0);
});

test('organizer completes formation, registration switches, actual times and archive within Beta',async({page,context})=>{
  const id=await published(context),writes:string[]=[];page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/lifecycle'))writes.push(request.postData()!);});
  await page.setViewportSize({width:320,height:720});await page.goto('/beta/activities/'+id+'?view=overview');
  await open(page,'確認成團');expect(writes).toHaveLength(0);await button(page,'確認成團').click();
  await expect(page.getByText('此操作必須填寫原因。',{exact:true})).toBeVisible();expect(writes).toHaveLength(0);
  await page.getByLabel('原因（必填）',{exact:true}).fill('已協調仍決定成團');await page.keyboard.press('Escape');
  await expect(button(page,'更多活動操作')).toBeFocused();await open(page,'確認成團');await expect(page.getByLabel('原因（必填）',{exact:true})).toHaveValue('已協調仍決定成團');
  await button(page,'確認成團').click();await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await current(context,id)).formationState).toBe('confirmed');
  for(const label of ['暫停報名','恢復報名','標記實際開始','結束活動','歸檔活動','取消歸檔']){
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
  await expect(page.getByText('補充原因（選填）',{exact:true})).toBeVisible();await button(page,'確認成團').click();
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
  const id=await published(context);await page.goto('/beta/activities/'+id);await open(page,'暫停報名');await page.getByText('補充原因（選填）',{exact:true}).click();await page.getByLabel('原因（選填）',{exact:true}).fill('保留原因');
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
  await page.getByText('補充原因（選填）',{exact:true}).click();await page.getByLabel('原因（選填）',{exact:true}).fill('需保全的原稿');await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await damageDraft(page,'lifecycle:','damaged lifecycle');page.on('dialog',dialog=>void dialog.accept());await page.reload();
  await management(page).getByRole('button',{name:'核對狀態原稿',exact:true}).click();await expect(button(page,'確認取消活動')).toBeDisabled();
  await expect(page.getByRole('dialog')).toContainText('原稿');
});

test('P2D lifecycle deep links open a review only and allow extending instead',async({page,context})=>{
  const id=await published(context),base='/beta/activities/'+id;
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/activities/'+id+'/'))writes.push(r.url());});
  await page.goto(base+'?preset=formation');
  await expect(page.getByRole('dialog',{name:'確認成團'})).toBeVisible();
  await button(page,'返回活動').click();await expect(page).toHaveURL(base);
  await page.goto(base+'?preset=finish');
  await page.getByRole('button',{name:/延長時間/}).click();
  await expect(page.getByRole('dialog',{name:'延長活動'})).toBeVisible();
  expect(writes).toEqual([]);
});

test('overdue is not finished on QQ or detail and all three host choices require review',async({page,context})=>{
  const id=await published(context,1),base='/beta/activities/'+id;
  await page.setViewportSize({width:320,height:720});
  await page.route('**/api/v2/activities/'+id,async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),estimatedOver:true,actualStartedAt:'2026-12-10T10:00:00Z'}});
  });
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/activities/'+id+'/'))writes.push(r.url());});
  await page.goto(base+'?view=join');
  await expect(page.locator('.beta-join')).toContainText('已過預定結束時間');
  await page.getByRole('link',{name:'查看活動詳情'}).click();
  await expect(page.getByRole('heading',{name:'已過預定結束時間'})).toBeVisible();
  await button(page,'結束並結算').click();
  await expect(button(page,'確認結束並前往結算')).toBeEnabled();
  await expect(button(page,'確認結束活動')).toHaveCount(0);
  await button(page,'返回活動').click();
  await open(page,'結束活動');
  await expect(button(page,'確認結束活動')).toBeEnabled();
  await button(page,'返回活動').click();
  await button(page,'更多活動操作').click();
  await button(page,'延長活動').click();
  await expect(page.getByRole('dialog',{name:'延長活動'})).toBeVisible();
  expect(writes).toEqual([]);
});

test('extend by 30 minutes preserves the start and saves a reviewed duration',async({page,context})=>{
  const id=await published(context,1),base='/beta/activities/'+id;
  await page.goto(base+'?preset=finish');
  await page.getByRole('button',{name:/延長時間/}).click();
  const dialog=page.getByRole('dialog',{name:'延長活動'});
  await expect(button(page,'確認延長')).toBeDisabled();
  await button(page,'+30 分鐘').click();
  await expect(dialog).toContainText('21:30');
  await button(page,'確認延長').click();
  await expect(dialog).toHaveCount(0);
  const res=await context.request.get('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context)});
  const {values}=await res.json();
  expect(values.durationHours).toBe(3.5);
  expect(Date.parse(values.startsAt)).toBe(Date.parse('2099-12-12T18:00:00+08:00'));
});
