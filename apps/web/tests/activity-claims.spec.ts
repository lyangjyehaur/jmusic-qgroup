import { selectControl, expectControlValue } from './kimi-controls';
import { test, expect } from './fixtures';
import { durableRows, denyDraftWrites, damageDraft } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const viewer=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function setup(context:BrowserContext,payerKind='manager',patch:Record<string,unknown>={},manager='alice'){
  await login(context);let h=await headers(context);const result=await(await context.request.post('/api/v2/activities/drafts',{headers:h,data:{values:{title:'代報認領驗收',category:'约K',location:'私有活動地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:4,feePolicy:'原費用規則',...patch}}})).json();h=await headers(context);expect((await context.request.post('/api/v2/activities/'+result.id+'/draft/publish',{headers:h,data:{revision:result.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);
  await login(context,manager);h=await headers(context);const current=await(await context.request.get('/api/v2/activities/'+result.id+'/registration',{headers:h})).json(),values={revision:current.revision,people:[{isSelf:false,name:'被代報同行',note:'原同行備註',payerKind}],queueMode:'individual',intent:'registered'},p=await(await context.request.post('/api/v2/activities/'+result.id+'/registration/preview',{headers:h,data:values})).json();h=await headers(context);expect((await context.request.post('/api/v2/activities/'+result.id+'/registration',{headers:h,data:{...values,previewToken:p.token,conditionsVersion:p.conditionsVersion,acceptConditions:true,acceptPartial:true,confirm:true}})).status()).toBe(200);const roster=await(await context.request.get('/api/v2/activities/'+result.id+'/registration',{headers:h})).json();return {id:result.id as string,person:roster.people.find((p:{isGuest:boolean})=>p.isGuest) as {id:string}};
}
async function info(context:BrowserContext,id:string){return(await context.request.get('/api/v2/activities/'+id+'/claims',{headers:await headers(context)})).json();}
async function issued(context:BrowserContext,id:string,personId:string){const current=await info(context,id);expect((await context.request.post('/api/v2/activities/'+id+'/claims',{headers:await headers(context),data:{revision:current.revision,attendeeId:personId,reason:'本人核對',confirm:true}})).status()).toBe(200);return(await info(context,id)).claims.find((c:{status:string})=>c.status==='invited') as {id:string;token:string};}
const final=(page:Page)=>page.getByLabel(/^已核對對象、原因與付款責任，確認/);
async function request(page:Page){await expect(page.getByRole('button',{name:'提交認領申請',exact:true})).toBeDisabled();await page.getByLabel('我就是這位被代報的參加者',{exact:true}).check();await expect(page.getByRole('button',{name:'提交認領申請',exact:true})).toBeDisabled();await page.getByLabel('保留原付款責任、隊位與同意紀錄，不移轉或合併款項',{exact:true}).check();await page.getByLabel('確認以目前帳號提交本人認領申請',{exact:true}).check();await page.getByRole('button',{name:'提交認領申請',exact:true}).click();}
async function chooseClaim(page:Page,id:string,decision='approve'){await selectControl(page.getByLabel('處理對象',{exact:true}), 'claim:'+id);await selectControl(page.getByLabel('認領操作',{exact:true}), decision);await page.getByLabel('認領原因',{exact:true}).fill('已當面核對');if(decision==='approve')await page.getByLabel('已核對申請人就是這位參加者',{exact:true}).check();await final(page).check();}
for(const payer of ['self','manager'])test('claiming a '+payer+'-paid companion keeps the stable attendee, place, original payment and shared activity flow',async({page,context})=>{
  const {id,person}=await setup(context,payer);await page.goto('/activities/'+id);await expect(page.locator('#participants .participant-row').filter({has:page.getByRole('button',{name:'查看 被代報同行 的成分',exact:true})}).getByRole('link',{name:'邀請本人認領',exact:true})).toBeVisible();await page.locator('#participants').getByRole('link',{name:'邀請本人認領',exact:true}).click();await expectControlValue(page.getByLabel('處理對象',{exact:true}), 'person:'+person.id);await page.getByLabel('認領原因',{exact:true}).fill('本人核對');await final(page).check();await page.getByRole('button',{name:'建立認領邀請',exact:true}).click();await expect(page.getByText('認領邀請已建立。',{exact:true})).toBeVisible();const claim=(await info(context,id)).claims[0];const link=await page.getByRole('link',{name:'本人認領連結（被代報同行）',exact:true}).getAttribute('href');await login(context,'bob');await page.goto(link!);await expect(page.getByText(payer==='self'?'被代報同行（參加者本人）':'小青（原代報管理人）',{exact:true})).toBeVisible();await request(page);await expect(page.getByText('你的申請正在等待管理人核對。',{exact:true})).toBeVisible();await login(context);await page.goto('/activities/'+id+'/claims');await chooseClaim(page,claim.id);await page.getByRole('button',{name:'提交認領處理',exact:true}).click();await expect(page.getByText('認領處理已保存。',{exact:true})).toBeVisible();await login(context,'bob');await page.goto(link!);await expect(page.getByText('已認領為 小白，原隊位與付款責任保留。',{exact:true})).toBeVisible();await page.getByRole('link',{name:'查看活動與報名',exact:true}).click();const roster=page.locator('#participants');await expect(roster).toContainText('小白');await expect(roster).toContainText('原同行備註');await expect(roster).not.toContainText('付款：');const managed=await(await context.request.get('/api/v2/activities/'+id+'/registration',{headers:await headers(context)})).json();expect(managed.people[0]).toMatchObject({id:person.id,isMe:true,status:'confirmed',paymentLocked:true,payerName:payer==='self'?'被代報同行':'小青'});
});
test('a private legacy claim link previews only identity and original payment, and the request grants no activity access',async({page,context})=>{
  const {id,person}=await setup(context,'manager',{visibility:'invitation'}),claim=await issued(context,id,person.id);await context.clearCookies();await page.goto('/?event='+id+'&claim='+claim.token);await expect(page).toHaveURL('/activities/'+id+'/claims/'+claim.token);const gate=page.getByRole('link',{name:'登入',exact:true});await expect(gate).toBeVisible();expect(await gate.getAttribute('href')).toContain(encodeURIComponent('/activities/'+id+'/claims/'+claim.token));await login(context,'bob');await page.reload();await expect(page.getByText('被代報同行 · 正式',{exact:true})).toBeVisible();await expect(page.getByText('私有活動地點',{exact:true})).toHaveCount(0);await request(page);await expect(page.getByText('你的申請正在等待管理人核對。',{exact:true})).toBeVisible();expect((await context.request.get('/api/v2/activities/'+id,{headers:await headers(context)})).status()).toBe(404);expect((await context.request.get('/api/v2/activities/'+id+'/roster',{headers:await headers(context)})).status()).toBe(404);
});
test('rejection, replacement and revocation keep claim history and reject consumed links without changing the attendee',async({page,context})=>{
  const {id,person}=await setup(context),claim=await issued(context,id,person.id);await login(context,'bob');await page.goto('/activities/'+id+'/claims/'+claim.token);await request(page);await expect(page.getByText('你的申請正在等待管理人核對。',{exact:true})).toBeVisible();await login(context);await page.goto('/activities/'+id+'/claims');await chooseClaim(page,claim.id,'reject');await page.getByRole('button',{name:'提交認領處理',exact:true}).click();await expect(page.getByText('認領處理已保存。',{exact:true})).toBeVisible();await selectControl(page.getByLabel('處理對象',{exact:true}), 'person:'+person.id);await page.getByLabel('認領原因',{exact:true}).fill('重新本人核對');await final(page).check();await page.getByRole('button',{name:'建立認領邀請',exact:true}).click();await expect(page.getByText('認領邀請已建立。',{exact:true})).toBeVisible();const next=(await info(context,id)).claims.find((c:{status:string})=>c.status==='invited');await chooseClaim(page,next.id,'revoke');await page.getByRole('button',{name:'提交認領處理',exact:true}).click();await expect(page.getByText('認領處理已保存。',{exact:true})).toBeVisible();await login(context,'bob');await page.goto('/activities/'+id+'/claims/'+next.token);await expect(page.getByText('認領連結不存在、已使用、撤銷或過期',{exact:true})).toBeVisible();const activity=await(await context.request.get('/api/v2/activities/'+id+'/roster',{headers:await headers(context)})).json();expect(activity.participants.find((p:{id:string})=>p.id===person.id)).toMatchObject({name:'被代報同行',isGuest:true});
});
test('unknown issue and request reuse the same operations across reload without duplicate invitations or applications',async({page,context})=>{
  const {id,person}=await setup(context),keys:string[]=[],bodies:unknown[]=[];let first=true;await page.route('**/api/v2/activities/'+id+'/claims',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill({response,...(first?{body:'{'}:{})});first=false;});await page.goto('/activities/'+id+'/claims?person='+person.id);await page.getByLabel('認領原因',{exact:true}).fill('本人核對');await final(page).check();await page.getByRole('button',{name:'建立認領邀請',exact:true}).click();await expect(page.getByRole('button',{name:'重試認領',exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await page.getByRole('button',{name:'重試認領',exact:true}).click();await expect(page.getByText('認領邀請已建立。',{exact:true})).toBeVisible();const list=await info(context,id);expect(list.claims).toHaveLength(1);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);const claim=list.claims[0];await login(context,'bob');let firstRequest=true;await page.route('**/api/v2/activities/'+id+'/claims/preview/'+claim.token+'/request',async route=>{keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill({response,...(firstRequest?{body:'{'}:{})});firstRequest=false;});await page.goto('/activities/'+id+'/claims/'+claim.token);await request(page);await expect(page.getByRole('button',{name:'重試認領',exact:true})).toBeVisible();await page.reload();await page.getByRole('button',{name:'重試認領',exact:true}).click();await expect(page.getByText('認領申請已提交，請等待管理人核對。',{exact:true})).toBeVisible();expect(keys).toHaveLength(4);expect(keys[2]).toBe(keys[3]);expect(bodies[2]).toEqual(bodies[3]);
});
test('unknown approval recovers after management has transferred and the original manager can no longer select the person',async({page,context})=>{
  const {id,person}=await setup(context,'manager',{},'bob'),claim=await issued(context,id,person.id);await login(context,'auth-owner');await page.goto('/activities/'+id+'/claims/'+claim.token);await request(page);await expect(page.getByText('你的申請正在等待管理人核對。',{exact:true})).toBeVisible();await login(context,'bob');const keys:string[]=[],bodies:unknown[]=[];let first=true;await page.route('**/api/v2/activities/'+id+'/claims/'+claim.id,async route=>{keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());const response=await route.fetch();await route.fulfill({response,...(first?{body:'{'}:{})});first=false;});await page.goto('/activities/'+id+'/claims');await chooseClaim(page,claim.id);await page.getByRole('button',{name:'提交認領處理',exact:true}).click();await expect(page.getByRole('button',{name:'重試認領',exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();expect((await info(context,id)).claims).toEqual([]);await page.getByRole('button',{name:'重試認領',exact:true}).click();await expect(page.getByText('認領處理已保存。',{exact:true})).toBeVisible();expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);await expect(page.getByText('目前沒有可由此帳號邀請或處理的代報認領。',{exact:true})).toBeVisible();
});
test('revision conflicts retain reasons and require explicit rechecking and renewed identity verification',async({page,context})=>{
  const {id,person}=await setup(context),claim=await issued(context,id,person.id);await login(context,'bob');await page.goto('/activities/'+id+'/claims/'+claim.token);await request(page);await expect(page.getByText('你的申請正在等待管理人核對。',{exact:true})).toBeVisible();await login(context);await page.goto('/activities/'+id+'/claims');await chooseClaim(page,claim.id);const h=await headers(context),a=await(await context.request.get('/api/v2/activities/'+id+'/arrangements',{headers:h})).json();expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:h,data:{revision:a.revision,values:{...a.values,description:'更新注意事項'},reason:'安排更新'}})).status()).toBe(200);await page.getByRole('button',{name:'提交認領處理',exact:true}).click();await expect(page.getByText('活動或名單已有更新；輸入仍保留，請核對目前安排後再保存',{exact:true})).toBeVisible();await page.getByRole('button',{name:'核對最新資料，保留輸入',exact:true}).click();await expectControlValue(page.getByLabel('認領原因',{exact:true}), '已當面核對');await expect(page.getByLabel('已核對申請人就是這位參加者',{exact:true})).not.toBeChecked();await expect(final(page)).not.toBeChecked();await page.getByLabel('已核對申請人就是這位參加者',{exact:true}).check();await final(page).check();await page.getByRole('button',{name:'提交認領處理',exact:true}).click();await expect(page.getByText('認領處理已保存。',{exact:true})).toBeVisible();
});
test('duplicate本人 receives an actionable block, storage denial prevents writes and damaged claim drafts remain recoverable on a phone',async({page,context})=>{
  const {id,person}=await setup(context),claim=await issued(context,id,person.id);await page.goto('/activities/'+id+'/claims/'+claim.token);await expect(page.getByText('你已有本人報名，請先與管理人核對重複項；名額與款項不會自動合併。',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'提交認領申請',exact:true})).toHaveCount(0);await page.goto('/activities/'+id+'/claims?person='+person.id);await page.getByLabel('認領原因',{exact:true}).fill('本人核對');await final(page).check();let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/claims'))writes++;});await denyDraftWrites(page,'activity-draft:claims:');await page.getByRole('button',{name:'建立認領邀請',exact:true}).click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const clean=await context.newPage();try{await clean.goto('/activities/'+id+'/claims');await clean.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await expect(clean.getByLabel('處理對象',{exact:true})).toBeEnabled();await damageDraft(clean,'activity-draft:claims:','damaged claim draft');clean.on('dialog',dialog=>void dialog.accept());await clean.reload();await expect(clean.getByLabel('處理對象',{exact:true})).toBeDisabled();await clean.getByRole('button',{name:'保全原稿後繼續',exact:true}).click();expect((await durableRows(clean,'versions')).map(row=>row.raw)).toContain('damaged claim draft');await clean.setViewportSize({width:360,height:800});await clean.getByRole('heading',{name:'認領紀錄',exact:true}).scrollIntoViewIfNeeded();expect(await clean.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await clean.screenshot({path:'test-results/unified-claims-mobile.png'});}finally{await clean.close();}
});
test('account switches reject old claim forms, while cross-tab logout clears a delayed request and cannot restore identity input',async({page,context})=>{
  const {id,person}=await setup(context),claim=await issued(context,id,person.id);await page.goto('/activities/'+id+'/claims?person='+person.id);await page.getByLabel('認領原因',{exact:true}).fill('本人核對');await final(page).check();await login(context,'bob');await page.getByRole('button',{name:'建立認領邀請',exact:true}).click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.goto('/activities/'+id+'/claims/'+claim.token);let release!:()=>void,seen!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),intercepted=new Promise<void>(resolve=>{seen=resolve;});await page.route('**/api/v2/activities/'+id+'/claims/preview/'+claim.token+'/request',async route=>{const response=await route.fetch();seen();await gate;await route.fulfill({response});});await request(page);await intercepted;const account=await context.newPage();try{await account.goto('/me/accounts');await account.getByRole('button',{name:'登出此裝置',exact:true}).click();await expect(page.getByRole('button',{name:'重試認領',exact:true})).toHaveCount(0);release();await expect.poll(()=>durableRows(page)).toEqual([]);await expect.poll(()=>durableRows(page,'versions')).toEqual([]);await expect(page.getByText('認領申請已提交，請等待管理人核對。',{exact:true})).toHaveCount(0);}finally{release();await account.close();}
});

test('P2D keeps the selected guest and payment through a private Beta claim',async({page,context})=>{
  const {id,person}=await setup(context,'manager',{visibility:'invitation'});
  await page.setViewportSize({width:320,height:720});
  const base='/beta/activities/'+id;
  await page.goto(base);
  await page.getByRole('link',{name:'邀請本人認領'}).click();
  await expect(page).toHaveURL(base+'/claims?person='+person.id);
  await expect(page.getByRole('dialog',{name:'代報認領'})).toContainText('被代報同行');
  await expect(page.getByRole('combobox',{name:'處理對象'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'建立認領邀請'})).toBeDisabled();
  await page.getByLabel('認領原因').fill('當面核對');
  await page.getByRole('button',{name:'建立認領邀請',exact:true}).click();
  const token=await page.getByRole('link',{name:/本人認領連結/}).getAttribute('href');
  expect(token).toContain(base+'/claims/');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await login(context,'bob');await page.goto(token!);
  await expect(page.getByText('小青（原代報管理人）')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('私有活動地點');
  await page.getByRole('checkbox',{name:/我就是/}).click();
  await expect(page.getByRole('button',{name:'提交認領申請'})).toBeDisabled();
  await page.getByRole('checkbox',{name:/保留原付款/}).click();
  await page.getByRole('button',{name:'提交認領申請',exact:true}).click();
  await expect(page.getByText('你的申請正在等待管理人核對。')).toBeVisible();
  expect((await context.request.get('/api/v2/activities/'+id,{headers:await headers(context)})).status()).toBe(404);
  await login(context);await page.goto(base+'/claims');
  await page.getByRole('button',{name:'核對申請',exact:true}).click();
  await page.getByLabel('認領原因').fill('本人已核對');
  const submit=page.getByRole('button',{name:'通過認領',exact:true});
  await expect(submit).toBeDisabled();
  await page.getByRole('checkbox',{name:/已核對申請人/}).click();
  await submit.click();await expect(page.getByText('已通過',{exact:true})).toBeVisible();
  await login(context,'bob');await page.goto(token!);
  await expect(page.getByText(/已認領為 小白/)).toBeVisible();
  const data=await (await context.request.get('/api/v2/activities/'+id+'/registration',{headers:await headers(context)})).json();
  expect(data.people[0]).toMatchObject({id:person.id,isMe:true,paymentLocked:true,payerName:'小青'});
});

test('Beta claim links keep the target on reload and require confirmation to replace a live link',async({page,context})=>{
  const {id,person}=await setup(context);
  const base='/beta/activities/'+id, target=base+'/claims?person='+person.id;
  await page.goto(target);
  const sheet=page.getByRole('dialog',{name:'代報認領'});
  await expect(sheet.getByLabel('認領原因')).toBeEnabled();
  await sheet.getByRole('button',{name:'關閉',exact:true}).click();
  await expect(page).toHaveURL(base+'#participants');
  const claim=await issued(context,id,person.id);
  await page.goto(target);
  const link=sheet.getByRole('link',{name:/本人認領連結/});
  await expect(link).toHaveAttribute('href',base+'/claims/'+claim.token);
  await sheet.getByRole('button',{name:'重新邀請'}).click();
  await sheet.getByLabel('認領原因').fill('需要重新發送');
  const replace=sheet.getByRole('button',{name:'重新建立邀請'});
  await expect(replace).toBeDisabled();
  await sheet.getByRole('checkbox',{name:/重新邀請會撤銷/}).click();
  await replace.click();
  await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute('href',base+'/claims/'+claim.token);
  await page.reload();
  await sheet.getByRole('button',{name:'撤銷邀請',exact:true}).click();
  await sheet.getByLabel('認領原因').fill('已取消');
  await sheet.getByRole('button',{name:'撤銷認領邀請'}).click();
  await expect(link).toHaveCount(0);
  await expect.poll(async()=>(await info(context,id)).claims.filter((c:{status:string})=>c.status==='revoked')).toHaveLength(2);
});
