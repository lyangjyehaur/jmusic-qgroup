import { test, expect } from './fixtures';
import { damageDraft, denyDraftWrites, durableRows } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const s=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':s.scope,'X-CSRF-Token':s.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function published(context:BrowserContext){
  await login(context);const response=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{values:{title:'快捷修改活動',category:'约K',location:'原地點',description:'',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:5,feePolicy:'原費用'}}});
  expect(response.status()).toBe(200);const d=await response.json();expect((await context.request.post('/api/v2/activities/'+d.id+'/draft/publish',{headers:await headers(context),data:{revision:d.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);return d.id as string;
}
async function current(context:BrowserContext,id:string,kind='arrangements'){const r=await context.request.get('/api/v2/activities/'+id+'/'+kind,{headers:await headers(context)});expect(r.status()).toBe(200);return r.json();}
async function open(page:Page,name:string){await button(page,'更多活動操作').click();await button(page,name).click();const dialog=page.getByRole('dialog',{name,exact:true});await expect(dialog).toBeVisible();return dialog;}
async function save(page:Page){await button(page,'保存').click();await expect(page.getByRole('dialog')).toHaveCount(0);}

test('four shortcuts edit one field on the same detail, preserve the roster and restore focus at 320 px',async({page,context})=>{
  const id=await published(context),before=await current(context,id),roster=await current(context,id,'roster');await page.setViewportSize({width:320,height:720});await page.goto('/beta/activities/'+id);
  await button(page,'更多活動操作').click();
  for(const name of ['修改標題','修改時間','修改地點','修改說明'])await expect(button(page,name)).toBeVisible();
  await page.keyboard.press('Escape');
  let d=await open(page,'修改標題');await expect(page).toHaveURL('/beta/activities/'+id);await expect(d.getByLabel('活動名稱',{exact:true})).toBeFocused();await expect(d.getByRole('textbox')).toHaveCount(1);await expect(d.getByText('進階設定',{exact:true})).toHaveCount(0);
  await d.getByLabel('活動名稱',{exact:true}).fill('新活動標題');await save(page);await expect(button(page,'更多活動操作')).toBeFocused();await expect(page.locator('.info h1')).toHaveText('新活動標題');expect((await current(context,id,'conditions')).history).toHaveLength(1);
  d=await open(page,'修改地點');await d.getByLabel('地點',{exact:true}).fill('新集合地點');await expect(d.getByLabel('修改原因（必填）',{exact:true})).toBeVisible();await d.getByLabel('修改原因（必填）',{exact:true}).fill('更換集合地點');await save(page);await expect(button(page,'更多活動操作')).toBeFocused();await expect(page.locator('.info')).toContainText('新集合地點');
  d=await open(page,'修改說明');await expect(d.getByLabel('活動說明',{exact:true})).toHaveValue('');await d.getByLabel('活動說明',{exact:true}).fill('請提前十分鐘到場\n自備飲用水');await d.getByLabel('修改原因（必填）',{exact:true}).fill('補充到場安排');await save(page);await expect(button(page,'更多活動操作')).toBeFocused();await button(page,'活動說明').click();await expect(page.locator('.desc').filter({has:button(page,'活動說明')})).toContainText('請提前十分鐘到場');
  const after=await current(context,id);expect(after.values).toEqual({...before.values,title:'新活動標題',location:'新集合地點',description:'請提前十分鐘到場\n自備飲用水'});expect((await current(context,id,'conditions')).history).toHaveLength(3);expect((await current(context,id,'roster')).participants.map((p:{id:string;status:string})=>[p.id,p.status])).toEqual(roster.participants.map((p:{id:string;status:string})=>[p.id,p.status]));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('time shortcut preserves deadlines and minute precision with nested Beta pickers and next-day midnight',async({page,context})=>{
  const id=await published(context),before=await current(context,id);await page.goto('/beta/activities/'+id);const d=await open(page,'修改時間');
  await expect(d.getByRole('textbox')).toHaveCount(0);await button(page,'日期').click();await expect(page.getByRole('dialog',{name:'日期',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(d).toBeVisible();await expect(button(page,'日期')).toBeFocused();
  await button(page,'開始時間').click();await page.getByLabel('小時',{exact:true}).fill('01');await page.getByLabel('分鐘',{exact:true}).fill('07');await page.getByRole('button',{name:/次日凌晨/}).click();await expect(button(page,'開始時間')).toBeFocused();await expect(button(page,'開始時間')).toContainText('次日 01:07');
  await d.getByRole('combobox',{name:'持續時間',exact:true}).click();await page.getByRole('option',{name:'4 小時',exact:true}).click();await d.getByLabel('修改原因（必填）',{exact:true}).fill('調整活動時間');await save(page);await expect(button(page,'更多活動操作')).toBeFocused();
  const after=await current(context,id);expect(Date.parse(after.values.startsAt)).toBe(Date.parse('2099-12-13T01:07:00+08:00'));expect(after.values.durationHours).toBe(4);expect(after.values.deadline).toBe(before.values.deadline);expect(after.values.withdrawalDeadline).toBe(before.values.withdrawalDeadline);
});

test('Escape retains an unsent field and reopening restores it without another restore step',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/arrangements'))writes++;});await page.goto('/beta/activities/'+id);let d=await open(page,'修改標題');await d.getByLabel('活動名稱',{exact:true}).fill('保留的標題');await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(button(page,'更多活動操作')).toBeFocused();d=await open(page,'修改標題');await expect(d.getByLabel('活動名稱',{exact:true})).toHaveValue('保留的標題');await expect(d.getByLabel('活動名稱',{exact:true})).toBeEnabled();expect(writes).toBe(0);await save(page);expect(writes).toBe(1);
});

test('a retained full-editor draft never silently sends hidden changes from a shortcut',async({page,context})=>{
  const id=await published(context);await page.goto('/beta/activities/'+id+'/edit');await page.getByLabel('活動名稱',{exact:true}).fill('完整原稿標題');await page.getByLabel('地點',{exact:true}).fill('完整原稿地點');page.on('dialog',d=>void d.accept());await page.goto('/beta/activities/'+id);const d=await open(page,'修改標題');await expect(d.getByLabel('活動名稱',{exact:true})).toHaveValue('完整原稿標題');await expect(button(page,'保存')).toBeDisabled();await expect(d).toContainText('本機原稿還有其他安排的修改');await d.getByRole('link',{name:'開啟完整編輯',exact:true}).click();await button(page,'保留原稿並離開').click();await expect(page).toHaveURL('/beta/activities/'+id+'/edit');await button(page,'繼續編輯').click();await expect(page.getByLabel('地點',{exact:true})).toHaveValue('完整原稿地點');expect((await current(context,id)).values.location).toBe('原地點');
});

test('conflicts retain the selected field, adopt latest hidden arrangements and compare without leaving detail',async({page,context})=>{
  const id=await published(context);await page.goto('/beta/activities/'+id);const d=await open(page,'修改標題');await d.getByLabel('活動名稱',{exact:true}).fill('本機標題');const before=await current(context,id);expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context),data:{revision:before.revision,values:{...before.values,title:'另一裝置標題',location:'另一裝置地點'},reason:'另一裝置修改'}})).status()).toBe(200);
  await button(page,'保存').click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();await button(page,'核對目前安排，保留輸入').click();await expect(d.getByRole('region',{name:'目前已保存的安排'})).toContainText('另一裝置標題');await expect(d.getByLabel('活動名稱',{exact:true})).toHaveValue('本機標題');await save(page);expect((await current(context,id)).values.location).toBe('另一裝置地點');await expect(page.locator('.info h1')).toHaveText('本機標題');
});

test('a lost reply retries the original request across reload without adding another version',async({page,context})=>{
  const id=await published(context),keys:string[]=[],bodies:unknown[]=[];await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{if(route.request().method()!=='PUT')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const r=await route.fetch();await route.fulfill(keys.length===1?{response:r,body:'{'}:{response:r});});
  await page.goto('/beta/activities/'+id);let d=await open(page,'修改地點');await d.getByLabel('地點',{exact:true}).fill('原請求地點');await d.getByLabel('修改原因（必填）',{exact:true}).fill('原修改原因');await button(page,'保存').click();await expect(button(page,'重試保存安排')).toBeVisible();page.on('dialog',d=>void d.accept());await page.reload();d=await open(page,'修改地點');await expect(d.getByLabel('地點',{exact:true})).toBeDisabled();await button(page,'重試保存安排').click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);expect((await current(context,id,'conditions')).history).toHaveLength(2);
});

test('an accepted result with a failed reread only rereads and never sends another PUT',async({page,context})=>{
  const id=await published(context);let writes=0,failed=false;await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{if(route.request().method()==='PUT'){writes++;return route.continue();}if(writes&&!failed){failed=true;return route.fulfill({status:503,json:{message:'讀取失敗'}});}return route.continue();});await page.goto('/beta/activities/'+id);const d=await open(page,'修改標題');await d.getByLabel('活動名稱',{exact:true}).fill('已保存的標題');await button(page,'保存').click();await expect(button(page,'重新讀取已保存安排')).toBeVisible();await button(page,'重新讀取已保存安排').click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(writes).toBe(1);await expect(page.locator('.info h1')).toHaveText('已保存的標題');
});

test('storage failure blocks sending and damaged drafts are preserved before recovery',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/arrangements'))writes++;});await page.goto('/beta/activities/'+id);const d=await open(page,'修改標題');await d.getByLabel('活動名稱',{exact:true}).fill('未送出標題');await denyDraftWrites(page,'arrangements:');await button(page,'保存').click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const clean=await context.newPage();try{await clean.goto('/beta/activities/'+id);await open(clean,'修改標題');await damageDraft(clean,'arrangements:','broken shortcut draft');clean.on('dialog',d=>void d.accept());await clean.reload();await open(clean,'修改標題');await expect(button(clean,'保存')).toBeDisabled();await button(clean,'保全原稿後繼續').click();expect((await durableRows(clean,'versions')).map(r=>r.raw)).toContain('broken shortcut draft');await expect(clean.getByLabel('活動名稱',{exact:true})).toBeEnabled();}finally{await clean.close();}
});

test('non-organizers have no shortcuts and account changes cannot submit the original edit',async({page,context})=>{
  const id=await published(context);await page.goto('/beta/activities/'+id);const d=await open(page,'修改標題');await d.getByLabel('活動名稱',{exact:true}).fill('原帳號標題');await login(context,'bob');await button(page,'保存').click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();expect((await current(context,id)).values.title).toBe('快捷修改活動');page.on('dialog',d=>void d.accept());await page.reload();for(const name of ['修改標題','修改時間','修改地點','修改說明'])await expect(button(page,name)).toHaveCount(0);
});

test('unchanged Enter sends nothing and a shortcut cannot bypass fresh read-only permission',async({page,context})=>{
  const id=await published(context);let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/arrangements'))writes++;});await page.goto('/beta/activities/'+id);await open(page,'修改標題');await page.getByLabel('活動名稱',{exact:true}).press('Enter');await expect(button(page,'保存')).toBeDisabled();await page.keyboard.press('Escape');expect(writes).toBe(0);
  await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{const r=await route.fetch();await route.fulfill({response:r,json:{...await r.json(),canEdit:false}});});await page.reload();const d=await open(page,'修改標題');await expect(d.getByLabel('活動名稱',{exact:true})).toBeDisabled();await expect(button(page,'保存')).toBeDisabled();await expect(d).toContainText('目前不能修改活動安排');expect(writes).toBe(0);
});

test('time conflict keeps a newly saved deadline when the shortcut did not change it',async({page,context})=>{
  const id=await published(context);await page.goto('/beta/activities/'+id);const d=await open(page,'修改時間');await d.getByRole('combobox',{name:'持續時間',exact:true}).click();await page.getByRole('option',{name:'4 小時',exact:true}).click();await d.getByLabel('修改原因（必填）',{exact:true}).fill('調整時間');const before=await current(context,id);const deadline='2099-12-10T18:00:00+08:00';expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context),data:{revision:before.revision,values:{...before.values,deadline},reason:'另一裝置調整截止時間'}})).status()).toBe(200);await button(page,'保存').click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();await button(page,'核對目前安排，保留輸入').click();await save(page);const after=await current(context,id);expect(Date.parse(after.values.deadline)).toBe(Date.parse(deadline));expect(after.values.durationHours).toBe(4);
});

test('a retained completed save remains reachable after edit permission disappears',async({page,context})=>{
  const id=await published(context);let writes=0,failRead=true;await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{if(route.request().method()==='PUT'){writes++;return route.continue();}if(writes&&failRead)return route.fulfill({status:503,json:{message:'讀取失敗'}});const r=await route.fetch();await route.fulfill({response:r,json:{...await r.json(),canEdit:!writes}});});await page.route('**/api/v2/activities/'+id,async route=>{const r=await route.fetch(),event=await r.json();await route.fulfill({response:r,json:writes?{...event,capabilities:{...event.capabilities,canEditArrangements:false}}:event});});await page.goto('/beta/activities/'+id);await open(page,'修改標題');await page.getByLabel('活動名稱',{exact:true}).fill('已完成的標題');await button(page,'保存').click();await expect(button(page,'重新讀取已保存安排')).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await page.reload();await expect(button(page,'修改標題')).toHaveCount(0);await page.getByRole('link',{name:'重試保存安排',exact:true}).click();failRead=false;await page.reload();await button(page,'重新讀取已保存安排').click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();expect(writes).toBe(1);
});
