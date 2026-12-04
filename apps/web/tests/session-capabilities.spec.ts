import type { BrowserContext } from '@playwright/test';
import { test, expect } from './fixtures';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
async function login(context:BrowserContext,account='alice') {
  await context.addCookies([{name:'kanban_session',value:'fixture-'+account,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
for(const path of ['/activities','/activities/listen'])test(`merged session removes the serial access read on ${path}`,async({page,context})=>{
  await login(context);const reads:string[]=[];
  page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.startsWith('/api/')&&r.method()==='GET')reads.push(path);});
  await page.goto(path);await expect(page.locator(path.endsWith('/listen')?'.event-facts':'.activity-row').first()).toBeVisible();await page.waitForLoadState('networkidle');
  expect(reads.filter(p=>p==='/api/v2/session')).toHaveLength(1);
  expect(reads.filter(p=>p==='/api/v2/music-access')).toHaveLength(0);
  if(path.endsWith('/listen')){
    expect(reads.length).toBeLessThanOrEqual(8);
    for(const suffix of ['lifecycle','delegation','arrangements','settlement','attendance'])expect(reads).not.toContain('/api/v2/activities/listen/'+suffix);
    await expect(page.getByRole('region',{name:'包間安排',exact:true})).toBeVisible();
    await expect(page.getByRole('region',{name:'活動管理',exact:true})).toBeVisible();
  }
});
test('an older API without merged fields retains the original access and management readers',async({page,context})=>{
  await login(context);const reads:string[]=[];
  await page.route('**/api/v2/session',async route=>{const response=await route.fetch(),json=await response.json();delete json.musicAccess;await route.fulfill({response,json});});
  await page.route('**/api/v2/activities/listen',async route=>{const response=await route.fetch(),json=await response.json();delete json.capabilities;await route.fulfill({response,json});});
  page.on('request',r=>{if(r.method()==='GET')reads.push(new URL(r.url()).pathname);});
  await page.goto('/activities/listen?source=old-api#rooms');await expect(page.getByRole('region',{name:'活動管理',exact:true})).toBeVisible();await page.waitForLoadState('networkidle');
  expect(reads).toContain('/api/v2/music-access');
  for(const suffix of ['lifecycle','delegation','arrangements'])expect(reads).toContain('/api/v2/activities/listen/'+suffix);
  await expect(page.getByRole('region',{name:'包間安排',exact:true})).toBeVisible();await expect(page).toHaveURL(origin+'/activities/listen?source=old-api#rooms');
});
test('a newly protected path rechecks the merged policy before opening its private content',async({page,context,browser})=>{
  await login(context);await page.goto('/music');await expect(page.locator('.term-row').first()).toBeVisible();
  const admin=await browser.newContext({baseURL:origin});await login(admin,'registration-admin');
  async function change(enabled:boolean){
    const viewer=await(await admin.request.get('/api/v2/session')).json(),headers={'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,Origin:origin};
    const before=await(await admin.request.get('/api/v2/admin/music-access',{headers})).json();
    expect((await admin.request.post('/api/v2/admin/music-access',{headers:{...headers,'X-Admin-CSRF':before.adminCsrf},data:{enabled,revision:before.revision,confirm:true}})).ok()).toBe(true);
  }
  try{
    await change(true);const protectedReads:string[]=[];
    page.on('request',r=>{const path=new URL(r.url()).pathname;if(path==='/api/v2/activities')protectedReads.push(path);});
    await page.locator('.side-nav').getByRole('link',{name:'活動',exact:true}).click();
    await expect(page.getByRole('heading',{name:'先填寫成分',exact:true})).toBeVisible();
    expect(protectedReads).toEqual([]);
  }finally{await change(false);await admin.close();}
});
