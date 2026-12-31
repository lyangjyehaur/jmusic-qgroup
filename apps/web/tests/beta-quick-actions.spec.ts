import {test,expect} from './fixtures';
import type {BrowserContext} from '@playwright/test';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
async function login(context:BrowserContext,id='bob'){
  await context.addCookies([{name:'kanban_session',value:'fixture-'+id,url:origin,httpOnly:true,sameSite:'Lax'}]);
}

test('QQ tentative registers only after a tap and shows the current status on return',async({page,context})=>{
  await login(context);
  const posts:string[]=[];
  page.on('request',request=>{if(request.method()==='POST')posts.push(new URL(request.url()).pathname);});
  const link='/?event=listen&action=tentative';
  await page.goto(link);
  const submit=page.getByRole('button',{name:'登記待確認',exact:true});
  await expect(submit).toBeEnabled();
  await expect(page.getByText(/待確認不[佔占]名額。確定參加時/)).toBeVisible();
  expect(posts).toEqual([]);
  await submit.click();
  await expect(page.getByRole('heading',{name:'已登記待確認'})).toBeVisible();
  await page.goto(link);
  await expect(page.getByRole('heading',{name:'已登記待確認'})).toBeVisible();
  await expect(submit).toHaveCount(0);
  await page.goto('/?event=listen&action=withdraw');
  await expect(page.getByRole('dialog',{name:'退出報名'}).locator('.beta-selected-person')).toContainText('待確認');
  await expect(page.getByRole('button',{name:'確認退出報名',exact:true})).toBeEnabled();
  expect(posts).toEqual(['/api/v2/activities/listen/registration/preview','/api/v2/activities/listen/registration']);
  expect(await page.evaluate(()=>localStorage.getItem('qgroup:ui-version:v1'))).toBeNull();
  await page.getByRole('button',{name:'確認退出報名',exact:true}).click();
  await expect(page.getByText('已退出報名。',{exact:true}).first()).toBeVisible();
  expect(posts).toHaveLength(3);
  expect(posts[2]).toMatch(/\/attendees\/[^/]+\/registration$/);
});

test('QQ bot presets open directly without changing preference or submitting a form',async({page,context})=>{
  await login(context,'alice');
  const writes:string[]=[];
  page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.method());});
  for(const [action,path,selector] of [
    ['party','listen?preset=party&view=roster&mode=signup','#signup-name-1'],
    ['onsite','listen?preset=onsite&view=roster&mode=attendance','#onsite-name-0'],
    ['report','listen?preset=report&view=finance#finance-operation','#report-amount'],
    ['copy','new?copyFrom=listen','input[value="週末一起聽日系音樂"]'],
  ] as const){
    await page.goto('/?event=listen&action='+action);
    await expect(page).toHaveURL('/beta/activities/'+path);
    await expect(page.locator(selector).first()).toBeVisible();
  }
  expect(writes).toEqual([]);
});

test('QQ party resumes after authorization without reading the roster as a guest',async({page})=>{
  const calls:string[]=[];
  page.on('request',request=>{if(request.url().includes('/api/v2/activities/'))calls.push(request.method());});
  await page.goto('/?event=listen&action=party');
  await expect(page.getByRole('heading',{name:'登入後繼續新增同行'})).toBeVisible();
  await page.getByRole('checkbox',{name:/我已閱讀並同意/}).check();
  await page.getByRole('button',{name:'前往 QQ 登入'}).click();
  await expect(page).toHaveURL('/beta/auth/confirm');
  expect(calls).toEqual([]);
  await page.getByRole('button',{name:'確認登入'}).click();
  await expect(page).toHaveURL('/beta/activities/listen?preset=party&view=roster&mode=signup');
  await expect(page.getByLabel('稱呼',{exact:true})).toBeVisible();
  await expect(page.getByRole('combobox',{name:'身分'})).toContainText('本人');
  expect(calls.every(method=>method==='GET')).toBe(true);
});
