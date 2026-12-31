import { test,expect } from './fixtures';
import { selectControl,expectControlValue } from './kimi-controls';
import { damageDraft,denyDraftWrites,durableRows } from './draft-helpers';
import type { BrowserContext,Page } from '@playwright/test';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const base=(id:string)=>'/beta/activities/'+encodeURIComponent(id);
const conditions=(id:string)=>base(id)+'?view=roster&mode=conditions';
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const consent=(page:Page)=>page.getByRole('checkbox',{name:/已核對第 \d+ 版安排，確認提交此人的決定/});
async function login(context:BrowserContext,user='alice'){
  await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function headers(context:BrowserContext){
  const session=await(await context.request.get('/api/v2/session')).json();
  return {Origin:origin,'X-Account-Scope':session.scope,'X-CSRF-Token':session.csrf,'Idempotency-Key':crypto.randomUUID()};
}
async function current(context:BrowserContext,id:string,kind='conditions'){
  const response=await context.request.get('/api/v2/activities/'+id+'/'+kind,{headers:await headers(context)});
  expect(response.status()).toBe(200);return response.json();
}
async function published(context:BrowserContext,owner='alice',withdrawalDeadline?:string){
  await login(context,owner);
  const created=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{values:{title:'Beta 安排確認',category:'约K',location:'原地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:10,feePolicy:'原費用',withdrawalDeadline}}});
  expect(created.status()).toBe(200);const draft=await created.json();
  expect((await context.request.post('/api/v2/activities/'+draft.id+'/draft/publish',{headers:await headers(context),data:{revision:draft.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);return draft.id as string;
}
async function add(context:BrowserContext,id:string,self=false){
  const data=await current(context,id,'registration'),values={revision:data.revision,people:[{isSelf:self,name:self?'':'同行確認',note:'原報名備註',payerKind:self?'self':'manager'}],queueMode:'individual',intent:'registered'};
  const preview=await context.request.post('/api/v2/activities/'+id+'/registration/preview',{headers:await headers(context),data:values});expect(preview.status()).toBe(200);const result=await preview.json();
  expect((await context.request.post('/api/v2/activities/'+id+'/registration',{headers:await headers(context),data:{...values,previewToken:result.token,conditionsVersion:result.conditionsVersion,acceptConditions:true,acceptPartial:true,confirm:true}})).status()).toBe(200);
}
async function revise(context:BrowserContext,id:string,feePolicy='新的費用'){
  const data=await current(context,id,'arrangements');expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context),data:{revision:data.revision,values:{...data.values,feePolicy},reason:'費用更正'}})).status()).toBe(200);
}
async function companion(context:BrowserContext){const id=await published(context);await add(context,id);await revise(context,id);return id;}
const respond=(page:Page)=>page.getByRole('button',{name:/^(確認接受第 \d+ 版安排|送出暫不同意回覆)$/});
async function choose(page:Page,decision='accepted',reason='',person='2. 同行確認'){
  await selectControl(page.getByRole('combobox',{name:'報名者',exact:true}),{label:person});
  if(page.url().includes('/beta/')){
    await button(page,decision==='accepted'?'接受新安排':'暫不同意新安排').click();
    const input=page.getByLabel('原因（暫不同意時必填）',{exact:true});
    if(reason&&!await input.isVisible())await page.getByText('補充原因（選填）',{exact:true}).click();
    if(reason||await input.isVisible())await input.fill(reason);
    return;
  }
  await selectControl(page.getByRole('combobox',{name:'決定',exact:true}),{label:decision==='accepted'?'接受新安排':'暫不同意新安排'});
  await page.getByLabel('原因（暫不同意時必填）',{exact:true}).fill(reason);await consent(page).check();
}

test('Beta arrangement entry and person links retain registration and old acceptance when declined',async({page,context})=>{
  const id=await companion(context),before=await current(context,id,'registration');await page.goto(base(id));
  await expect(button(page,'更多活動內容')).toBeVisible();await expect(page.getByRole('tab')).toHaveCount(3);
  const roster=page.locator('.beta-roster');await expect(roster).toContainText('安排待確認');
  const entry=roster.getByRole('link',{name:'核對 同行確認 的安排',exact:true});await expect(entry).toHaveAttribute('href',/person=.*view=roster&mode=conditions$/);await entry.click();
  await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();await expect(page.getByRole('combobox',{name:'報名者',exact:true})).toHaveText('2. 同行確認');
  await button(page,'暫不同意新安排').click();await respond(page).click();await expect(page.getByText('暫不同意新安排時請填寫原因（最多 200 字）。',{exact:true})).toBeVisible();
  await page.getByLabel('原因（暫不同意時必填）',{exact:true}).fill('需要先核對預算');await respond(page).click();await expect(page.getByText('同行確認 · 暫不同意 · 已接受版本 1',{exact:true})).toBeVisible();
  const declined=await current(context,id,'registration');expect(declined.people).toEqual(before.people);
  await choose(page);await respond(page).click();await expect(page.getByText('同行確認 · 已接受第 2 版',{exact:true})).toBeVisible();await expect(page).toHaveURL(/view=roster&mode=conditions$/);
  await page.getByRole('tab',{name:'活動',exact:true}).click();await expect(roster).not.toContainText('安排待確認');await expect(roster).not.toContainText('暫不同意新安排');
  await expect(roster.getByRole('link',{name:/核對 .* 的安排/})).toHaveCount(0);
  await button(page,'更多活動內容').click();await page.getByRole('link',{name:'活動安排',exact:true}).click();await expect(page).toHaveURL(conditions(id));await button(page,'其他名冊操作').click();await expect(page.getByRole('link',{name:'舊版安排確認',exact:true})).toHaveAttribute('href','/activities/'+id+'/conditions');
});

async function pendingOwnerReply(context:BrowserContext,guest=false){
  const id=await published(context,'bob');
  await login(context);await add(context,id,true);
  if(guest)await add(context,id);
  await login(context,'bob');await revise(context,id);await login(context);
  return id;
}
const review=(page:Page)=>page.getByRole('dialog',{name:'活動安排有變更'});
const accept=(page:Page)=>review(page).getByRole('button',{name:'確認新安排',exact:true});

test('detail prompt compares with the last accepted version and accepts only self without navigation',async({page,context})=>{
  const id=await pendingOwnerReply(context,true);
  await login(context,'bob');await revise(context,id,'最終費用');await login(context);
  const before=await current(context,id,'conditions');
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname);});
  await page.setViewportSize({width:320,height:640});await page.goto(base(id));
  await expect(review(page).locator('del')).toHaveText('原費用');
  await expect(review(page)).toContainText('最終費用');
  await button(page,'稍後再確認').click();
  await expect(review(page)).not.toBeVisible();
  await button(page,'修改備註').click();await button(page,'取消').click();
  await page.locator('.rsvp').getByRole('button',{name:'確認新安排',exact:true}).click();
  expect(writes).toEqual([]);
  await accept(page).click();
  await expect(review(page)).toHaveCount(0);
  await expect(page.locator('.rsvp')).not.toContainText('確認新安排');
  await expect(page).toHaveURL(base(id));
  const data=await current(context,id);
  expect(data.people[0]).toMatchObject({id:before.people[0].id,confirmationState:'accepted',acceptedVersion:3});
  expect(data.people[1]).toEqual(before.people[1]);
  expect(writes).toEqual(['/api/v2/activities/'+id+'/attendees/'+before.people[0].id+'/conditions']);
  await page.reload();await expect(page.locator('.rsvp .success')).toBeVisible();
  await expect(review(page)).toHaveCount(0);
});

test('detail prompt on QQ join separates withdrawal from declining and does not withdraw companions',async({page,context})=>{
  const id=await pendingOwnerReply(context,true);
  const before=await current(context,id);
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname);});
  await page.goto('/?event='+id+'&action=join');
  await button(page,'稍後再確認').click();
  await expect(review(page)).not.toBeVisible();
  await page.locator('.rsvp').getByRole('button',{name:'確認新安排',exact:true}).click();
  await review(page).getByRole('button',{name:'退出報名'}).click();
  await button(page,'保留報名').click();
  expect(writes).toEqual([]);
  await review(page).getByRole('button',{name:'退出報名'}).click();
  await button(page,'確認退出').click();
  await expect(button(page,'我要報名')).toBeVisible();
  await expect(page).toHaveURL(base(id)+'?view=join');
  expect((await current(context,id)).people).toEqual([before.people[1]]);
  expect(writes).toEqual(['/api/v2/activities/'+id+'/attendees/'+before.people[0].id+'/registration']);
});

test('detail prompt keeps full review and defers when a different response draft exists',async({page,context})=>{
  const id=await pendingOwnerReply(context,true);
  await page.goto(base(id));
  await review(page).getByRole('link',{name:'查看完整安排與回覆'}).click();
  await expect(page).toHaveURL(/person=.*view=roster&mode=conditions$/);
  await choose(page,'declined','等候回覆');
  await button(page,'更多活動內容').click();await page.getByRole('link',{name:'歷史',exact:true}).click();
  await button(page,'保留原稿並離開').click();
  await page.goto(base(id));await expect(page.getByRole('link',{name:'繼續上次安排回覆'})).toBeVisible();
  await expect(review(page)).not.toBeVisible();
  await page.getByRole('link',{name:'繼續上次安排回覆'}).click();await button(page,'恢復本機原稿').click();
  await expect(page.getByLabel('原因（暫不同意時必填）',{exact:true})).toHaveValue('等候回覆');
});

test('detail prompt retries a lost acceptance with the exact saved key and body',async({page,context})=>{
  const id=await pendingOwnerReply(context);
  const sent:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendees/*/conditions',async route=>{
    sent.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});
    const response=await route.fetch();await route.fulfill({response,...(sent.length===1?{body:'{'}:{})});
  });
  await page.goto(base(id));await accept(page).click();
  await expect(button(page,'重試安排回覆')).toBeEnabled();expect(sent).toHaveLength(1);
  const revision=(await current(context,id)).revision;
  await button(page,'重試安排回覆').click();
  await expect(review(page)).toHaveCount(0);
  expect(sent).toHaveLength(2);expect(sent[1]).toEqual(sent[0]);
  expect((await current(context,id)).revision).toBe(revision);
});

test('detail prompt reloads a superseded decision and needs a new tap',async({page,context})=>{
  const id=await pendingOwnerReply(context);await page.goto(base(id));
  await expect(accept(page)).toBeEnabled();
  await login(context,'bob');await revise(context,id,'再次調整費用');await login(context);
  await accept(page).click();await button(page,'重新核對最新安排').click();
  await expect(review(page)).toContainText('再次調整費用');
  expect((await current(context,id)).people[0].acceptedVersion).toBe(1);
  await accept(page).click();await expect(review(page)).toHaveCount(0);
  expect((await current(context,id)).people[0].acceptedVersion).toBe(3);
});

test('arrangement todos and notices enter Beta review and return to the same inbox item',async({page,context})=>{
  const id=await companion(context);await page.goto('/beta/inbox?tab=todo');const todo=page.getByRole('link',{name:/確認變更後的安排/});await expect(todo).toHaveAttribute('href',conditions(id));await todo.click();await expect(page.getByRole('heading',{name:'我的安排確認',exact:true})).toBeVisible();await button(page,'關閉待辦').click();await expect(page).toHaveURL('/beta/inbox?tab=todo');await expect(todo).toBeFocused();
  await page.getByRole('button',{name:/^通知( \d+)?$/}).click();const notice=page.getByRole('region',{name:'站內通知',exact:true}).getByRole('link').filter({hasText:'安排變更'}).first();await expect(notice).toHaveAttribute('href',conditions(id));await notice.click();await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();
  await choose(page);await respond(page).click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();await button(page,'收件匣').click();await expect(notice).toBeFocused();
  await button(page,'待處理').click();await expect(page.getByText('目前沒有待辦事項。',{exact:true})).toBeVisible();
});

test('an unknown legacy response recovers in Beta with the same person, payload and request key',async({page,context})=>{
  const id=await companion(context),requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendees/*/conditions',async route=>{requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});const response=await route.fetch();await route.fulfill({response,...(requests.length===1?{body:'{'}:{})});});
  await page.addInitScript(()=>localStorage.setItem('qgroup:ui-version:v1','legacy'));
  await page.goto('/activities/'+id+'/conditions');await choose(page,'declined','原請求原因');await button(page,'提交安排確認').click();await expect(button(page,'重試安排回覆')).toBeVisible();const revision=(await current(context,id)).revision;
  page.on('dialog',dialog=>void dialog.accept());await page.goto('/beta/inbox');await page.getByRole('link',{name:'安排回覆',exact:true}).click();await expect(page).toHaveURL(conditions(id));await expectControlValue(page.getByLabel('原因（暫不同意時必填）',{exact:true}),'原請求原因');expect(requests).toHaveLength(1);
  await expect(button(page,'暫不同意新安排')).toBeDisabled();await button(page,'重試安排回覆').click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();expect(requests[1]).toEqual(requests[0]);expect((await current(context,id)).revision).toBe(revision);
});

test('a lost Beta reply survives reload without replay until the user retries',async({page,context})=>{
  const id=await companion(context),requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendees/*/conditions',async route=>{requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});const response=await route.fetch();await route.fulfill({response,...(requests.length===1?{body:'{'}:{})});});
  await page.goto(conditions(id));await choose(page,'accepted','已核對');await respond(page).click();await expect(button(page,'重試安排回覆')).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(button(page,'重試安排回覆')).toBeVisible();expect(requests).toHaveLength(1);
  const revision=(await current(context,id)).revision;await button(page,'重試安排回覆').click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();expect(requests[1]).toEqual(requests[0]);expect((await current(context,id)).revision).toBe(revision);
});

test('changed arrangements retain input, require renewed consent and update the displayed version',async({page,context})=>{
  const id=await companion(context);await page.goto(conditions(id));await choose(page,'declined','仍需核對費用');await revise(context,id,'最新費用');await button(page,'其他名冊操作').click();await button(page,'更新名冊').click();
  await expect(page.getByRole('heading',{name:'目前安排 · 第 3 版',exact:true})).toBeVisible();await expect(respond(page)).toBeDisabled();await expectControlValue(page.getByLabel('原因（暫不同意時必填）',{exact:true}),'仍需核對費用');
  await button(page,'核對最新安排，保留輸入').click();await expect(respond(page)).toBeEnabled();await respond(page).click();await expect(page.getByText('同行確認 · 暫不同意 · 已接受版本 1',{exact:true})).toBeVisible();
});

test('dirty arrangement review remains recoverable after leaving and returning to Beta',async({page,context})=>{
  const id=await companion(context);await page.goto(conditions(id));await choose(page,'declined','離開前的安排原稿');await button(page,'更多活動內容').click();await page.getByRole('link',{name:'歷史',exact:true}).click();const dialog=page.getByRole('dialog',{name:'尚未提交的修改',exact:true});await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'保留原稿並離開',exact:true}).click();await expect(page).toHaveURL(base(id)+'?view=history');await page.goBack();await button(page,'恢復本機原稿').click();await expectControlValue(page.getByLabel('原因（暫不同意時必填）',{exact:true}),'離開前的安排原稿');
});

test('blocked or damaged Beta consent storage prevents sending and preserves damaged evidence',async({page,context})=>{
  const id=await companion(context);let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/attendees/'))writes++;});await page.goto(conditions(id));await choose(page);await denyDraftWrites(page,'consent:');await respond(page).click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const clean=await context.newPage();try{clean.on('dialog',dialog=>void dialog.accept());await clean.goto(conditions(id));await damageDraft(clean,'consent:','damaged Beta arrangement draft');await clean.reload();await expect(button(clean,'暫不同意新安排')).toBeDisabled();await button(clean,'保全原稿後繼續').click();expect((await durableRows(clean,'versions')).map(row=>row.raw)).toContain('damaged Beta arrangement draft');await expect(button(clean,'暫不同意新安排')).toBeEnabled();}finally{await clean.close();}
});

test('account switching rejects a prior decision and cannot expose another account draft',async({page,context})=>{
  const id=await companion(context);await page.goto(conditions(id));await choose(page,'declined','私人原稿');await login(context,'bob');await respond(page).click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();
  await expect(page.getByLabel('原因（暫不同意時必填）',{exact:true})).toHaveCount(0);
  await expect(page.locator('.activity-editor,[aria-label="回覆狀態"]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('私人原稿');
});

test('Beta review preserves public access and refuses private activities without authentication',async({page,context})=>{
  const id=await companion(context);await context.clearCookies();await page.goto(conditions(id));await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();await expect(button(page,'暫不同意新安排')).toHaveCount(0);
  await page.goto(conditions('invite'));await expect(page.getByRole('heading',{name:/目前安排/})).toHaveCount(0);await expect(page.getByRole('alert')).toHaveText('找不到活動或尚未公開');
});

test('finished activities retain their arrangements and disable new decisions',async({page,context})=>{
  const id=await companion(context);for(const action of ['start','finish']){const data=await current(context,id,'lifecycle');expect((await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:data.revision,action,reason:'核對活動狀態',confirm:true}})).status()).toBe(200);}
  await page.goto(conditions(id));await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();await expect(page.getByText('活動已結束、取消或歸檔，不能回覆新安排。',{exact:true})).toBeVisible();await expect(button(page,'暫不同意新安排')).toHaveCount(0);await expect(respond(page)).toHaveCount(0);
});

test('history paging keeps the Beta mode, person and source; the mobile form does not overflow',async({page,context})=>{
  const id=await companion(context),data=await current(context,id),person=data.people[1].id,pages:string[]=[];
  await page.route('**/api/v2/activities/'+id+'/conditions*',async route=>{if(route.request().method()!=='GET')return route.continue();const number=new URL(route.request().url()).searchParams.get('page')??'1';pages.push(number);await route.fulfill({json:{...data,page:Number(number),hasMore:number==='1',history:number==='1'?[data.history[0]]:[data.history[1]]}});});
  await page.goto(conditions(id)+'&person='+encodeURIComponent(person)+'&from=inbox');await button(page,'下一頁').click();await expect(page).toHaveURL(conditions(id)+'&person='+encodeURIComponent(person)+'&from=inbox&page=2');await expect(page.getByRole('combobox',{name:'報名者',exact:true})).toHaveText('2. 同行確認');await button(page,'上一頁').click();await expect(page).toHaveURL(conditions(id)+'&person='+encodeURIComponent(person)+'&from=inbox');expect(pages).toContain('2');
  for(const width of [320,390,1440])for(const theme of ['light','dark'] as const){await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(page.locator('.beta-activity-roster h2').first()).toHaveCSS('font-size','18px');}
});

test('detail prompt asks for the required reason after the deadline and keeps the place pending approval',async({page,context})=>{
  const id=await published(context,'bob','2020-01-01T00:00:00+08:00');
  await login(context);await add(context,id,true);
  await login(context,'bob');await revise(context,id);await login(context);
  await page.goto(base(id));
  await review(page).getByRole('button',{name:'申請退出'}).click();
  await expect(button(page,'送出退出申請')).toBeDisabled();
  await page.getByLabel('退出原因',{exact:true}).fill('時間無法配合');
  await button(page,'送出退出申請').click();
  await expect(page.locator('.rsvp')).toContainText('退出申請已提交');
  expect((await current(context,id,'registration')).people[0]).toMatchObject({status:'confirmed',withdrawalRequested:true});
  await page.reload();await expect(page.locator('.rsvp')).toContainText('退出申請已提交');
  await expect(review(page)).toHaveCount(0);
});

test('detail prompt sends nothing when a durable write fails',async({page,context})=>{
  const id=await pendingOwnerReply(context);
  let posts=0;page.on('request',request=>{if(request.method()==='POST')posts++;});
  await page.goto(base(id));await expect(accept(page)).toBeEnabled();
  await denyDraftWrites(page,'consent:');await accept(page).click();
  await expect(review(page).getByRole('alert')).toContainText('無法保存原稿及操作編號');
  expect(posts).toBe(0);
});

test('settled replies stay read-only until requested and an attendee sees no empty fee tools',async({page,context})=>{
  const id=await published(context,'bob');await login(context);await add(context,id,true);
  const writes:string[]=[];
  page.on('request',request=>{if(request.method()==='POST')writes.push(request.url());});
  await page.goto(base(id));
  await expect(page.locator('.rsvp .success')).toBeVisible();
  await expect(page.locator('.beta-fee-shortcut,.beta-roster .participant-conditions')).toHaveCount(0);
  await button(page,'更多活動內容').click();
  await expect(page.getByRole('link',{name:'費用',exact:true})).toHaveCount(0);
  await page.getByRole('link',{name:'活動安排',exact:true}).click();
  await expect(button(page,'修改回覆')).toBeVisible();
  await expect(page.getByRole('group',{name:'名冊操作'})).toHaveCount(0);
  await expect(page.getByRole('region',{name:'安排歷史'})).toHaveCount(0);
  await expect(respond(page)).toHaveCount(0);
  await button(page,'修改回覆').click();
  await expect(button(page,'暫不同意新安排')).toBeVisible();
  expect(writes).toEqual([]);
});
