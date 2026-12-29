import { openActivityTool, expectControlValue, selectControl } from './kimi-controls';
import { test, expect } from './fixtures';
import { durableRows, denyDraftWrites, damageDraft } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const viewer=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function published(context:BrowserContext,patch:Record<string,unknown>={}){
  await login(context);let h=await headers(context);const result=await(await context.request.post('/api/v2/activities/drafts',{headers:h,data:{values:{title:'補報名邀請驗收',category:'约K',location:'測試地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:2,feePolicy:'受邀費用規則',...patch}}})).json();h=await headers(context);expect((await context.request.post('/api/v2/activities/'+result.id+'/draft/publish',{headers:h,data:{revision:result.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);return result.id as string;
}
async function invitations(context:BrowserContext,id:string){return(await context.request.get('/api/v2/activities/'+id+'/invitations',{headers:await headers(context)})).json();}
async function issued(context:BrowserContext,id:string){const current=await invitations(context,id);expect((await context.request.post('/api/v2/activities/'+id+'/invitations',{headers:await headers(context),data:{revision:current.revision,people:[{isSelf:false,name:'受邀同行',note:'邀請公開備註',payerKind:'self'}],reason:'補報名邀請',confirm:true}})).status()).toBe(200);return(await invitations(context,id)).people[0] as {id:string;token:string;name:string};}
const accept=(page:Page)=>page.getByLabel(/^已核對本人身分與第 /);
const issue=(page:Page)=>page.getByLabel('已核對受邀者與原因，確認建立邀請',{exact:true});
async function fill(page:Page){await page.locator('#invite-name-0').fill('受邀同行');await page.getByLabel('邀請原因',{exact:true}).fill('核對補報名');await issue(page).check();}
test('batch invitations reserve no seats, expose individual links and let each person accept the current arrangement',async({page,context})=>{
  const id=await published(context);await page.goto('/activities/'+id);await openActivityTool(page,'補報名邀請');await fill(page);await page.getByRole('button',{name:'新增受邀者',exact:true}).click();await page.locator('#invite-name-1').fill('受邀乙');await issue(page).check();await page.getByRole('button',{name:'建立邀請',exact:true}).click();await expect(page.getByText('邀請已建立。',{exact:true})).toBeVisible();const list=await invitations(context,id);expect(list.people).toHaveLength(2);
  const recipient=await page.getByRole('link',{name:'受邀者連結（受邀同行）',exact:true}).getAttribute('href');expect((await(await context.request.get('/api/v2/activities/'+id)).json()).confirmed).toBe(1);await login(context,'bob');await page.goto(recipient!);await expect(page.getByText('受邀費用規則',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'接受邀請',exact:true})).toBeDisabled();await accept(page).check();await page.getByRole('button',{name:'接受邀請',exact:true}).click();await expect(page.getByText('已接受邀請並保存報名。',{exact:true})).toBeVisible();await page.getByRole('link',{name:'查看活動與報名',exact:true}).click();await expect(page.locator('#participants')).toContainText('小白');expect((await(await context.request.get('/api/v2/activities/'+id)).json()).confirmed).toBe(2);
});
test('private links retain their token through the legacy entry and login gate, granting activity access only on acceptance',async({page,context})=>{
  const id=await published(context,{visibility:'invitation'}),person=await issued(context,id);await context.clearCookies();await page.goto('/?event='+id+'&attendee_invite='+person.token);await expect(page).toHaveURL('/activities/'+id+'/invitations/'+person.token);const loginLink=page.getByRole('link',{name:'登入',exact:true});await expect(loginLink).toBeVisible();expect(await loginLink.getAttribute('href')).toContain(encodeURIComponent('/activities/'+id+'/invitations/'+person.token));await loginLink.click();await expect(page).toHaveURL(/login\?/);await login(context,'bob');
  expect((await context.request.get('/api/v2/activities/'+id,{headers:await headers(context)})).status()).toBe(404);await page.goto('/activities/'+id+'/invitations/'+person.token);await expect(page.getByText('補報名邀請驗收',{exact:true})).toBeVisible();await accept(page).check();await page.getByRole('button',{name:'接受邀請',exact:true}).click();await expect(page.getByText('已接受邀請並保存報名。',{exact:true})).toBeVisible();expect((await context.request.get('/api/v2/activities/'+id,{headers:await headers(context)})).status()).toBe(200);
});
test('waiting requires independent acceptance and reloading changed arrangements resets every confirmation',async({page,context})=>{
  const id=await published(context,{capacity:1}),person=await issued(context,id);await login(context,'bob');await page.goto('/activities/'+id+'/invitations/'+person.token);await expect(accept(page)).toBeDisabled();await page.getByLabel('目前需要候補，我接受候補',{exact:true}).check();await accept(page).check();
  await login(context);const h=await headers(context),current=await(await context.request.get('/api/v2/activities/'+id+'/arrangements',{headers:h})).json();expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:h,data:{revision:current.revision,values:{...current.values,feePolicy:'更新受邀費用'},reason:'調整費用'}})).status()).toBe(200);await login(context,'bob');await page.getByRole('button',{name:'接受邀請',exact:true}).click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();await page.getByRole('button',{name:'核對最新安排與名額',exact:true}).click();await expect(page.getByText('更新受邀費用',{exact:true})).toBeVisible();await expect(accept(page)).not.toBeChecked();await expect(page.getByLabel('目前需要候補，我接受候補',{exact:true})).not.toBeChecked();await page.getByLabel('目前需要候補，我接受候補',{exact:true}).check();await accept(page).check();await page.getByRole('button',{name:'接受邀請',exact:true}).click();await expect(page.getByText('已接受邀請並保存報名。',{exact:true})).toBeVisible();const info=await(await context.request.get('/api/v2/activities/'+id+'/registration',{headers:await headers(context)})).json();expect(info.people[0]).toMatchObject({id:person.id,status:'waiting',isMe:true});
});
test('unknown invitation issue survives reload and reuses the exact operation without creating a second token',async({page,context})=>{
  const id=await published(context),keys:string[]=[],bodies:unknown[]=[];let first=true;await page.route('**/api/v2/activities/'+id+'/invitations',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill({response,...(first?{body:'{'}:{})});first=false;});await page.goto('/activities/'+id+'/invitations');await fill(page);await page.getByRole('button',{name:'建立邀請',exact:true}).click();await expect(page.getByRole('button',{name:'重試邀請',exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expectControlValue(page.locator('#invite-name-0'), '受邀同行');await expect(page.locator('#invite-name-0')).toBeDisabled();await page.getByRole('button',{name:'重試邀請',exact:true}).click();await expect(page.getByText('邀請已建立。',{exact:true})).toBeVisible();expect((await invitations(context,id)).people).toHaveLength(1);expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);
});
test('unknown acceptance remains recoverable after reload when the one-use token preview is already unavailable',async({page,context})=>{
  const id=await published(context,{visibility:'invitation'}),person=await issued(context,id),keys:string[]=[],bodies:unknown[]=[];await login(context,'bob');let first=true;await page.route('**/api/v2/activities/'+id+'/invitations/'+person.token+'/accept',async route=>{keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill({response,...(first?{body:'{'}:{})});first=false;});await page.goto('/activities/'+id+'/invitations/'+person.token);await accept(page).check();await page.getByRole('button',{name:'接受邀請',exact:true}).click();await expect(page.getByRole('button',{name:'重試邀請',exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();expect((await context.request.get('/api/v2/activities/'+id+'/invitations/'+person.token)).status()).toBe(404);await page.getByRole('button',{name:'重試邀請',exact:true}).click();await expect(page.getByText('已接受邀請並保存報名。',{exact:true})).toBeVisible();expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);
});
test('revocation selects the stable attendee and removes the invitation without admitting another account',async({page,context})=>{
  const id=await published(context),person=await issued(context,id);await page.goto('/activities/'+id+'/invitations');await page.getByRole('link',{name:'撤銷此邀請（受邀同行）',exact:true}).click();await expectControlValue(page.getByLabel('報名者',{exact:true}), person.id);await selectControl(page.getByLabel('報名操作',{exact:true}), 'withdraw');await page.getByLabel(/^已核對此人的報名，確認/).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByText('報名操作已保存。',{exact:true})).toBeVisible();await login(context,'bob');await page.goto('/activities/'+id+'/invitations/'+person.token);await expect(page.getByText('邀請不存在、已使用或已撤銷',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'接受邀請',exact:true})).toHaveCount(0);
});
test('storage denial blocks sending, damaged drafts are preserved and the invitation layout fits a phone',async({page,context})=>{
  const id=await published(context);await page.goto('/activities/'+id+'/invitations');await fill(page);let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/invitations'))writes++;});await denyDraftWrites(page,'activity-draft:invitations:');await page.getByRole('button',{name:'建立邀請',exact:true}).click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const clean=await context.newPage();try{await clean.goto('/activities/'+id+'/invitations');await clean.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await expect(clean.locator('#invite-name-0')).toBeEnabled();await damageDraft(clean,'activity-draft:invitations:','damaged invitation');clean.on('dialog',dialog=>void dialog.accept());await clean.reload();await expect(clean.locator('#invite-name-0')).toBeDisabled();await clean.getByRole('button',{name:'保全原稿後繼續',exact:true}).click();expect((await durableRows(clean,'versions')).map(row=>row.raw)).toContain('damaged invitation');await fill(clean);await clean.getByRole('button',{name:'建立邀請',exact:true}).click();await expect(clean.getByText('邀請已建立。',{exact:true})).toBeVisible();await clean.setViewportSize({width:360,height:800});await clean.getByRole('heading',{name:'未接受的邀請',exact:true}).scrollIntoViewIfNeeded();expect(await clean.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await clean.screenshot({path:'test-results/unified-invitations-mobile.png'});}finally{await clean.close();}
});
test('account switching rejects the prior invitation form and cross-tab logout cannot resurrect a delayed acceptance',async({page,context})=>{
  const id=await published(context),person=await issued(context,id);await page.goto('/activities/'+id+'/invitations');await fill(page);await login(context,'bob');await page.getByRole('button',{name:'建立邀請',exact:true}).click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.goto('/activities/'+id+'/invitations/'+person.token);let release!:()=>void,seen!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),intercepted=new Promise<void>(resolve=>{seen=resolve;});await page.route('**/api/v2/activities/'+id+'/invitations/'+person.token+'/accept',async route=>{const response=await route.fetch();seen();await gate;await route.fulfill({response});});await accept(page).check();await page.getByRole('button',{name:'接受邀請',exact:true}).click();await intercepted;
  const account=await context.newPage();try{await account.goto('/me/accounts');await account.getByRole('button',{name:'登出此裝置',exact:true}).click();await expect(page.getByRole('button',{name:'重試邀請',exact:true})).toHaveCount(0);release();await expect.poll(()=>durableRows(page)).toEqual([]);await expect.poll(()=>durableRows(page,'versions')).toEqual([]);await expect(page.getByText('已接受邀請並保存報名。',{exact:true})).toHaveCount(0);}finally{release();await account.close();}
});

test('P2D batch invitations keep individual links and require waiting consent',async({page,context})=>{
  const id=await published(context,{capacity:1});
  const base='/beta/activities/'+id;
  await page.setViewportSize({width:320,height:720});await page.goto(base+'?view=roster');
  await page.getByRole('button',{name:'更多名單操作'}).click();
  await page.getByRole('link',{name:'補報名邀請',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'補報名邀請'});
  await expect(sheet.getByRole('button',{name:'建立邀請'})).toBeDisabled();
  await sheet.getByLabel('受邀者稱呼').fill('小白');
  await sheet.getByText('公開備註',{exact:true}).click();
  await sheet.getByLabel('公開備註').fill('自備飲料');
  await page.getByRole('button',{name:'新增受邀者'}).click();
  await page.getByLabel('受邀者稱呼').last().fill('小黑');
  await page.getByLabel('邀請原因').fill('補報名');
  await expect(sheet.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button',{name:'建立邀請',exact:true}).click();
  const link=await page.getByRole('link',{name:'受邀者連結（小白）'}).getAttribute('href');
  expect(link).toContain(base+'/invitations/');
  await expect(page.getByRole('button',{name:'複製連結'})).toHaveCount(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const pending=await invitations(context,id);
  expect(pending.people).toHaveLength(2);
  const target=pending.people.find((p:{name:string})=>p.name==='小白');
  await expect(page.locator('.invite-list li').filter({hasText:'小白'}).getByText('管理或撤銷')).toHaveAttribute('href',base+'?view=roster&person='+target.id);
  await page.locator('.invite-list li').filter({hasText:'小白'}).getByText('管理或撤銷').click();
  await expect(page.getByRole('dialog',{name:'管理報名'}).locator('.beta-selected-person')).toContainText('小白');
  await page.getByRole('button',{name:'返回參加人員'}).click();
  await expect(page).toHaveURL(base+'/invitations');
  await expect(sheet).toContainText('自備飲料');
  await expect(sheet.getByRole('button',{name:'複製連結'})).toHaveCount(2);
  await sheet.getByRole('button',{name:'關閉',exact:true}).click();
  await expect(page).toHaveURL(base+'?view=roster');
  await login(context,'bob');await page.goto(link!);
  const confirm=page.getByRole('checkbox',{name:/已核對本人/});
  await expect(confirm).toBeDisabled();
  await page.getByRole('checkbox',{name:/我接受候補/}).click();await confirm.click();
  await page.getByRole('button',{name:'接受邀請',exact:true}).click();
  await expect(page.getByRole('link',{name:'查看活動與報名'})).toBeVisible();
  expect((await (await context.request.get('/api/v2/activities/'+id,{headers:await headers(context)})).json()).waiting).toBe(1);
});

test('Beta invitation recovery retries the same request without issuing duplicate links',async({page,context})=>{
  const id=await published(context);
  const body:{key:string;input:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/invitations',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    body.push({key:route.request().headers()['idempotency-key']!,input:route.request().postDataJSON()});
    const response=await route.fetch();
    await route.fulfill({response,...(body.length===1?{body:'{'}:{})});
  });
  await page.goto('/beta/activities/'+id+'/invitations');
  await page.getByLabel('受邀者稱呼').fill('受邀同行');
  await page.getByLabel('邀請原因').fill('核對邀請');
  await page.getByRole('button',{name:'建立邀請'}).click();
  const retry=page.getByRole('button',{name:'重試邀請'});
  await expect(retry).toBeEnabled();
  page.on('dialog',dialog=>void dialog.accept());
  await page.reload();
  await expect(retry).toBeEnabled();
  expect(body).toHaveLength(1);
  await retry.click();
  await expect(page.getByRole('button',{name:'複製連結'})).toHaveCount(1);
  expect(body[1]).toEqual(body[0]);
  expect((await invitations(context,id)).people).toHaveLength(1);
});
