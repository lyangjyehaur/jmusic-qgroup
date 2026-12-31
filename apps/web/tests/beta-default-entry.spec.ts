import { test, expect } from './fixtures';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);

test('home and QQ entry paint Beta before the router bundle runs',async({page})=>{
  await page.route(/\/assets\/index-[\w-]+\.js$/,route=>route.abort());
  for(const path of ['/','/activities','/?event=listen&action=join','/activities/listen']){
    await page.goto(path,{waitUntil:'domcontentloaded'});
    await expect(page.locator('#initial-shell .initial-beta')).toBeVisible();
    await expect(page.locator('#initial-shell .initial-legacy')).toBeHidden();
  }
  await page.evaluate(()=>localStorage.setItem('qgroup:ui-version:v1','legacy'));
  await page.goto('/');
  await expect(page.locator('#initial-shell .initial-legacy')).toBeVisible();
  await page.goto('/?event=listen&action=join');
  await expect(page.locator('#initial-shell .initial-beta')).toBeVisible();
});

test('only an administrator can opt in to extra activity controls',async({context,page})=>{
  await page.setViewportSize({width:390,height:844});
  const login=async(user:string)=>context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin}]);
  const menu=page.getByRole('button',{name:'我的選單'});
  const toggle=page.getByRole('menuitemcheckbox',{name:'管理模式'});
  const management=page.getByRole('region',{name:'活動管理'});
  await login('registration-admin');
  await page.goto('/beta/activities/listen');
  await expect(page.locator('#participants')).toBeVisible();
  await expect(management).toHaveCount(0);
  await menu.click();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(management).toBeVisible();
  await page.reload();
  await expect(management).toBeVisible();
  await menu.click();
  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(management).toHaveCount(0);
  await login('bob');
  await page.goto('/beta/activities');
  await menu.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(toggle).toHaveCount(0);
  await login('alice');
  await page.goto('/beta/activities/listen');
  await expect(management).toBeVisible();
});
