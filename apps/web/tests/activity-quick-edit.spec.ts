import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';
import { durableRows } from './draft-helpers';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
async function login(context:BrowserContext,user='alice'){
  await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function headers(context:BrowserContext){
  const viewer=await(await context.request.get('/api/v2/session')).json();
  return {Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()};
}
async function published(context:BrowserContext,patch:Record<string,unknown>={}){
  await login(context);
  const response=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{publish:true,confirm:true,acceptConditions:true,values:{title:'快捷修改安排',category:'聚餐',location:'原地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-12T20:00:00+08:00',durationHours:3,capacity:5,feePolicy:'原費用規則',description:'原注意事項',...patch}}});
  expect(response.status()).toBe(200);return (await response.json()).id as string;
}
async function arrangement(context:BrowserContext,id:string){return(await context.request.get('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context)})).json();}
const reason='修改原因（重要安排變更必填）';
test('location shortcut opens only the related fields and saves without changing other arrangements',async({page,context})=>{
  const id=await published(context),before=await arrangement(context,id),writes:string[]=[];
  page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/arrangements'))writes.push(r.url());});
  await page.goto('/activities/'+id);
  const entry=page.locator('.event-facts').getByRole('link',{name:'修改地點',exact:true});
  await expect(entry.locator('..')).toContainText('集合地點');await entry.click();
  await expect(page).toHaveURL('/activities/'+id+'/arrangements?edit=location');
  await expect(page.getByRole('dialog',{name:'修改地點',exact:true})).toBeVisible();
  await expect(page.getByText('快捷修改安排',{exact:true}).last()).toBeVisible();
  await expect(page.getByLabel('地點',{exact:true})).toBeFocused();
  await expect(page.getByLabel('活動名稱',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('活動日期',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('費用規則',{exact:true})).toHaveCount(0);
  expect(writes).toEqual([]);
  await page.getByLabel('地點',{exact:true}).fill('新的集合地點');await page.getByLabel(reason,{exact:true}).fill('更換集合地點');
  await page.getByRole('button',{name:'保存活動安排',exact:true}).click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();
  const after=await arrangement(context,id);expect(after.values).toEqual({...before.values,location:'新的集合地點'});expect(writes).toHaveLength(1);
  await page.getByRole('button',{name:'完成，返回活動',exact:true}).click();await expect(page.locator('.event-facts')).toContainText('新的集合地點');
});
test('time shortcut includes related deadlines and can save again while a participant is pending',async({page,context})=>{
  const id=await published(context);await login(context,'bob');await page.goto('/activities/'+id);
  await page.getByRole('button',{name:'本人報名',exact:true}).click();await expect(page.getByRole('heading',{name:'已報名',exact:true})).toBeVisible();
  await login(context);await page.goto('/activities/'+id);
  await page.getByRole('link',{name:'修改時間',exact:true}).click();
  await expect(page.getByLabel('活動日期',{exact:true})).toBeFocused();
  await expect(page.getByLabel('報名截止',{exact:true})).toBeVisible();await expect(page.getByLabel('退出期限',{exact:true})).toBeVisible();
  await expect(page.getByLabel('地點',{exact:true})).toHaveCount(0);
  const before=await arrangement(context,id);
  for(const time of ['19:00:00','20:00:00']){
    await page.getByLabel('開始時間',{exact:true}).fill(time);await page.getByLabel(reason,{exact:true}).fill('調整集合時間');
    await page.getByRole('button',{name:'保存活動安排',exact:true}).click();await expect(page.getByRole('button',{name:'完成，返回活動',exact:true})).toBeVisible();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'完成，返回活動',exact:true}).click();
    await expect(page.locator('.activity-detail-status')).toContainText('1 人待確認');
    await page.getByRole('link',{name:'修改時間',exact:true}).click();await expect(page.getByLabel('開始時間',{exact:true})).toHaveValue(time);
  }
  const after=await arrangement(context,id);expect(after.values.location).toBe(before.values.location);expect(after.values.capacity).toBe(5);expect(after.values.deadline).toBe(before.values.deadline);
});
test('every shortcut opens its corresponding control and empty optional information can be filled',async({page,context})=>{
  const id=await published(context,{feePolicy:'',description:''});
  for(const [name,field,control] of [['修改注意事項','description','注意事項'],['修改費用規則','fee','費用規則'],['修改人數設定','capacity','人數上限'],['修改報名截止','deadline','報名截止'],['修改退出期限','withdrawal','退出期限']] as const){
    await page.goto('/activities/'+id);const entry=page.getByRole('link',{name,exact:true});if(!await entry.isVisible())await page.getByRole('button',{name:'報名期限與其他安排',exact:true}).click();await entry.click();
    await expect(page).toHaveURL('/activities/'+id+'/arrangements?edit='+field);
    await expect(page.getByLabel(control,{exact:true})).toBeFocused();
    await expect(page.getByLabel('活動名稱',{exact:true})).toHaveCount(0);
  }
  await page.getByRole('button',{name:'編輯其他安排',exact:true}).click();await expect(page.getByLabel('活動名稱',{exact:true})).toBeVisible();
});
test('guests have no shortcut and administrators have the same arrangement controls as organizers',async({page,context})=>{
  const id=await published(context);await login(context,'bob');await page.goto('/activities/'+id);await expect(page.getByRole('button',{name:'本人報名',exact:true})).toBeVisible();await expect(page.locator('.activity-arrangement-shortcut')).toHaveCount(0);
  await context.clearCookies();await page.goto('/activities/'+id);await expect(page.getByRole('link',{name:'登入報名',exact:true})).toBeVisible();await expect(page.locator('.activity-arrangement-shortcut')).toHaveCount(0);
  await login(context,'registration-admin');await page.goto('/activities/'+id);
  await expect(page.getByRole('link',{name:'修改時間',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'修改費用規則',exact:true})).toBeVisible();await page.getByRole('button',{name:'報名期限與其他安排',exact:true}).click();await expect(page.getByRole('link',{name:'修改退出期限',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'修改地點',exact:true}).click();await expect(page.getByLabel('地點',{exact:true})).toBeEnabled();
  await page.getByLabel('地點',{exact:true}).fill('管理員協助修改');await page.getByLabel(reason,{exact:true}).fill('協助調整地點');
  await page.getByRole('button',{name:'保存活動安排',exact:true}).click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();
  const saved=await arrangement(context,id);expect(saved.values.location).toBe('管理員協助修改');expect(saved.values.feePolicy).toBe('原費用規則');
  await page.getByRole('button',{name:'完成，返回活動',exact:true}).click();await page.getByRole('link',{name:'修改費用規則',exact:true}).click();await expect(page.getByLabel('費用規則',{exact:true})).toBeEnabled();await page.getByLabel('費用規則',{exact:true}).fill('管理員核對費用');await page.getByLabel(reason,{exact:true}).fill('核對費用');await page.getByRole('button',{name:'保存活動安排',exact:true}).click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();await expect.poll(async()=>(await arrangement(context,id)).values.feePolicy).toBe('管理員核對費用');
});
test('a shortcut displays other unsaved arrangements instead of silently submitting hidden changes',async({page,context})=>{
  const id=await published(context);await page.goto('/activities/'+id+'/arrangements');
  await page.getByLabel('費用規則',{exact:true}).fill('尚未保存的費用規則');
  await expect.poll(async()=>(await durableRows(page)).some(row=>row.key.includes('arrangements:')&&JSON.parse(row.raw).form.feePolicy==='尚未保存的費用規則')).toBe(true);
  page.on('dialog',d=>void d.accept());await page.goto('/activities/'+id+'/arrangements?edit=location');
  await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();
  await expect(page.getByText('原稿還有其他未保存的安排，已一併顯示，請核對後保存。',{exact:true})).toBeVisible();
  await expect(page.getByLabel('費用規則',{exact:true})).toHaveValue('尚未保存的費用規則');await expect(page.getByLabel('活動日期',{exact:true})).toBeVisible();
  await page.getByLabel('地點',{exact:true}).fill('一併修改地點');await page.getByLabel(reason,{exact:true}).fill('核對費用與地點後一併保存');
  await page.getByRole('button',{name:'保存活動安排',exact:true}).click();await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();
  const after=await arrangement(context,id);expect(after.values.feePolicy).toBe('尚未保存的費用規則');expect(after.values.location).toBe('一併修改地點');
});
test('a saved shortcut recovers a failed refresh after reload without sending another modification',async({page,context})=>{
  const id=await published(context);let writes=0,fail=false;
  await page.route('**/api/v2/activities/'+id+'/arrangements',async route=>{
    if(route.request().method()==='PUT'){writes++;const response=await route.fetch();fail=true;return route.fulfill({response});}
    if(fail){fail=false;return route.fulfill({status:503,json:{code:'TEST_UNAVAILABLE',message:'暫時無法讀取'}});}return route.continue();
  });
  await page.goto('/activities/'+id+'/arrangements?edit=location');await page.getByLabel('地點',{exact:true}).fill('已保存的新地點');await page.getByLabel(reason,{exact:true}).fill('調整地點');
  await page.getByRole('button',{name:'保存活動安排',exact:true}).click();await expect(page.getByRole('button',{name:'重新讀取已保存安排',exact:true})).toBeVisible();
  page.on('dialog',d=>void d.accept());await page.reload();await page.getByRole('button',{name:'重新讀取已保存安排',exact:true}).click();
  await expect(page.getByText('活動安排已保存。',{exact:true})).toBeVisible();expect(writes).toBe(1);await expect(page.getByLabel('地點',{exact:true})).toHaveValue('已保存的新地點');
});
test('shortcuts and compact editors fit narrow screens and opening them sends no writes',async({page,context})=>{
  const id=await published(context),writes:string[]=[];
  page.on('request',r=>{if(r.method()!=='GET'&&r.url().includes('/api/'))writes.push(r.url());});
  for(const width of [360,430,1280]){
    await page.setViewportSize({width,height:900});await page.goto('/activities/'+id);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.getByRole('link',{name:'修改地點',exact:true}).click();await expect(page.getByLabel('地點',{exact:true})).toBeFocused();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  expect(writes).toEqual([]);
});
test('an activity that is cancelled has no shortcut and direct quick entry cannot modify it',async({page,context})=>{
  const id=await published(context),current=await arrangement(context,id);
  expect((await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:current.revision,action:'cancel',reason:'取消活動',confirm:true}})).status()).toBe(200);
  await page.goto('/activities/'+id);await expect(page.locator('.activity-arrangement-shortcut')).toHaveCount(0);
  await page.goto('/activities/'+id+'/arrangements?edit=location');
  await expect(page.getByLabel('地點',{exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'保存活動安排',exact:true})).toBeDisabled();
});
