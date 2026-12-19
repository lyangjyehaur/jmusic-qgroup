import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
async function login(context:BrowserContext,user='bob') {
  await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}

test('slow signup respects focus moved to another control',async({page,context})=>{
  await login(context);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/beta/activities/listen');
  let release!:()=>void,started!:()=>void;
  const blocked=new Promise<void>(resolve=>{release=resolve;});
  const requested=new Promise<void>(resolve=>{started=resolve;});
  await page.route('**/api/v2/activities/listen/registration',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    started();await blocked;await route.continue();
  });
  await page.getByRole('button',{name:'我要報名',exact:true}).click();
  await requested;
  const back=page.getByRole('button',{name:'活動列表',exact:true});
  await back.focus();release();
  await expect(page.locator('.rsvp .success')).toHaveText('已報名');
  await expect(back).toBeFocused();
  await expect(page).toHaveURL('/beta/activities/listen');
});

test('unreadable signup and withdrawal replies keep original requests and focus the recovery action',async({page,context})=>{
  await login(context);
  await page.setViewportSize({width:320,height:720});
  await page.goto('/beta/activities/listen');
  const action=(name:string)=>page.getByRole('button',{name,exact:true});
  const requests:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/listen/registration',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});
    const response=await route.fetch();
    await route.fulfill(requests.length===1?{response,body:'{'}:{response});
  });
  await action('我要報名').click();
  await expect(action('重試報名')).toBeFocused();
  await action('重試報名').click();
  await expect(page.locator('.rsvp .success')).toBeFocused();
  expect(requests).toHaveLength(2);expect(requests[0]!.key).toBeTruthy();expect(requests[1]).toEqual(requests[0]);
  const withdrawals:{key:string;body:unknown}[]=[];
  await page.route('**/api/v2/activities/listen/attendees/*/registration',async route=>{
    withdrawals.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});
    const response=await route.fetch();
    await route.fulfill(withdrawals.length===1?{response,body:'{'}:{response});
  });
  await action('退出報名').click();await action('確認退出').click();
  await expect(action('重試退出')).toBeFocused();await action('重試退出').click();
  await expect(action('我要報名')).toBeFocused();
  expect(withdrawals).toHaveLength(2);expect(withdrawals[0]!.key).toBeTruthy();expect(withdrawals[1]).toEqual(withdrawals[0]);
  const session=await(await context.request.get('/api/v2/session')).json();
  const registration=await(await context.request.get('/api/v2/activities/listen/registration',{headers:{'X-Account-Scope':session.scope}})).json();
  expect(registration.selfRegistered).toBe(false);
});

for(const moveFocus of [false,true])test(`a rejected note save retains input and ${moveFocus?'respects another focused control':'returns focus to the input'}`,async({page,context})=>{
  await login(context);await page.goto('/beta/activities/listen');
  const action=(name:string)=>page.getByRole('button',{name,exact:true});
  await action('我要報名').click();await expect(page.locator('.rsvp .success')).toBeFocused();
  await action('新增備註').click();
  const input=page.getByRole('textbox',{name:/報名備註/});await input.fill('晚到十分鐘');
  let release!:()=>void,started!:()=>void;
  const blocked=new Promise<void>(resolve=>{release=resolve;}),requested=new Promise<void>(resolve=>{started=resolve;});
  await page.route('**/api/v2/activities/listen/attendees/*/registration',async route=>{
    started();await blocked;await route.fulfill({status:400,json:{code:'SYNTHETIC_REJECTION',message:'合成拒絕'}});
  });
  await action('保存備註').click();
  await requested;if(moveFocus)await action('活動列表').focus();release();
  await expect(input).toBeEnabled();await expect(input).toHaveValue('晚到十分鐘');
  await expect(moveFocus?action('活動列表'):input).toBeFocused();
  await expect(action('重試保存備註')).toHaveCount(0);
  await expect(page.locator('#participants')).not.toContainText('晚到十分鐘');
});

test('quick editing keeps controls reachable in a short mobile viewport',async({page,context})=>{
  await login(context,'alice');await page.setViewportSize({width:390,height:844});
  await page.goto('/beta/activities/listen');await page.getByRole('button',{name:'修改標題',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'修改標題',exact:true});
  await expect(dialog.getByRole('textbox',{name:'活動名稱',exact:true})).toBeFocused();
  await page.setViewportSize({width:390,height:420});
  await expect(dialog).toBeInViewport({ratio:0.99});
  await expect(dialog.getByRole('button',{name:'關閉',exact:true})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await dialog.getByRole('button',{name:'關閉',exact:true}).click();
  await expect(page.getByRole('button',{name:'修改標題',exact:true})).toBeFocused();
});
