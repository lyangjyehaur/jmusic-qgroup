import { test,expect } from './fixtures';
import { expectControlValue } from './kimi-controls';
import { damageDraft,denyDraftWrites,durableRows } from './draft-helpers';
import type { BrowserContext,Page } from '@playwright/test';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function login(context:BrowserContext,user='alice'){
  await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function headers(context:BrowserContext){
  const session=await(await context.request.get('/api/v2/session')).json();
  return {Origin:origin,'X-Account-Scope':session.scope,'X-CSRF-Token':session.csrf,'Idempotency-Key':crypto.randomUUID()};
}
async function published(context:BrowserContext,values:Record<string,unknown>={}){
  await login(context);
  const created=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{values:{title:'Beta 名冊歷史驗收',category:'约K',location:'驗收地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:10,feePolicy:'現場費用核對',...values}}});
  expect(created.status()).toBe(200);const draft=await created.json();
  expect((await context.request.post('/api/v2/activities/'+draft.id+'/draft/publish',{headers:await headers(context),data:{revision:draft.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);
  return draft.id as string;
}
async function current(context:BrowserContext,id:string,kind='registration'){
  const response=await context.request.get('/api/v2/activities/'+id+'/'+kind,{headers:await headers(context)});
  expect(response.status()).toBe(200);return response.json();
}
async function add(context:BrowserContext,id:string,names:string[],queueMode='individual',intent='registered'){
  const data=await current(context,id),input={revision:data.revision,people:names.map(name=>({isSelf:false,name,note:'',payerKind:'manager'})),queueMode,intent};
  const preview=await context.request.post('/api/v2/activities/'+id+'/registration/preview',{headers:await headers(context),data:input});expect(preview.status()).toBe(200);const prepared=await preview.json();
  expect((await context.request.post('/api/v2/activities/'+id+'/registration',{headers:await headers(context),data:{...input,previewToken:prepared.token,conditionsVersion:prepared.conditionsVersion,acceptConditions:true,acceptPartial:true,confirm:true}})).status()).toBe(200);
  return current(context,id);
}
async function lifecycle(context:BrowserContext,id:string,action:string){
  const data=await current(context,id,'lifecycle');
  expect((await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:data.revision,action,reason:'隔離現場核對',confirm:true}})).status()).toBe(200);
}
async function savePerson(page:Page){
  const save=page.locator('.registration-form .form-actions button[type=submit]');
  await expect(save).toBeVisible();
  const consent=page.getByRole('checkbox',{name:/已核對此人的報名，確認/});
  if(await consent.isVisible())await consent.check();
  await save.click();
  await expect(page.getByText(/^(報名操作已保存。|退出申請已提交，等待管理者處理。)$/).first()).toBeVisible();
}
async function observe(page:Page,note='現場已核對'){
  await button(page,'核對出席（小青）').click();
  await button(page,'遲到').click();
  await page.getByLabel('出席備註',{exact:true}).fill(note);
}
const attendanceConsent=(page:Page)=>page.getByRole('checkbox',{name:'已核對對象、狀態與原因，確認保存現場操作',exact:true});
const base=(id:string)=>'/beta/activities/'+id;

test('history shows actual before and after changes and retains the original list return',async({page,context})=>{
  const id=await published(context),data=await current(context,id,'arrangements');
  expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context),data:{revision:data.revision,values:{...data.values,location:'新驗收地點'},reason:'已核對新地點'}})).status()).toBe(200);
  await page.goto('/beta/activities?q=Beta');await page.getByRole('link').filter({has:page.getByRole('heading',{name:'Beta 名冊歷史驗收',exact:true})}).click();
  await button(page,'更多活動內容').click();await page.getByRole('link',{name:'歷史',exact:true}).click();
  const entry=page.locator('.history-entry').filter({hasText:'修改活動'}).first();await expect(entry.locator('.disclosure-trigger')).not.toContainText('次更新');
  await entry.locator('.disclosure-trigger').click();await expect(entry.locator('.beta-history-stamp')).toContainText('次更新');
  await expect(entry.getByText('驗收地點 → 新驗收地點',{exact:true})).toBeVisible();await expect(entry.getByText('原因：已核對新地點',{exact:true})).toBeVisible();
  await page.goBack();await expect(page).toHaveURL(new RegExp(base(id)+'$'));await button(page,'活動列表').click();await expect(page).toHaveURL('/beta/activities?q=Beta');
});

test('history keeps the exact large cursor and existing entries through a failed next page',async({page,context})=>{
  const id=await published(context),data=await current(context,id,'history'),cursor='900719925474099201';expect(data.entries.length).toBeGreaterThan(1);
  let failed=true;const cursors:string[]=[];
  await page.route('**/api/v2/activities/'+id+'/history*',async route=>{
    const before=new URL(route.request().url()).searchParams.get('before');
    if(before){cursors.push(before);if(failed)return route.fulfill({status:503,json:{code:'UNAVAILABLE',message:'較早紀錄暫時不可讀'}});return route.fulfill({json:{...data,entries:[data.entries.at(-1)],nextBefore:null}});}
    return route.fulfill({json:{...data,entries:[data.entries[0]],nextBefore:cursor}});
  });
  await page.goto(base(id)+'?view=history&from=inbox');await expect(page.locator('.history-entry')).toHaveCount(1);
  await button(page,'載入更早記錄').click();await expect(page.getByText('較早紀錄暫時不可讀',{exact:true})).toBeVisible();await expect(page.locator('.history-entry')).toHaveCount(1);
  failed=false;await button(page,'重新讀取').click();await expect(page.locator('.history-entry')).toHaveCount(2);await expect(button(page,'載入更早記錄')).toHaveCount(0);expect(cursors.length).toBeGreaterThan(1);expect(cursors.every(value=>value===cursor)).toBe(true);
});

test('history removes cached entries when its read authority is revoked',async({page,context})=>{
  const id=await published(context);await page.goto(base(id)+'?view=history');await expect(page.locator('.history-entry').first()).toBeVisible();
  await page.route('**/api/v2/activities/'+id+'/history*',route=>route.fulfill({status:403,json:{code:'FORBIDDEN',message:'已無歷史查看權限'}}));
  await button(page,'更新活動歷史').click();await expect(page.getByText('已無歷史查看權限',{exact:true})).toBeVisible();await expect(page.locator('.history-entry')).toHaveCount(0);
});

test('anonymous roster visits keep login targets and never mount private forms or send writes',async({page,context})=>{
  const id=await published(context);await context.clearCookies();let writes=0;page.on('request',request=>{if(request.method()==='POST')writes++;});
  await page.goto(base(id)+'?view=roster&mode=attendance&person=original');
  await expect(page.getByRole('link',{name:'登入後繼續',exact:true})).toHaveAttribute('href','/beta/login?returnTo='+encodeURIComponent(base(id)+'?view=roster&mode=attendance&person=original'));
  await expect(page.getByLabel('出席狀態',{exact:true})).toHaveCount(0);await expect(button(page,'提交報名操作')).toHaveCount(0);expect(writes).toBe(0);
});

test('management changes the selected same-named attendee and keeps payment identity and Beta location',async({page,context})=>{
  const id=await published(context),before=await add(context,id,['同名同行','同名同行']),people=before.people.filter((p:{name:string})=>p.name==='同名同行');expect(people).toHaveLength(2);
  await page.goto(base(id)+'?view=roster&person='+people[1].id+'&from=inbox');await expect(page.getByRole('dialog',{name:'管理報名'})).toContainText('3. 同名同行');
  await page.getByLabel('公開備註',{exact:true}).fill('第二位的備註');await savePerson(page);await expect(page).toHaveURL(base(id)+'?from=inbox#participants');
  const after=await current(context,id);expect(after.people.find((p:{id:string})=>p.id===people[0].id)).toMatchObject({note:'',payerKind:people[0].payerKind,payerName:people[0].payerName});expect(after.people.find((p:{id:string})=>p.id===people[1].id)).toMatchObject({note:'第二位的備註',payerKind:people[1].payerKind,payerName:people[1].payerName});
  await button(page,'更多活動內容').click();await page.getByRole('link',{name:'歷史',exact:true}).click();await expect(page.locator('.history-entry').filter({hasText:'修改報名'}).first()).toBeVisible();
});

test('companion signup previews partial allocation and saves once in the Beta workspace',async({page,context})=>{
  const id=await published(context,{capacity:2});await page.goto(base(id)+'?view=roster&mode=signup');await page.locator('#signup-name-0').fill('正式同行');await button(page,'新增同行').click();await page.locator('#signup-name-1').fill('候補同行');
  await button(page,'預覽逐人分配').click();const preview=page.getByRole('region',{name:'報名預覽',exact:true});await expect(preview).toContainText('候補同行');await expect(button(page,'確認分配並報名')).toBeDisabled();
  await page.getByRole('checkbox',{name:'接受部分正式、部分候補的分配',exact:true}).check();await expect(page.getByRole('checkbox',{name:/已核對第 .*版安排、費用與逐人分配/})).toHaveCount(0);await button(page,'確認分配並報名').click();await expect(page.getByText('報名已保存；部分人員為候補，請核對名單。',{exact:true})).toBeVisible();await expect(page).toHaveURL(base(id)+'#participants');
  expect((await current(context,id)).people.map((p:{name:string;status:string;payerKind:string})=>({name:p.name,status:p.status,payerKind:p.payerKind}))).toEqual([{name:'小青',status:'confirmed',payerKind:'self'},{name:'正式同行',status:'confirmed',payerKind:'manager'},{name:'候補同行',status:'waiting',payerKind:'manager'}]);
});

test('tentative confirmation and waitlist splitting preserve existing attendee identifiers',async({page,context})=>{
  const id=await published(context,{capacity:1}),before=await add(context,id,['待確認同行'],'individual','tentative'),person=before.people.find((p:{name:string})=>p.name==='待確認同行');
  await page.goto(base(id)+'?view=roster&person='+person.id+'&preset=confirm');await savePerson(page);const confirmed=await current(context,id);expect(confirmed.people.find((p:{id:string})=>p.id===person.id)).toMatchObject({status:'waiting'});
  const queued=await add(context,id,['整組同行甲','整組同行乙'],'together'),first=queued.people.find((p:{name:string})=>p.name==='整組同行甲');
  await page.goto(base(id)+'?view=roster&person='+first.id+'&preset=split');await savePerson(page);
  const after=await current(context,id);expect(after.people.map((p:{id:string})=>p.id)).toEqual(queued.people.map((p:{id:string})=>p.id));expect(after.people.find((p:{id:string})=>p.id===first.id)).toMatchObject({queueMode:'individual',status:'waiting'});
});

test('withdrawal requests retain the original place until an authorized manager approves with a reason',async({page,context})=>{
  const id=await published(context,{withdrawalDeadline:'2020-01-01T00:00:00+08:00'});await login(context,'bob');
  const data=await current(context,id),input={revision:data.revision,people:[{isSelf:true,name:'',note:'',payerKind:'self'}],queueMode:'individual',intent:'registered'},prepared=await(await context.request.post('/api/v2/activities/'+id+'/registration/preview',{headers:await headers(context),data:input})).json();
  expect((await context.request.post('/api/v2/activities/'+id+'/registration',{headers:await headers(context),data:{...input,previewToken:prepared.token,conditionsVersion:prepared.conditionsVersion,acceptConditions:true,acceptPartial:true,confirm:true}})).status()).toBe(200);
  const own=(await current(context,id)).people.find((p:{isMe:boolean})=>p.isMe);await page.goto(base(id)+'?view=roster&person='+own.id+'&preset=withdraw');await page.getByLabel('原因（必填）',{exact:true}).fill('行程衝突');await savePerson(page);expect((await current(context,id)).people[0]).toMatchObject({status:'confirmed',withdrawalRequested:true});
  await login(context);await page.goto(base(id));
  const request=page.getByRole('link',{name:/^處理 .+ 的退出申請$/});
  await expect(request).toHaveText('處理');
  await expect(page.locator('#participants .participant-request')).toHaveText('申請退出');
  await request.click();
  await expect(page.getByRole('dialog',{name:'處理退出申請'})).toContainText('行程衝突');
  await page.getByLabel('原因（必填）',{exact:true}).fill('已協調退出');await savePerson(page);
  await expect(page).toHaveURL(base(id));
  expect((await current(context,id)).people.some((p:{id:string})=>p.id===own.id)).toBe(false);
});

test('unknown registration results keep the original target, request and body through reload',async({page,context})=>{
  const id=await published(context),person=(await current(context,id)).people[0],requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendees/*/registration',async route=>{requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});const response=await route.fetch();await route.fulfill({response,...(requests.length===1?{body:'{'}:{})});});
  await page.goto(base(id)+'?view=roster&person='+person.id);await page.getByLabel('公開備註',{exact:true}).fill('未知結果原稿');await button(page,'保存報名資料').click();await expect(button(page,'重試報名')).toBeVisible();
  page.on('dialog',dialog=>void dialog.accept());await page.reload();await expectControlValue(page.getByLabel('公開備註',{exact:true}),'未知結果原稿');await expect(page.getByLabel('公開備註',{exact:true})).toBeDisabled();expect(requests).toHaveLength(1);const revision=(await current(context,id)).revision;
  await button(page,'重試報名').click();await expect(page.getByText('報名操作已保存。',{exact:true})).toBeVisible();expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);expect((await current(context,id)).revision).toBe(revision);
});

test('failed durable commits send nothing and damaged management drafts remain recoverable',async({page,context})=>{
  const id=await published(context);await page.goto(base(id)+'?view=roster');await page.getByRole('link',{name:'管理 小青 的報名'}).click();await page.getByLabel('公開備註',{exact:true}).fill('尚未送出的備註');await denyDraftWrites(page,'registration:');let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/registration'))writes++;});
  await button(page,'保存報名資料').click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  page.on('dialog',dialog=>void dialog.accept());await page.reload();await damageDraft(page,'registration:','DAMAGED_BETA_MANAGEMENT');await page.reload();await expect(page.getByLabel('公開備註',{exact:true})).toBeDisabled();await button(page,'保全原稿後繼續').click();expect((await durableRows(page,'versions')).map(row=>row.raw)).toContain('DAMAGED_BETA_MANAGEMENT');
});

test('account-switched forms reject writes and leave the previous account draft isolated',async({page,context})=>{
  const id=await published(context);await page.goto(base(id)+'?view=roster');await page.getByRole('link',{name:'管理 小青 的報名'}).click();await page.getByLabel('公開備註',{exact:true}).fill('原帳號管理原稿');await login(context,'bob');await button(page,'保存報名資料').click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();
  page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(page.getByText('這筆報名已不在可管理的名單內。',{exact:true})).toBeVisible();await expect(page.getByLabel('公開備註',{exact:true})).toHaveCount(0);
});

test('attendance saves actual observations without changing places or payment responsibility',async({page,context})=>{
  const id=await published(context);await lifecycle(context,id,'start');const before=await current(context,id,'attendance');await page.goto(base(id)+'?view=roster&mode=attendance');await observe(page);
  await button(page,'實際到場（台北）').click();await button(page,'完成').click();await button(page,'保存出席紀錄').click();await expect(page.getByText('出席紀錄已保存。',{exact:true})).toBeVisible();
  const after=await current(context,id,'attendance');expect(after.confirmed).toBe(before.confirmed);expect(after.people[0]).toMatchObject({id:before.people[0].id,attendance:'late',note:'現場已核對',payerKind:before.people[0].payerKind,payerName:before.people[0].payerName});await expect(page).toHaveURL(base(id)+'?view=roster&mode=attendance');
});

test('onsite signup requires separate fee, capacity and waitlist confirmations',async({page,context})=>{
  const id=await published(context,{capacity:1});await add(context,id,['原候補同行']);await lifecycle(context,id,'start');await page.goto(base(id)+'?view=roster&mode=attendance&preset=onsite');await page.locator('#onsite-name-0').fill('臨時朋友');await page.getByLabel('操作原因（必填）',{exact:true}).fill('現場已協調');await page.getByRole('checkbox',{name:/已與現場參加者核對並接受第 /}).check();await expect(button(page,'保存現場補錄')).toBeDisabled();
  await page.getByRole('checkbox',{name:'本次補錄超過人數上限，已協調並確認超額名額',exact:true}).check();await expect(button(page,'保存現場補錄')).toBeDisabled();await page.getByRole('checkbox',{name:'仍有候補，已協調並確認本次補錄不按原候補排隊',exact:true}).check();await expect(attendanceConsent(page)).toHaveCount(0);await button(page,'保存現場補錄').click();await expect(page.getByText('現場補錄已保存。',{exact:true})).toBeVisible();
  expect(await current(context,id,'attendance')).toMatchObject({confirmed:2,waiting:1});expect((await current(context,id)).people.find((p:{name:string})=>p.name==='原候補同行').status).toBe('waiting');
});

test('unknown attendance results retry the original operation without another observation',async({page,context})=>{
  const id=await published(context);await lifecycle(context,id,'start');const requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendance/*',async route=>{requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});const response=await route.fetch();await route.fulfill({response,...(requests.length===1?{body:'{'}:{})});});
  await page.goto(base(id)+'?view=roster&mode=attendance');await observe(page,'未知出席結果');await button(page,'保存出席紀錄').click();await expect(button(page,'重試保存出席')).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expectControlValue(page.getByLabel('出席備註',{exact:true}),'未知出席結果');expect(requests).toHaveLength(1);const revision=(await current(context,id,'attendance')).revision;
  await button(page,'重試保存出席').click();await expect(page.getByText('出席紀錄已保存。',{exact:true})).toBeVisible();expect(requests[1]).toEqual(requests[0]);expect((await current(context,id,'attendance')).revision).toBe(revision);
});

test('updated attendance preserves input and resets acknowledgements, while narrow views stay within the screen',async({page,context})=>{
  const id=await published(context);await page.goto(base(id)+'?view=roster&mode=attendance');await observe(page,'保留的現場備註');await lifecycle(context,id,'start');await button(page,'更新出席名單').click();await expect(page.getByText('活動、出席或安排已有更新，請先核對最新資料。',{exact:true})).toBeVisible();await expectControlValue(page.getByLabel('出席備註',{exact:true}),'保留的現場備註');await expect(button(page,'保存出席紀錄')).toBeDisabled();await button(page,'核對最新出席與安排，保留輸入').click();await button(page,'保存出席紀錄').click();await expect(page.getByText('出席紀錄已保存。',{exact:true})).toBeVisible();
  for(const width of [320,390,1440])for(const theme of ['light','dark'] as const){await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(page.locator('.beta-activity-roster')).toHaveCSS('display','grid');
    await expect(page.getByRole('group',{name:'名冊操作',exact:true})).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'核對出席',level:1})).toBeVisible();
    await expect(page.getByRole('tablist',{name:'活動內容'})).toHaveCount(0);
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:test.info().outputPath('beta-attendance-mobile.png')});
});

test('legacy roster opens only participants and saved edits resume in a sheet',async({page,context})=>{
  const id=await published(context);
  await page.goto(base(id)+'?view=roster');
  await expect(page.getByRole('region',{name:'報名列表'})).toBeVisible();
  await expect(page.getByRole('group',{name:'名冊操作'})).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('link',{name:'管理 小青 的報名'}).click();
  await page.getByLabel('公開備註',{exact:true}).fill('離開前的原稿');
  await button(page,'返回參加人員').click();
  const dialog=page.getByRole('dialog',{name:'尚未提交的修改',exact:true});
  await dialog.getByRole('button',{name:'保留原稿並離開',exact:true}).click();
  await expect(page).toHaveURL(base(id)+'?view=roster');
  await page.reload();
  await page.getByRole('link',{name:'繼續編輯 · 管理報名'}).click();
  await button(page,'恢復本機原稿').click();await expectControlValue(page.getByLabel('公開備註',{exact:true}),'離開前的原稿');
});

test('compact navigation keeps fee and roster tasks reachable without scrolling the tab list',async({page,context})=>{
  const id=await published(context),before=await add(context,id,['同名同行','同名同行']);
  const guests=before.people.filter((p:{name:string})=>p.name==='同名同行');
  await page.setViewportSize({width:320,height:740});
  await page.goto(base(id)+'?q=music');
  const nav=page.locator('.beta-activity-nav');
  await expect(nav.getByRole('tab')).toHaveText(['活動','分房','歌單']);
  await page.getByRole('link',{name:'管理 同名同行 的報名'}).nth(1).click();
  await expect(page).toHaveURL(new RegExp('person='+guests[1].id+'&view=roster$'));
  await expect(page.getByRole('dialog',{name:'管理報名'})).toContainText('3. 同名同行');
  await expect(page.getByRole('combobox',{name:'報名者',exact:true})).toHaveCount(0);
  await page.goBack();
  await page.getByRole('link',{name:'新增同行',exact:true}).click();
  await expect(page.locator('#signup-name-0')).toBeVisible();
  await expect(page).toHaveURL(/preset=party&view=roster&mode=signup$/);
  await page.goBack();
  await button(page,'更多活動內容').click();
  await page.getByRole('link',{name:'費用',exact:true}).click();
  await expect(page).toHaveURL(base(id)+'?q=music&view=settlement');
  await expect(page.locator('.ledger-summary')).toContainText('尚未發布逐人結算');
  expect((await page.locator('.ledger-summary').innerText()).match(/未發布/g)).toHaveLength(1);
  await expect(page.getByLabel('金額（人民幣）',{exact:true})).not.toBeVisible();
  await expect(page.locator('.beta-fee-facts,.finance-operation-panel')).toHaveCount(0);
  await expect(button(page,'準備結算原稿')).toBeVisible();
  await button(page,'更多活動內容').click();
  // The chevron sits flush with the right edge. Check intermediate frames, too.
  expect(await nav.evaluate(async n=>{
    const widths=[];
    for(let i=0;i<14;i++){
      await new Promise(requestAnimationFrame);
      widths.push(n.scrollWidth-n.clientWidth);
    }
    return Math.max(...widths);
  })).toBe(0);
  await page.getByRole('link',{name:'歷史',exact:true}).click();
  await expect(page).toHaveURL(base(id)+'?q=music&view=history');
  expect(await nav.evaluate(n=>[n,...n.querySelectorAll('[role=tablist]')].every(el=>el.scrollWidth<=el.clientWidth))).toBe(true);
  await page.goBack();await expect(button(page,'準備結算原稿')).toBeVisible();
});

test('focused companion flow keeps the source URL and payment choice, and returns after a single submit',async({page,context})=>{
  const id=await published(context),from=base(id)+'?marker=original';
  await page.setViewportSize({width:320,height:720});await page.goto(from);
  await page.getByRole('link',{name:'新增同行',exact:true}).click();
  await expect(page.locator('.beta-roster-tools')).toHaveCount(0);
  await page.locator('.beta-guest-fields summary').click();
  await expect(page.getByRole('combobox',{name:'付款方式'})).toHaveText('由我付款');
  await page.locator('#signup-name-0').fill('同行甲');
  await button(page,'預覽報名').click();
  await expect(button(page,'確認分配並報名')).toBeEnabled();
  await button(page,'返回修改').click();await expect(page.locator('#signup-name-0')).toHaveValue('同行甲');
  await button(page,'預覽報名').click();
  await expect(page.getByRole('checkbox',{name:/已核對第 .*版安排、費用與逐人分配/})).toHaveCount(0);
  await button(page,'確認分配並報名').click();await expect(page).toHaveURL(from);
  await page.getByText('我的同行 · 1 人',{exact:true}).click();
  await expect(page.locator('.beta-my-guests a')).toContainText('同行甲');
  expect((await current(context,id)).people.filter((p:{name:string})=>p.name==='同行甲')).toHaveLength(1);
});

test('imminent activity links only the current participant’s room and active playlist',async({page,context})=>{
  const id=await published(context),self=(await current(context,id)).people[0];
  await page.route('**/api/v2/activities/'+id,async route=>{
    const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),phase:'ongoing'}});
  });
  await page.route('**/activities/'+id+'/rooms/overview',route=>route.fulfill({json:{
    id,title:'分房測試',revision:1,version:1,kind:'plan',historical:false,created_at:null,can_manage:false,
    has_self:true,self_waiting:false,my_room_id:'r',unassigned:[],rooms:[{id:'r',name:'月見',payer_name:'付款人',
      people:[{id:self.id,name:self.name,status:'confirmed',is_me:true,managed_guest:false,missing:false}]}],
  }}));
  await page.route('**/activities/'+id+'/playlist',route=>route.fulfill({json:{
    id,revision:1,enabled:true,locked:false,canManage:false,canSuggest:false,blocker:'',people:[{id:self.id,name:self.name,status:'confirmed',canReply:true}],
    songs:[{id:'s',title:'測試曲',status:'selected',canRemove:false,submittedBy:'甲',counts:{yes:0,partial:0,no:0,unknown:1,wants:0,waitingYes:0,waitingWants:0},replies:[]}],
  }}));
  await page.goto(base(id)+'?marker=kept');const group=page.getByRole('group',{name:'我的安排'});
  await expect(page.getByRole('link',{name:'調整分房'})).toHaveCount(0);
  await expect(page.locator('.beta-map')).toHaveAttribute('href',/^https:\/\/uri\.amap\.com\/search\?keyword=/);
  await expect(page.locator('.beta-map')).toHaveAttribute('rel','noopener noreferrer');
  await expect(group).toContainText('月見');await expect(group).toContainText('查看歌單');
  await group.getByRole('link',{name:/月見/}).click();await expect(page).toHaveURL(base(id)+'?marker=kept&view=rooms');
});

test('live hosts can mark one person in place, then review finish without ending the activity',async({page,context})=>{
  const id=await published(context);await add(context,id,['小藍']);await lifecycle(context,id,'start');
  await page.setViewportSize({width:320,height:780});await page.goto(base(id));
  await expect(page.getByRole('link',{name:'點名',exact:true})).toBeVisible();
  await button(page,'更多活動操作').click();
  await expect(button(page,'結束活動')).toBeVisible();
  await page.getByRole('link',{name:'調整分房',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'分配包間'})).toBeVisible();
  await expect(page).toHaveURL(base(id)+'?view=rooms');
  await button(page,'關閉包間安排').click();
  await page.goBack();
  await page.getByRole('link',{name:'點名',exact:true}).click();
  await button(page,'標記 小青 到場').click();
  await expect(button(page,'核對出席（小青）')).toContainText('出席');
  await expect(button(page,'標記 小藍 到場')).toBeEnabled();
  await expect(page.getByText('已到 1 / 正式 2',{exact:true})).toBeVisible();
  await button(page,'未核對 1').click();
  await expect(button(page,'核對出席（小青）')).toHaveCount(0);
  await expect(button(page,'標記 小藍 到場')).toBeEnabled();
  await button(page,'未核對 1').click();
  await expect(button(page,'核對出席（小青）')).toBeVisible();
  expect((await current(context,id,'attendance')).people[0]).toMatchObject({attendance:'present',arrivedAt:null,leftAt:null});
  await page.getByRole('link',{name:'結束活動',exact:true}).click();
  await expect(button(page,'確認結束活動')).toBeEnabled();await button(page,'返回活動').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await lifecycle(context,id,'finish');
  await page.goto(base(id)+'?view=roster&mode=attendance');
  await expect(button(page,'核對出席（小藍）')).toBeVisible();
  await expect(button(page,'標記 小藍 到場')).toHaveCount(0);
});

test('retrying a quick attendance mark reuses the saved request after a lost reply',async({page,context})=>{
  const id=await published(context);await lifecycle(context,id,'start');
  const writes:{key:string;body:unknown;url:string}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendance/*',async route=>{
    const request=route.request();
    writes.push({key:request.headers()['idempotency-key']!,body:request.postDataJSON(),url:request.url()});
    const response=await route.fetch();
    if(writes.length===1)await route.abort();else await route.fulfill({response});
  });
  await page.goto(base(id)+'?view=roster&mode=attendance');await button(page,'標記 小青 到場').click();
  await button(page,'重試保存出席').click();
  await expect(button(page,'核對出席（小青）')).toContainText('出席');
  expect(writes).toHaveLength(2);expect(writes[1]).toEqual(writes[0]);
});

test('host edits the selected person in place and returns to the filtered roster',async({page,context})=>{
  const id=await published(context);await add(context,id,['小藍','松','竹','梅','春','夏','秋','冬']);
  await page.goto(base(id)+'?q=keep');await expect(page.locator('#participants .beta-participant-row')).toHaveCount(9);
  const search=page.getByLabel('搜尋參加人員');
  await search.fill('找不到');await expect(page.locator('#participants .beta-participant-row')).toHaveCount(0);
  await page.locator('#participants').getByRole('button',{name:'清除搜尋'}).click();
  await expect(search).toBeFocused();await expect(page.locator('#participants .beta-participant-row')).toHaveCount(9);
  await search.fill('小藍');
  const person=page.getByRole('link',{name:'管理 小藍 的報名'});
  await person.click();const sheet=page.getByRole('dialog',{name:'管理報名'});
  await sheet.getByLabel('公開備註',{exact:true}).fill('提早到場');
  await sheet.getByRole('button',{name:'保存報名資料'}).click();
  await expect(page).toHaveURL(base(id)+'?q=keep');
  await expect(person.locator('svg')).toBeVisible();
  await expect(page.locator('#participants .participant-note')).toHaveText('提早到場');
  await expect(page.getByLabel('搜尋參加人員')).toHaveValue('小藍');
  await page.getByRole('link',{name:'新增報名',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'新增報名'}).locator('#signup-name-0')).toBeVisible();
  await button(page,'返回參加人員').click();await expect(page).toHaveURL(base(id)+'?q=keep');
});
