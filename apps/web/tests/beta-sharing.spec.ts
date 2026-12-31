import {test,expect} from './fixtures';
import type {BrowserContext,Page} from '@playwright/test';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`,key='qgroup:ui-version:v1';
async function login(context:BrowserContext,id='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+id,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const viewer=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function published(context:BrowserContext,invitation=false){
  await login(context);const draft=await(await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{values:{title:'分享原文 台灣音乐 <b>字</b>',category:'约K',location:'原地點 &keyword=其他 #地址',startsAt:'2099-12-12T23:00:00+09:00',deadline:'2099-12-11T23:00:00+09:00',timezone:'Asia/Tokyo',durationHours:3,capacity:5,description:'用戶原文\n第二行',feePolicy:'原費用規則',visibility:invitation?'invitation':'public'}}})).json();
  expect((await context.request.post('/api/v2/activities/'+draft.id+'/draft/publish',{headers:await headers(context),data:{revision:draft.revision,confirm:true,acceptConditions:true}})).status()).toBe(200);return draft.id as string;
}
async function clipboard(page:Page,mode='success'){
  await page.addInitScript(mode=>{
    const state=window as unknown as {copied:string[];finishCopy:()=>void};state.copied=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:mode==='missing'?undefined:{writeText(text:string){state.copied.push(text);if(mode==='reject')return Promise.reject(Error('synthetic denial'));if(mode==='delay')return new Promise<void>(resolve=>{state.finishCopy=resolve;});return Promise.resolve();}}});
  },mode);
}
async function choose(page:Page){await page.getByRole('combobox',{name:'摘要內容',exact:true}).click();await page.getByRole('option',{name:'目前安排',exact:true}).click();}

test('Beta public sharing preserves original values and canonical URLs without writes',async({page,context})=>{
  const id=await published(context);await context.clearCookies();await clipboard(page);const writes:string[]=[];page.on('request',request=>{if(!['GET','HEAD'].includes(request.method()))writes.push(request.url());});
  await page.goto('/beta/activities/'+id);await page.getByRole('link',{name:'分享活動',exact:true}).click();await expect(page).toHaveURL('/beta/activities/'+id+'/share');
  const summary=page.getByLabel('活動摘要',{exact:true}),text=await summary.inputValue();for(const value of ['分享原文 台灣音乐 <b>字</b>','用戶原文\n第二行','原地點 &keyword=其他 #地址','原費用規則','2099/12/13','02:00','Asia/Tokyo','安排版本：1'])expect(text).toContain(value);
  expect(await page.getByLabel('活動連結',{exact:true}).inputValue()).toBe(origin+'/activities/'+id);await page.getByRole('button',{name:'複製活動摘要',exact:true}).click();await expect(page.getByText('已複製活動摘要。',{exact:true})).toBeVisible();expect(await page.evaluate(()=>(window as any).copied)).toEqual([text]);expect(writes).toEqual([]);
});

test('Beta sharing returns through the same detail and filtered list',async({page,context})=>{
  await login(context);await page.goto('/beta/activities?q=週末&status=open');const card=page.locator('a.card').first();await expect(card).toBeVisible();await card.click();
  const detail=new URL(page.url()).pathname;
  await page.getByRole('link',{name:'分享活動',exact:true}).click();await choose(page);await expect(page).toHaveURL(detail+'/share?kind=conditions');await page.getByRole('button',{name:'回到活動',exact:true}).click();await expect(page).toHaveURL(detail);
  await expect(page.getByRole('link',{name:'分享活動',exact:true})).toBeFocused();await page.getByRole('button',{name:'活動列表',exact:true}).click();await expect(page).toHaveURL('/beta/activities?q=週末&status=open');await expect(card).toBeFocused();
});

test('Beta sharing returns to the original participant anchor',async({page})=>{
  await page.goto('/beta/activities/listen#participants');await page.getByRole('link',{name:'分享活動',exact:true}).click();await choose(page);await page.getByRole('button',{name:'回到活動',exact:true}).click();await expect(page).toHaveURL('/beta/activities/listen#participants');
});

test('sharing directly or after reloading safely returns to the activity',async({page})=>{
  await page.goto('/beta/activities/listen/share?kind=conditions');await expect(page.getByLabel('安排摘要',{exact:true})).toBeVisible();await page.reload();await page.getByRole('button',{name:'回到活動',exact:true}).click();await expect(page).toHaveURL('/beta/activities/listen');
});

for(const mode of ['missing','reject'])test('Beta clipboard '+mode+' selects the complete field for manual copying',async({page})=>{
  await clipboard(page,mode);await page.goto('/beta/activities/listen/share');const field=page.getByLabel('活動摘要',{exact:true}),text=await field.inputValue();await page.getByRole('button',{name:'複製活動摘要',exact:true}).click();await expect(page.getByText('請選取活動摘要手動複製。',{exact:true})).toBeVisible();await expect(field).toBeFocused();expect(await field.evaluate((node:HTMLTextAreaElement)=>[node.selectionStart,node.selectionEnd])).toEqual([0,text.length]);
});

test('late clipboard completions cannot report for another summary or closed sharing page',async({page})=>{
  await clipboard(page,'delay');await page.goto('/beta/activities/listen');await page.getByRole('link',{name:'分享活動',exact:true}).click();await page.getByRole('button',{name:'複製活動摘要',exact:true}).click();await choose(page);await page.evaluate(()=>(window as any).finishCopy());await expect(page.getByLabel('安排摘要',{exact:true})).toBeVisible();await expect(page.getByText('已複製活動摘要。',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'複製安排摘要',exact:true}).click();await page.getByRole('button',{name:'回到活動',exact:true}).click();await page.evaluate(()=>(window as any).finishCopy());await expect(page.getByText('已複製安排摘要。',{exact:true})).toHaveCount(0);
});

test('Beta arrangement sharing reads the latest version and returns to the same review',async({page,context})=>{
  const id=await published(context),current=await(await context.request.get('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context)})).json();expect((await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context),data:{revision:current.revision,values:{...current.values,feePolicy:'更新費用原文'},reason:'費用更正'}})).status()).toBe(200);
  const review='/beta/activities/'+id+'?view=roster&mode=conditions';await page.goto(review);await page.getByRole('link',{name:'分享目前安排',exact:true}).click();const text=await page.getByLabel('安排摘要',{exact:true}).inputValue();for(const value of ['更新費用原文','安排版本：2','原報名與原約定保留，變更需要逐人確認。'])expect(text).toContain(value);expect(text).not.toContain('小青');await page.getByRole('button',{name:'回到活動',exact:true}).click();await expect(page).toHaveURL(review);
});

test('Beta invitation sharing keeps owner-only access and the explicit legacy acceptance flow',async({page,context})=>{
  const id=await published(context,true);await page.goto('/beta/activities/'+id+'/share');const link=await page.getByLabel('活動連結',{exact:true}).inputValue();expect(link).toMatch(new RegExp('/activities/'+id+'/access/[A-Za-z0-9_-]{32}$'));await expect(page.getByText('持有者登入並確認後可查看活動，請只傳給預期參加者。',{exact:true})).toBeVisible();
  await login(context,'bob');await page.evaluate(key=>localStorage.setItem(key,'beta'),key);await page.goto(link);await expect(page).toHaveURL(link);await expect(page.getByRole('heading',{name:'接受活動可見邀請',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'接受查看邀請',exact:true})).toBeDisabled();
  const token=link.split('/').at(-1)!,preview=await(await context.request.get('/api/v2/activities/'+id+'/access/'+token)).json();expect((await context.request.post('/api/v2/activities/'+id+'/access/'+token+'/accept',{headers:await headers(context),data:{revision:preview.revision,confirm:true}})).status()).toBe(200);
  await page.goto('/beta/activities/'+id+'/share');await expect(page.getByText('只有發起者或管理員可以取得邀請可見連結',{exact:true})).toBeVisible();await expect(page.getByLabel('活動連結',{exact:true})).toHaveCount(0);
});

test('invalid share targets or failed reads expose no stale content and allow explicit retry',async({page})=>{
  let fail=true;await page.route('**/api/v2/activities/listen',route=>fail?route.abort():route.continue());await page.goto('/beta/activities/listen/share');await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByLabel('活動連結',{exact:true})).toHaveCount(0);fail=false;await page.getByRole('button',{name:'重新讀取',exact:true}).click();await expect(page.getByLabel('活動摘要',{exact:true})).toBeVisible();
  await page.route('**/api/v2/activities/listen/share',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...(await response.json()),path:'//external.invalid'}});});await page.reload();await expect(page.getByText('活動分享連結不符，請重新讀取。',{exact:true})).toBeVisible();await expect(page.getByLabel('活動摘要',{exact:true})).toHaveCount(0);
});

test('ordinary external links honor opt-in, replace history and allow explicit legacy choice',async({page,context})=>{
  await page.goto('/activities');await page.evaluate(key=>localStorage.setItem(key,'beta'),key);await page.goto('/guide');await page.goto('/activities/listen?view=rooms');await expect(page).toHaveURL('/beta/activities/listen?view=rooms');await expect(page.locator('.beta-header')).toBeVisible();await page.goBack();await expect(page).toHaveURL('/guide');
  const tab=await context.newPage();await tab.goto('/activities/listen/share?kind=conditions');await expect(tab).toHaveURL('/beta/activities/listen/share?kind=conditions');await tab.getByRole('link',{name:'舊版',exact:true}).click();await expect(tab).toHaveURL('/activities/listen/share?kind=conditions');expect(await tab.evaluate(key=>localStorage.getItem(key),key)).toBe('legacy');await page.goto('/activities/listen');await expect(page.locator('.beta-header')).toHaveCount(0);await tab.close();
});

test('Beta sharing removes late private content after account logout in another tab',async({page,context})=>{
  const id=await published(context,true);let release!:()=>void,seen!:()=>void,first=true;const gate=new Promise<void>(resolve=>{release=resolve;}),intercepted=new Promise<void>(resolve=>{seen=resolve;});await page.route('**/api/v2/activities/'+id,async route=>{if(!first){await route.continue();return;}first=false;const response=await route.fetch();seen();await gate;await route.fulfill({response});});
  await page.goto('/beta/activities/'+id+'/share');await intercepted;const account=await context.newPage();try{await account.goto('/me/accounts');await account.getByRole('button',{name:'登出此裝置',exact:true}).click();await expect(page.getByText('找不到活動或尚未公開',{exact:true})).toBeVisible();release();await expect(page.getByLabel('活動連結',{exact:true})).toHaveCount(0);await expect(page.getByLabel('活動摘要',{exact:true})).toHaveCount(0);}finally{release();await account.close();}
});

test('Beta sharing retains the existing named administrator permission',async({page,context})=>{
  const id=await published(context,true);await login(context,'registration-admin');await page.goto('/beta/activities/'+id+'/share');await expect(page.getByLabel('活動連結',{exact:true})).toHaveValue(new RegExp('/activities/'+id+'/access/[A-Za-z0-9_-]{32}$'));await expect(page.getByLabel('活動摘要',{exact:true})).toBeVisible();
});
