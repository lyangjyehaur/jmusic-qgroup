import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const origin = 'http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const notices = (page:Page)=>page.getByRole('region',{name:'站內通知',exact:true});
const tasks = (page:Page)=>page.getByRole('region',{name:'目前待辦',exact:true});
async function login(context:BrowserContext) {
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
}
test.use({inboxExamples:true});

test('Beta inbox keeps real task destinations, unread pages and the personal return point',async({page,context})=>{
  await login(context);
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.goto('/beta/me');
  const entry=page.getByRole('main').getByRole('link',{name:'收件匣',exact:true});
  await entry.click();
  await expect(page).toHaveURL('/beta/inbox');
  await expect(tasks(page)).toHaveCount(0);
  await expect(notices(page).getByRole('listitem')).toHaveCount(100);
  await page.getByRole('button',{name:'待處理 6'}).click();
  await expect(tasks(page).getByRole('listitem')).toHaveCount(6);
  await expect(tasks(page).getByRole('link',{name:/處理退出申請/})).toHaveAttribute('href',/\?view=roster$/);
  await expect(tasks(page).getByRole('link',{name:/款項申報待核對/})).toHaveAttribute('href',/\/beta\/activities\/[^?]+\?view=finance$/);
  await page.getByRole('button',{name:'通知 105',exact:true}).click();
  await expect(notices(page).getByRole('listitem')).toHaveCount(100);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'未讀 105',exact:true}).click();
  await expect(page).toHaveURL('/beta/inbox?tab=unread');
  await expect(tasks(page)).toHaveCount(0);
  await notices(page).getByRole('button',{name:'標記 100 則已讀'}).click();
  await expect(notices(page).getByText('已載入的通知沒有未讀項目，可載入更早通知。')).toBeVisible();
  await notices(page).getByRole('button',{name:'載入更早通知'}).click();
  await expect(notices(page).getByRole('listitem')).toHaveCount(5);
  const target=notices(page).getByRole('link').first();
  await expect(target).toHaveAttribute('href',/^\/beta\/activities\//);
  await target.click();
  await expect(page).toHaveURL(/\/beta\/activities\//);
  await page.getByRole('button',{name:'收件匣',exact:true}).click();
  await expect(page.getByRole('button',{name:'未讀 5',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(target).toBeFocused();
  await page.getByRole('button',{name:'待處理 6',exact:true}).click();
  await expect(tasks(page).getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page).toHaveURL('/beta/me');
  await expect(entry).toBeFocused();
});

test('Beta inbox retries a lost read response with the same key and identifiers after reload',async({page,context})=>{
  await login(context);
  const requests:{key:string|undefined;body:unknown}[]=[];
  await page.route('**/api/v2/me/notifications/read',async route=>{
    const request=route.request();
    requests.push({key:request.headers()['idempotency-key'],body:request.postDataJSON()});
    const response=await route.fetch();
    await route.fulfill(requests.length===1?{response,body:'{'}:{response});
  });
  await page.goto('/beta/inbox?tab=unread');
  await notices(page).getByRole('button',{name:'標為已讀',exact:true}).first().click();
  const retry=notices(page).getByRole('button',{name:'重試標記已讀'});
  await expect(retry).toBeEnabled();
  await page.reload();
  await expect(retry).toBeEnabled();
  expect(requests).toHaveLength(1);
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(requests[0]?.key).toBeTruthy();
  expect(requests[0]).toEqual(requests[1]);
  await expect(page.getByRole('button',{name:'未讀 104'})).toBeVisible();
});

test('Beta inbox keeps event filtering, damaged originals and private recovery state separate',async({page,context})=>{
  await login(context);
  const {scope}=await (await context.request.get('/api/v2/session')).json();
  await page.goto('/beta/inbox?event=listen');
  await expect(tasks(page).getByRole('listitem')).toHaveCount(6);
  await expect(page.getByRole('link',{name:'回到活動'})).toHaveAttribute('href','/beta/activities/listen');
  await page.getByRole('button',{name:'待處理 6'}).click();
  await expect(page).toHaveURL('/beta/inbox?event=listen&tab=todo');
  await page.getByRole('button',{name:'本機操作與恢復'}).click();
  await page.evaluate(scope=>{
    sessionStorage.setItem('qgroup:rebuild:music:v1:'+scope,'damaged PRIVATE_ORIGINAL');
    sessionStorage.setItem('qgroup:rebuild:account-profile:v1:'+'0'.repeat(64),'damaged ANOTHER_ACCOUNT');
  },scope);
  await page.getByRole('button',{name:'重新檢查本機操作'}).click();
  const pending=page.getByRole('region',{name:'未完成操作'});
  await expect(pending.getByRole('listitem')).toHaveCount(1);
  await expect(pending.getByText('原稿格式損壞，請回原頁保全原稿。')).toBeVisible();
  await expect(pending).not.toContainText(/PRIVATE_ORIGINAL|ANOTHER_ACCOUNT/);
  await expect(pending.getByRole('link',{name:'成分選擇'})).toHaveAttribute('href','/me/music');
});

test('personal agenda limits previews, links all tasks and returns to the same control',async({page,context})=>{
  await login(context);await page.setViewportSize({width:320,height:640});
  await page.goto('/beta/me');
  const all=page.locator('.beta-task-heading');
  await expect(all).toContainText('待處理 · 6');
  const group=page.locator('.beta-task-row');
  await expect(group).toHaveCount(1);
  await expect(group).toHaveAttribute('href','/beta/inbox?event=listen&tab=todo');
  await group.click();
  await expect(tasks(page).getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(group).toBeFocused();
  await expect(page.locator('.beta-personal-inbox b')).toHaveText('99+');
  await all.click();await expect(page).toHaveURL('/beta/inbox?tab=todo');
  await expect(tasks(page).getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(all).toBeFocused();
  await page.getByRole('link',{name:'活動草稿',exact:true}).click();
  await page.getByRole('button',{name:'我的',exact:true}).click();
  await expect(page.getByRole('link',{name:'活動草稿',exact:true})).toBeFocused();
});

test('withdrawal review opens over tasks and returns focus without leaving the inbox',async({page,context})=>{
  await login(context);
  await page.goto('/beta/inbox?tab=todo');
  const trigger=tasks(page).getByRole('link',{name:/處理退出申請/});
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'處理退出申請'});
  await expect(dialog.getByText('查看完整資料')).toBeVisible();
  await expect(page).toHaveURL(/\/beta\/inbox/);
  await dialog.getByRole('button',{name:'關閉待辦'}).click();
  await expect(trigger).toBeFocused();
});
