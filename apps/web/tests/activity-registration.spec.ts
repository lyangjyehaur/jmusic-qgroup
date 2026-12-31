import { openActivityTool, selectControl, expectControlValue } from './kimi-controls';
import { damageDraft, denyDraftWrites, durableRows } from './draft-helpers';
import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const viewer=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function published(context:BrowserContext,patch:Record<string,unknown>={}){
  await login(context);let h=await headers(context);const result=await(await context.request.post('/api/v2/activities/drafts',{headers:h,data:{values:{title:'逐人報名驗收',category:'约K',location:'測試地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:2,feePolicy:'原費用規則',...patch}}})).json();h=await headers(context);expect((await context.request.post('/api/v2/activities/'+result.id+'/draft/publish',{headers:h,data:{revision:result.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);return result.id as string;
}
async function manage(page:Page){await expect(page.getByRole('dialog')).toHaveCount(0);const options=page.getByRole('button',{name:'更多報名選項',exact:true});if(await options.getAttribute('aria-expanded')!=='true')await options.click();const self=page.getByRole('link',{name:'管理本人報名',exact:true}),companions=page.getByRole('link',{name:/^管理我的同行/});if(await self.isVisible())await self.click();else if(await companions.isVisible())await companions.click();else{await openActivityTool(page,'管理報名');}}
async function info(context:BrowserContext,id:string){return (await context.request.get('/api/v2/activities/'+id+'/registration',{headers:await headers(context)})).json();}
async function select(page:Page,label:string,action='edit'){
  await selectControl(page.getByLabel('報名者',{exact:true}), {label});await selectControl(page.getByLabel('報名操作',{exact:true}), action);
}
const accept=(page:Page)=>page.getByLabel(/^已核對第 \d+ 版安排、費用與逐人分配/);
const confirm=(page:Page)=>page.getByLabel(/^已核對此人的報名，確認/);
async function send(page:Page){await expect(page.locator('.signup-form')).toBeVisible();if(await page.getByRole('button',{name:'本人報名',exact:true}).count())await page.getByRole('button',{name:'本人報名',exact:true}).click();else{await page.getByRole('button',{name:'預覽逐人分配',exact:true}).click();await accept(page).check();await page.getByRole('button',{name:'提交報名',exact:true}).click();}await expect(page.getByText('報名已保存。',{exact:true})).toBeVisible();}
for(const width of [320,390,1280])test(`direct signup preserves notes and shows the full overnight schedule at ${width}px`,async({page,context})=>{
  const id=await published(context,{title:'很長的活動名稱：週末日音通宵音樂交流與同行報名',startsAt:'2099-12-12T23:00:00+08:00',durationHours:2});await login(context,'bob');
  let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/registration'))writes++;});
  await page.setViewportSize({width,height:844});await page.goto('/activities/'+id+'/signup');
  const dialog=page.getByRole('dialog',{name:'新增報名',exact:true});await expect(dialog.getByRole('button',{name:'本人報名',exact:true})).toBeEnabled();
  await expect(dialog.getByRole('region',{name:'活動安排',exact:true})).toContainText('23:00–次日 01:00');
  await expect(dialog.getByRole('button',{name:'預覽逐人分配',exact:true})).toHaveCount(0);await expect(dialog.getByRole('checkbox')).toHaveCount(0);await expect(dialog.locator('#signup-name-0')).toHaveCount(0);expect(writes).toBe(0);
  await dialog.getByRole('button',{name:'報名備註',exact:true}).click();await dialog.getByLabel('公開備註',{exact:true}).fill('直接入口的本人備註');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await dialog.getByRole('button',{name:'本人報名',exact:true}).click();await expect(page).toHaveURL('/activities/'+id);expect(writes).toBe(1);
  const data=await info(context,id);expect(data.people[0].note).toBe('直接入口的本人備註');expect(data.selfRegistered).toBe(true);
});
test('self and companion signup preview each allocation, explicitly accept partial waiting and return to the same roster',async({page,context})=>{
  const id=await published(context);await login(context,'bob');await page.goto('/activities/'+id+'/signup');await expect(page.getByText('費用規則：原費用規則',{exact:true})).toBeVisible();await page.getByRole('button',{name:'新增同行',exact:true}).click();await page.locator('#signup-name-1').fill('同名同行');await page.locator('#signup-note-1').fill('同行備註');await page.getByRole('button',{name:'預覽逐人分配',exact:true}).click();const preview=page.getByRole('region',{name:'報名預覽',exact:true});await expect(preview).toContainText('小白 · 正式');await expect(preview).toContainText('同名同行 · 候補');await expect(accept(page)).toBeDisabled();await page.getByLabel('接受部分正式、部分候補的分配',{exact:true}).check();await accept(page).check();await page.getByRole('button',{name:'提交報名',exact:true}).click();await expect(page.getByText('報名已保存；部分人員為候補，請核對名單。',{exact:true})).toBeVisible();await expect(page.getByRole('dialog')).toHaveCount(0);
  const roster=page.locator('#participants');await expect(roster).toContainText('小白');await expect(roster).toContainText('同名同行');await expect(roster).not.toContainText('付款：');const data=await info(context,id);expect(data.people.map((p:{status:string})=>p.status)).toEqual(['confirmed','waiting']);expect(data.selfRegistered).toBe(true);
});
test('tentative together signup takes a new ticket on confirmation, then splits and edits a stable companion',async({page,context})=>{
  const id=await published(context);await page.goto('/activities/'+id+'/signup');await page.locator('#signup-name-0').fill('同行甲');await page.getByRole('button',{name:'新增同行',exact:true}).click();await page.locator('#signup-name-1').fill('同行乙');await selectControl(page.getByLabel('排隊方式',{exact:true}), 'together');await selectControl(page.getByLabel('參加意願',{exact:true}), 'tentative');await send(page);await manage(page);await select(page,'2. 同行甲','confirm');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByText('報名操作已保存。',{exact:true})).toBeVisible();await manage(page);await selectControl(page.getByLabel('報名者',{exact:true}), {label:'2. 同行甲'});await expect(page.getByText('同行甲 · 候補 · 付款：小青',{exact:true})).toBeVisible();await select(page,'2. 同行甲','split');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await manage(page);await selectControl(page.getByLabel('報名者',{exact:true}), {label:'2. 同行甲'});await expect(page.getByText('同行甲 · 正式 · 付款：小青',{exact:true})).toBeVisible();await select(page,'2. 同行甲');await page.getByLabel('同行稱呼',{exact:true}).fill('更正甲');await page.getByLabel('公開備註',{exact:true}).fill('新的備註');await selectControl(page.getByLabel('付款歸屬',{exact:true}), 'self');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await manage(page);await selectControl(page.getByLabel('報名者',{exact:true}), {label:'2. 更正甲'});await expect(page.getByText('更正甲 · 正式 · 付款：更正甲',{exact:true})).toBeVisible();
  await page.setViewportSize({width:360,height:800});await page.getByLabel('報名者',{exact:true}).scrollIntoViewIfNeeded();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/unified-registration-mobile.png'});
});
test('unknown signup preserves the exact people and request across reload without creating duplicate attendees',async({page,context})=>{
  const id=await published(context);await login(context,'bob');const keys:string[]=[],bodies:unknown[]=[];let first=true;await page.route('**/api/v2/activities/'+id+'/registration',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill({response,...(first?{body:'{'}:{})});first=false;});await page.goto('/activities/'+id+'/signup');await page.locator('.registration-person').first().locator(".disclosure-trigger").click();await page.locator('#signup-note-0').fill('原本人備註');await page.getByRole('button',{name:'本人報名',exact:true}).click();await expect(page.getByRole('button',{name:'重試報名',exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expectControlValue(page.locator('#signup-note-0'), '原本人備註');await expect(page.getByLabel('排隊方式',{exact:true})).toBeDisabled();await page.getByRole('button',{name:'重試報名',exact:true}).click();await expect(page.getByText('報名已保存。',{exact:true})).toBeVisible();expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);expect((await info(context,id)).people).toHaveLength(1);
});
test('unknown withdrawal remains recoverable when the person has left the active roster',async({page,context})=>{
  const id=await published(context),keys:string[]=[],bodies:unknown[]=[];let first=true;await page.route('**/api/v2/activities/'+id+'/attendees/*/registration',async route=>{keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill({response,...(first?{body:'{'}:{})});first=false;});await page.goto('/activities/'+id+'/registration');await select(page,'1. 小青','withdraw');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByRole('button',{name:'重試報名',exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(page.getByText('目前沒有可由此帳號管理的有效報名。',{exact:true})).toBeVisible();await page.getByRole('button',{name:'重試報名',exact:true}).click();await expect(page.getByText('報名操作已保存。',{exact:true})).toBeVisible();expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);expect((await info(context,id)).people).toHaveLength(0);
});
test('newer arrangements retain direct signup inputs and require explicit review before retry',async({page,context})=>{
  const id=await published(context);await login(context,'bob');await page.goto('/activities/'+id+'/signup');await page.locator('.registration-person').first().locator(".disclosure-trigger").click();await page.locator('#signup-note-0').fill('保留備註');
  await login(context);const h=await headers(context),current=await(await context.request.get('/api/v2/activities/'+id+'/arrangements',{headers:h})).json();expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:h,data:{revision:current.revision,values:{...current.values,feePolicy:'新版費用'},reason:'更新費用'}})).status()).toBe(200);await login(context,'bob');await page.getByRole('button',{name:'本人報名',exact:true}).click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();await page.getByRole('button',{name:'核對最新資料，保留輸入',exact:true}).click();await expect(page.getByRole('dialog').getByRole('paragraph').filter({hasText:'新版費用'})).toBeVisible();await expectControlValue(page.locator('#signup-note-0'), '保留備註');await expect(accept(page)).toHaveCount(0);await send(page);
});
test('late withdrawals keep the formal place until a roster manager rejects or approves with a reason',async({page,context})=>{
  const id=await published(context,{withdrawalDeadline:'2020-01-01T00:00:00+08:00'});await login(context,'bob');await page.goto('/activities/'+id+'/signup');await send(page);await manage(page);await select(page,'1. 小白','withdraw');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByText('此操作必須填寫原因。',{exact:true})).toBeVisible();await page.getByLabel('原因（必填）',{exact:true}).fill('行程衝突');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await manage(page);await expect(page.getByText('小白 · 正式 · 退出申請中 · 付款：小白',{exact:true})).toBeVisible();
  await login(context);await page.reload();await select(page,'2. 小白','reject');await page.getByLabel('原因（必填）',{exact:true}).fill('請先協調');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await manage(page);await selectControl(page.getByLabel('報名者',{exact:true}), {label:'2. 小白'});await expect(page.getByText('小白 · 正式 · 付款：小白',{exact:true})).toBeVisible();await login(context,'bob');await page.reload();await select(page,'1. 小白','withdraw');await page.getByLabel('原因（必填）',{exact:true}).fill('已協調');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await manage(page);await expect(page.getByText('小白 · 正式 · 退出申請中 · 付款：小白',{exact:true})).toBeVisible();await login(context);await page.reload();await select(page,'2. 小白','approve');await page.getByLabel('原因（必填）',{exact:true}).fill('同意退出');await confirm(page).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByText('報名操作已保存。',{exact:true})).toBeVisible();await expect(page.getByText('小白 · 正式 · 付款：小白',{exact:true})).toHaveCount(0);expect((await info(context,id)).people).toHaveLength(1);
});
test('blocked storage prevents writes and damaged signup drafts must be preserved before recovery',async({page,context})=>{
  const id=await published(context);await login(context,'bob');let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/registration'))writes++;});await page.goto('/activities/'+id+'/signup');await denyDraftWrites(page,'registration:');await page.getByRole('button',{name:'本人報名',exact:true}).click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const clean=await context.newPage();try{clean.on('dialog',dialog=>void dialog.accept());await clean.goto('/activities/'+id+'/signup');await expect(clean.getByRole('button',{name:'本人報名',exact:true})).toBeEnabled();await clean.getByRole('button',{name:'報名備註',exact:true}).click();await clean.getByLabel('公開備註',{exact:true}).fill('待核對草稿');await expect.poll(async()=>(await durableRows(clean)).filter(row=>row.key.includes('registration:')).length).toBeGreaterThan(0);await damageDraft(clean,'registration:','damaged signup draft');await clean.reload();await expect(clean.getByLabel('排隊方式',{exact:true})).toBeDisabled();await clean.getByRole('button',{name:'保全原稿後繼續',exact:true}).click();expect((await durableRows(clean,'versions')).map(row=>row.raw)).toContain('damaged signup draft');await expect(clean.getByLabel('排隊方式',{exact:true})).toBeEnabled();}finally{await clean.close();}
});
test('stable person links select the exact managed attendee, while switched accounts cannot submit the prior form',async({page,context})=>{
  const id=await published(context);await page.goto('/activities/'+id);await expect(page.locator('#participants').getByRole('button',{name:'報名操作',exact:true})).toHaveCount(0);await expect(page.locator('#participants').getByRole('link',{name:'管理此人的報名',exact:true})).toBeVisible();await page.locator('#participants').getByRole('link',{name:'管理此人的報名',exact:true}).click();await expectControlValue(page.getByLabel('報名者',{exact:true}), (await info(context,id)).people[0].id);await page.getByLabel('公開備註',{exact:true}).fill('本人的修改原稿');await confirm(page).check();await login(context,'bob');await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(page.getByText('目前沒有可由此帳號管理的有效報名。',{exact:true})).toBeVisible();
});
test('logout clears registration drafts across tabs and a delayed success cannot restore private inputs',async({page,context})=>{
  const id=await published(context);await login(context,'bob');let release!:()=>void,seen!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),intercepted=new Promise<void>(resolve=>{seen=resolve;});await page.route('**/api/v2/activities/'+id+'/registration',async route=>{if(route.request().method()!=='POST')return route.continue();const response=await route.fetch();seen();await gate;await route.fulfill({response});});await page.goto('/activities/'+id+'/signup');await page.locator('.registration-person').first().locator(".disclosure-trigger").click();await page.locator('#signup-note-0').fill('登出前的報名原稿');await page.getByRole('button',{name:'本人報名',exact:true}).click();await intercepted;
  const account=await context.newPage();try{await account.goto('/me/accounts');await account.getByRole('button',{name:'登出此裝置',exact:true}).click();await expect(page.getByLabel('排隊方式',{exact:true})).toHaveCount(0);release();await expect.poll(()=>durableRows(page)).toEqual([]);await expect(page.getByText('登出前的報名原稿',{exact:true})).toHaveCount(0);}finally{release();await account.close();}
});

for(const capacity of [1,2,3])test('QQ join requires explicit allocation approval with capacity '+capacity,async({page,context})=>{
  const id=await published(context,{capacity});
  await login(context,'bob');
  let writes=0;
  page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/registration'))writes++;});
  await page.goto('/?event='+id+'&action=join');
  const sheet=page.getByRole('region',{name:'活動報名'});
  const action=(name:string)=>sheet.getByRole('button',{name,exact:true});
  if(capacity===1){
    await action('查看候補').click();
    await expect(action('確認加入候補')).toBeEnabled();
    expect(writes).toBe(0);
    await action('確認加入候補').click();
    await expect(sheet.locator('.success')).toContainText('候補');
  }else{
    await action('新增同行').click();
    await sheet.getByLabel('同行稱呼').fill('同行甲');
    await action('預覽 2 人名額').click();
    await expect(sheet.locator('.join-person')).toHaveCount(2);
    const confirm=action('確認報名 2 位');
    expect(writes).toBe(0);
    if(capacity===2){
      await expect(confirm).toBeDisabled();
      await sheet.getByRole('checkbox',{name:/接受部分/}).check();
    }
    await confirm.click();
    await expect(sheet.locator('.success')).toHaveText('已報名');
    await expect(sheet.locator('.beta-my-guests').getByText(/同行甲/)).toBeVisible();
  }
  expect(writes).toBe(1);
});

for(const entry of ['','?view=join'])test('Beta companion counts, blank draft and explicit proxy '+(entry||'detail'),async({page,context})=>{
  const id=await published(context,{capacity:6});
  await login(context,'bob');
  const path='/beta/activities/'+id,button=(name:string)=>page.getByRole('button',{name,exact:true});
  await page.setViewportSize({width:320,height:720});
  await page.goto(path+entry);
  await button('新增同行').click();
  await expect(page.getByLabel('同行稱呼')).toBeFocused();
  await page.reload();
  await expect(button('我要報名')).toBeEnabled();
  await expect(button('恢復本機原稿')).toHaveCount(0);
  await button('新增同行').click();
  await page.getByLabel('同行稱呼').fill('同行甲');
  await button('預覽 2 人名額').click();
  await expect(page.locator('.join-person')).toHaveCount(2);
  await expect(page.locator('.join-person').first()).toContainText('本人');
  await button('返回修改').click();
  await button('只幫別人報名').click();
  await button('預覽 1 人名額').click();
  await expect(page.locator('.join-person')).toHaveCount(1);
  await expect(page.locator('.join-person')).toContainText('同行甲');
  await button('確認報名').click();
  await expect(page.locator('.beta-my-guests')).toContainText('同行甲');
  await expect(button('我要報名')).toBeVisible();
  expect((await info(context,id)).selfRegistered).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
