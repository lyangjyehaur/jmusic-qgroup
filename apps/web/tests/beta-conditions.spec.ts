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
async function published(context:BrowserContext,owner='alice'){
  await login(context,owner);
  const created=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{values:{title:'Beta 安排確認',category:'约K',location:'原地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-11T18:00:00+08:00',capacity:10,feePolicy:'原費用'}}});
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
async function choose(page:Page,decision='accepted',reason='',person='2. 同行確認'){
  await selectControl(page.getByRole('combobox',{name:'報名者',exact:true}),{label:person});
  await selectControl(page.getByRole('combobox',{name:'決定',exact:true}),{label:decision==='accepted'?'接受新安排':'暫不同意新安排'});
  await page.getByLabel('原因（暫不同意時必填）',{exact:true}).fill(reason);await consent(page).check();
}

test('Beta arrangement entry and person links retain registration and old acceptance when declined',async({page,context})=>{
  const id=await companion(context),before=await current(context,id,'registration');await page.goto(base(id));
  await expect(button(page,'更多活動內容')).toBeVisible();await expect(page.getByRole('tab')).toHaveCount(3);
  const roster=page.locator('.beta-roster');await expect(roster).toContainText('安排待確認');
  const entry=roster.getByRole('link',{name:'核對 同行確認 的安排',exact:true});await expect(entry).toHaveAttribute('href',/person=.*view=roster&mode=conditions$/);await entry.click();
  await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();await expect(page.getByRole('combobox',{name:'報名者',exact:true})).toHaveText('2. 同行確認');
  await selectControl(page.getByRole('combobox',{name:'決定',exact:true}),{label:'暫不同意新安排'});await consent(page).check();await button(page,'提交安排確認').click();await expect(page.getByText('暫不同意新安排時請填寫原因（最多 200 字）。',{exact:true})).toBeVisible();
  await page.getByLabel('原因（暫不同意時必填）',{exact:true}).fill('需要先核對預算');await consent(page).check();await button(page,'提交安排確認').click();await expect(page.getByText('同行確認 · 暫不同意 · 已接受版本 1',{exact:true})).toBeVisible();
  const declined=await current(context,id,'registration');expect(declined.people).toEqual(before.people);
  await choose(page);await button(page,'提交安排確認').click();await expect(page.getByText('同行確認 · 接受 · 已接受版本 2',{exact:true})).toBeVisible();await expect(page).toHaveURL(/view=roster&mode=conditions$/);
  await page.getByRole('tab',{name:'活動',exact:true}).click();await expect(roster).not.toContainText('安排待確認');await expect(roster).not.toContainText('暫不同意新安排');
  await page.getByRole('link',{name:'安排版本與確認',exact:true}).click();await expect(page).toHaveURL(conditions(id));await button(page,'其他名冊操作').click();await expect(page.getByRole('link',{name:'舊版安排確認',exact:true})).toHaveAttribute('href','/activities/'+id+'/conditions');
});

test('a registered participant confirms their own changed arrangement from Beta signup',async({page,context})=>{
  const id=await published(context,'bob');await login(context);await add(context,id,true);await login(context,'bob');await revise(context,id);await login(context);
  await page.goto(base(id));await page.locator('.rsvp').getByRole('link',{name:'確認新安排',exact:true}).click();
  await expect(page).toHaveURL(/person=.*view=roster&mode=conditions$/);await expect(page.getByRole('combobox',{name:'報名者',exact:true})).toHaveText('1. 小青');await consent(page).check();await button(page,'提交安排確認').click();await expect(page.getByText('小青 · 接受 · 已接受版本 2',{exact:true})).toBeVisible();
});

test('arrangement todos and notices enter Beta review and return to the same inbox item',async({page,context})=>{
  const id=await companion(context);await page.goto('/beta/inbox?tab=todo');const todo=page.getByRole('link',{name:/確認變更後的安排/});await expect(todo).toHaveAttribute('href',conditions(id));await todo.click();await expect(page.getByRole('heading',{name:'我的安排確認',exact:true})).toBeVisible();await button(page,'收件匣').click();await expect(page).toHaveURL('/beta/inbox?tab=todo');await expect(todo).toBeFocused();
  await button(page,'全部').click();const notice=page.getByRole('region',{name:'站內通知',exact:true}).getByRole('link').filter({hasText:'安排變更'}).first();await expect(notice).toHaveAttribute('href',conditions(id));await notice.click();await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();
  await choose(page);await button(page,'提交安排確認').click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();await button(page,'收件匣').click();await expect(page.getByText('目前沒有待辦事項。',{exact:true})).toBeVisible();await expect(notice).toBeFocused();
});

test('an unknown legacy response recovers in Beta with the same person, payload and request key',async({page,context})=>{
  const id=await companion(context),requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendees/*/conditions',async route=>{requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});const response=await route.fetch();await route.fulfill({response,...(requests.length===1?{body:'{'}:{})});});
  await page.goto('/activities/'+id+'/conditions');await choose(page,'declined','原請求原因');await button(page,'提交安排確認').click();await expect(button(page,'重試安排回覆')).toBeVisible();const revision=(await current(context,id)).revision;
  page.on('dialog',dialog=>void dialog.accept());await page.goto('/beta/inbox');await page.getByRole('link',{name:'安排回覆',exact:true}).click();await expect(page).toHaveURL(conditions(id));await expectControlValue(page.getByLabel('原因（暫不同意時必填）',{exact:true}),'原請求原因');expect(requests).toHaveLength(1);
  await expect(page.getByRole('combobox',{name:'決定',exact:true})).toBeDisabled();await button(page,'重試安排回覆').click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();expect(requests[1]).toEqual(requests[0]);expect((await current(context,id)).revision).toBe(revision);
});

test('a lost Beta reply survives reload without replay until the user retries',async({page,context})=>{
  const id=await companion(context),requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/'+id+'/attendees/*/conditions',async route=>{requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});const response=await route.fetch();await route.fulfill({response,...(requests.length===1?{body:'{'}:{})});});
  await page.goto(conditions(id));await choose(page,'accepted','已核對');await button(page,'提交安排確認').click();await expect(button(page,'重試安排回覆')).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(button(page,'重試安排回覆')).toBeVisible();expect(requests).toHaveLength(1);
  const revision=(await current(context,id)).revision;await button(page,'重試安排回覆').click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();expect(requests[1]).toEqual(requests[0]);expect((await current(context,id)).revision).toBe(revision);
});

test('changed arrangements retain input, require renewed consent and update the displayed version',async({page,context})=>{
  const id=await companion(context);await page.goto(conditions(id));await choose(page,'declined','仍需核對費用');await revise(context,id,'最新費用');await button(page,'其他名冊操作').click();await button(page,'更新名冊').click();
  await expect(page.getByRole('heading',{name:'目前安排 · 第 3 版',exact:true})).toBeVisible();await expect(consent(page)).not.toBeChecked();await expect(consent(page)).toBeDisabled();await expectControlValue(page.getByLabel('原因（暫不同意時必填）',{exact:true}),'仍需核對費用');
  await button(page,'核對最新安排，保留輸入').click();await expect(consent(page)).toBeEnabled();await expect(consent(page)).not.toBeChecked();await consent(page).check();await button(page,'提交安排確認').click();await expect(page.getByText('同行確認 · 暫不同意 · 已接受版本 1',{exact:true})).toBeVisible();
});

test('dirty arrangement review remains recoverable after leaving and returning to Beta',async({page,context})=>{
  const id=await companion(context);await page.goto(conditions(id));await choose(page,'declined','離開前的安排原稿');await button(page,'更多活動內容').click();await page.getByRole('link',{name:'歷史',exact:true}).click();const dialog=page.getByRole('dialog',{name:'尚未提交的修改',exact:true});await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'保留原稿並離開',exact:true}).click();await expect(page).toHaveURL(base(id)+'?view=history');await page.goBack();await button(page,'恢復本機原稿').click();await expectControlValue(page.getByLabel('原因（暫不同意時必填）',{exact:true}),'離開前的安排原稿');await expect(consent(page)).not.toBeChecked();
});

test('blocked or damaged Beta consent storage prevents sending and preserves damaged evidence',async({page,context})=>{
  const id=await companion(context);let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/attendees/'))writes++;});await page.goto(conditions(id));await choose(page);await denyDraftWrites(page,'consent:');await button(page,'提交安排確認').click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
  const clean=await context.newPage();try{clean.on('dialog',dialog=>void dialog.accept());await clean.goto(conditions(id));await damageDraft(clean,'consent:','damaged Beta arrangement draft');await clean.reload();await expect(clean.getByLabel('決定',{exact:true})).toBeDisabled();await button(clean,'保全原稿後繼續').click();expect((await durableRows(clean,'versions')).map(row=>row.raw)).toContain('damaged Beta arrangement draft');await expect(clean.getByLabel('決定',{exact:true})).toBeEnabled();}finally{await clean.close();}
});

test('account switching rejects a prior decision and cannot expose another account draft',async({page,context})=>{
  const id=await companion(context);await page.goto(conditions(id));await choose(page,'declined','私人原稿');await login(context,'bob');await button(page,'提交安排確認').click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await expect(page.getByText('目前沒有由此帳號管理的有效報名。',{exact:true})).toBeVisible();await expect(page.getByLabel('原因（暫不同意時必填）',{exact:true})).toHaveValue('');
});

test('Beta review preserves public access and refuses private activities without authentication',async({page,context})=>{
  const id=await companion(context);await context.clearCookies();await page.goto(conditions(id));await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();await expect(page.getByRole('combobox',{name:'決定',exact:true})).toHaveCount(0);
  await page.goto(conditions('invite'));await expect(page.getByRole('heading',{name:/目前安排/})).toHaveCount(0);await expect(page.getByRole('alert')).toHaveText('找不到活動或尚未公開');
});

test('finished activities retain their arrangements and disable new decisions',async({page,context})=>{
  const id=await companion(context);for(const action of ['start','finish']){const data=await current(context,id,'lifecycle');expect((await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:data.revision,action,reason:'核對活動狀態',confirm:true}})).status()).toBe(200);}
  await page.goto(conditions(id));await expect(page.getByRole('heading',{name:'目前安排 · 第 2 版',exact:true})).toBeVisible();await expect(page.getByText('活動已結束、取消或歸檔，不能回覆新安排。',{exact:true})).toBeVisible();await expect(page.getByRole('combobox',{name:'決定',exact:true})).toBeDisabled();await expect(button(page,'提交安排確認')).toBeDisabled();
});

test('history paging keeps the Beta mode, person and source; the mobile form does not overflow',async({page,context})=>{
  const id=await companion(context),data=await current(context,id),person=data.people[1].id,pages:string[]=[];
  await page.route('**/api/v2/activities/'+id+'/conditions*',async route=>{if(route.request().method()!=='GET')return route.continue();const number=new URL(route.request().url()).searchParams.get('page')??'1';pages.push(number);await route.fulfill({json:{...data,page:Number(number),hasMore:number==='1',history:number==='1'?[data.history[0]]:[data.history[1]]}});});
  await page.goto(conditions(id)+'&person='+encodeURIComponent(person)+'&from=inbox');await button(page,'下一頁').click();await expect(page).toHaveURL(conditions(id)+'&person='+encodeURIComponent(person)+'&from=inbox&page=2');await expect(page.getByRole('combobox',{name:'報名者',exact:true})).toHaveText('2. 同行確認');await button(page,'上一頁').click();await expect(page).toHaveURL(conditions(id)+'&person='+encodeURIComponent(person)+'&from=inbox');expect(pages).toContain('2');
  for(const width of [320,390,1440])for(const theme of ['light','dark'] as const){await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(page.locator('.beta-activity-roster h2').first()).toHaveCSS('font-size','18px');}
});
