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
  await page.goto('/beta/activities/listen');await page.getByRole('button',{name:'更多活動操作'}).click();await page.getByRole('button',{name:'修改標題',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'修改標題',exact:true});
  await expect(dialog.getByRole('textbox',{name:'活動名稱',exact:true})).toBeFocused();
  await page.setViewportSize({width:390,height:420});
  await expect(dialog).toBeInViewport({ratio:0.99});
  await expect(dialog.getByRole('button',{name:'關閉',exact:true})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await dialog.getByRole('button',{name:'關閉',exact:true}).click();
  await expect(page.getByRole('button',{name:'更多活動操作',exact:true})).toBeFocused();
});

const joinURL='/?event=listen&action=join';
test('QQ join shows one visible primary action, restores a note and reopens on status',async({page,context})=>{
  await login(context);
  await page.setViewportSize({width:320,height:640});
  const requests:string[]=[];
  page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/registration'))requests.push(new URL(r.url()).pathname);});
  await page.goto(joinURL);
  const sheet=page.getByRole('region',{name:'活動報名'});
  const signup=sheet.getByRole('button',{name:'我要報名'});
  await expect(signup).toBeInViewport({ratio:1});
  await expect(sheet.getByRole('combobox')).toHaveCount(0);
  expect(requests).toEqual([]);
  await sheet.getByRole('button',{name:'新增備註'}).click();
  const input=sheet.getByRole('textbox',{name:/報名備註/});
  await input.fill('晚到五分鐘');
  await signup.click();
  await expect(sheet.locator('.success')).toHaveText('已報名');
  expect(requests).toEqual(['/api/v2/activities/listen/registration/preview','/api/v2/activities/listen/registration']);
  await page.goto(joinURL);
  await expect(sheet.locator('.own-note')).toHaveText('晚到五分鐘');
  await expect(sheet.getByLabel('同行稱呼')).toHaveCount(0);
  await sheet.getByRole('button',{name:'修改備註'}).click();
  await input.fill('準時到');
  await sheet.getByRole('button',{name:'保存備註'}).click();
  await expect(sheet.locator('.own-note')).toHaveText('準時到');
  expect(await page.evaluate(()=>localStorage.getItem('qgroup:ui-version:v1'))).toBeNull();
  await sheet.getByText('活動說明與費用規則').click();
  await expect(sheet.getByText(/報名截止於/)).toBeVisible();
  await page.getByRole('link',{name:'查看活動詳情'}).click();
  await expect(page).toHaveURL('/beta/activities/listen');
  await expect(page.locator('.beta-join')).toHaveCount(0);
});

test('QQ join remembers the exact target through QQ authorization without opening activity data early',async({page})=>{
  const activityCalls:string[]=[];
  page.on('request',r=>{if(r.url().includes('/api/v2/activities/'))activityCalls.push(r.method());});
  await page.goto(joinURL);
  await expect(page.getByRole('heading',{name:'登入後繼續報名'})).toBeVisible();
  const start=page.getByRole('button',{name:'前往 QQ 登入'});
  await expect(start).toBeDisabled();
  await page.getByRole('checkbox',{name:/我已閱讀並同意/}).check();
  await start.click();
  await expect(page).toHaveURL('/beta/auth/confirm');
  expect(activityCalls).toEqual([]);
  await page.getByRole('button',{name:'確認登入'}).click();
  await expect(page).toHaveURL('/beta/activities/listen?view=join');
  await expect(page.getByRole('button',{name:'我要報名'})).toBeVisible();
  expect(activityCalls.every(m=>m==='GET')).toBe(true);
});

test('QQ join offers the original party draft before starting a new registration',async({page,context})=>{
  await login(context);
  page.on('dialog',dialog=>void dialog.accept());
  await page.goto('/activities/listen/signup?preset=party');
  await page.getByLabel('稱呼',{exact:true}).fill('同行原稿');
  await page.goto(joinURL);
  await expect(page.getByRole('button',{name:'我要報名'})).toHaveCount(0);
  await page.getByRole('link',{name:'繼續上次報名'}).click();
  await expect(page.getByLabel('稱呼',{exact:true})).toHaveValue('同行原稿');
});

test('QQ join reuses an uncertain request after reopening the group link',async({page,context})=>{
  await login(context);
  const attempts:{key:string;body:unknown}[]=[];
  page.on('dialog',dialog=>void dialog.accept());
  await page.route('**/api/v2/activities/listen/registration',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    attempts.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});
    const response=await route.fetch();
    await route.fulfill(attempts.length===1?{response,body:'{'}:{response});
  });
  await page.goto(joinURL);
  await page.getByRole('button',{name:'我要報名'}).click();
  const retry=page.getByRole('button',{name:'重試報名'});
  await expect(retry).toBeVisible();
  await page.goto(joinURL);
  await expect(retry).toBeVisible();
  expect(attempts).toHaveLength(1);
  await retry.click();
  await expect(page.locator('.rsvp .success')).toHaveText('已報名');
  expect(attempts).toHaveLength(2);
  expect(attempts[0]!.key).toBeTruthy();
  expect(attempts[1]).toEqual(attempts[0]);
});

test.describe('mobile sheet',()=>{
  test.use({hasTouch:true,viewport:{width:390,height:780}});
  test('a short drag keeps an edit sheet open and a full drag closes via the focus guard',async({page,context})=>{
    await login(context,'alice');
    await page.goto('/beta/activities/listen');
    const trigger=page.getByRole('button',{name:'更多活動操作',exact:true});
    await trigger.click();await page.getByRole('button',{name:'修改標題',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'修改標題',exact:true});
    await expect(dialog.getByRole('textbox')).toBeFocused();
    const client=await context.newCDPSession(page);
    const drag=async(shift:number)=>{
      const box=(await dialog.locator('.beta-dialog-heading').boundingBox())!;
      const x=box.x+35,y=box.y+15;
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+shift}]});
      await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    await drag(22);
    await expect(dialog).toBeVisible();
    await drag(100);
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
