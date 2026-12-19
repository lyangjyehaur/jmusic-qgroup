import { test, expect } from './fixtures';
import { durableRows } from './draft-helpers';
import type { BrowserContext, Page } from '@playwright/test';

const origin = 'http://127.0.0.1:' + (process.env.REBUILD_TEST_PORT ?? 5082);
async function login(context: BrowserContext) {
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function basics(page: Page) {
  await page.getByRole('button',{name:'首次填寫成分',exact:true}).click();
  await expect(page.getByRole('heading',{name:'基本資料',exact:true})).toBeFocused();
}
async function option(page: Page, label: string, name: string) {
  const trigger=page.getByRole('combobox',{name:label,exact:true});
  await trigger.click();
  await page.getByRole('option',{name,exact:true}).click();
  await expect(trigger).toBeFocused();
}

test('guest welcome and first QQ login preserve the full Beta destination without nesting welcome',async({page})=>{
  const destination='/beta/activities/listen?invite=one#participants';
  const welcome='/beta/welcome?'+new URLSearchParams({returnTo:destination});
  await page.goto(welcome);
  await page.getByRole('link',{name:'前往登入',exact:true}).click();
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe(welcome);
  await page.getByRole('checkbox',{name:/我已閱讀並同意/}).check();
  await page.getByRole('button',{name:'前往 QQ 登入',exact:true}).click();
  await expect(page).toHaveURL(/\/beta\/auth\/confirm$/);
  await page.getByRole('button',{name:'確認登入',exact:true}).click();
  await expect(page).toHaveURL(origin+welcome);
  await expect(page.getByRole('button',{name:'首次填寫成分',exact:true})).toBeVisible();
});

test('Beta controls save the same profile and return with query and hash at mobile and desktop widths',async({page,context})=>{
  await login(context);
  const destination='/beta/activities/listen?invite=one#participants';
  await page.goto('/beta/welcome?'+new URLSearchParams({returnTo:destination}));
  await basics(page);
  for(const width of [320,390,1440]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>document.documentElement.setAttribute('data-theme','dark'));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await option(page,'性別（選填）','女');
  await expect(page.getByRole('checkbox',{name:'在成分卡公開性別',exact:true})).not.toBeChecked();
  await page.getByRole('button',{name:'保存並選擇領域',exact:true}).click();
  const term=page.getByRole('button',{name:'J-POP',exact:true});
  await term.focus();await page.keyboard.press('Enter');await expect(term).toBeFocused();
  await page.getByLabel('搜尋領域',{exact:true}).fill('沒有符合的詞條');
  await expect(term).toBeVisible();
  await option(page,'J-POP喜歡程度','本命');
  await page.getByLabel('搜尋領域',{exact:true}).press('Escape');
  await expect(page.getByLabel('搜尋領域',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'保存並選擇細分',exact:true}).click();
  await page.getByRole('button',{name:'Aimer',exact:true}).click();
  await page.getByRole('button',{name:'保存基礎成分',exact:true}).click();
  await page.getByRole('button',{name:'完成並返回',exact:true}).click();
  await expect(page).toHaveURL(origin+destination);
  const viewer=await(await context.request.get('/api/v2/session')).json();
  const state=await(await context.request.get('/api/v2/me/onboarding',{headers:{'X-Account-Scope':viewer.scope}})).json();
  expect(state).toMatchObject({status:'completed',fields:{gender:'female',genderPublic:false},contact:{contactQQ:''},profile:{selections:[{entryId:'main-0',level:4},{entryId:'sub-2',level:3}]}});
});

test('Beta leave dialog and refresh preserve a draft that can also be restored in the original welcome',async({page,context})=>{
  await login(context);await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/beta/welcome');await basics(page);
  await page.getByLabel('聯絡 QQ（選填）',{exact:true}).fill('345678');
  await expect.poll(async()=>JSON.stringify(await durableRows(page))).toContain('345678');
  await page.getByRole('button',{name:'返回',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'尚未提交的修改',exact:true});
  await expect(dialog).toHaveClass(/beta-dialog/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button',{name:'返回',exact:true})).toBeFocused();
  page.on('dialog',dialog=>void dialog.accept());await page.reload();
  await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();
  await expect(page.getByLabel('聯絡 QQ（選填）',{exact:true})).toHaveValue('345678');
  await page.goto('/welcome');
  await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();
  await expect(page.getByLabel('聯絡 QQ（選填）',{exact:true})).toHaveValue('345678');
  expect((await durableRows(page)).filter(row=>row.key.includes(':music:welcome:'))).toHaveLength(1);
});

test('a lost Beta basics response retries the same operation after refresh',async({page,context})=>{
  await login(context);await page.goto('/beta/welcome');await basics(page);
  const keys:string[]=[];let failed=false;
  await page.route('**/api/v2/me/onboarding',async route=>{
    if(route.request().method()!=='POST'||route.request().postDataJSON().command!=='basics')return route.continue();
    keys.push(route.request().headers()['idempotency-key']!);const response=await route.fetch();
    if(!failed){failed=true;await route.fulfill({response,body:'{'});}else await route.fulfill({response});
  });
  await page.getByLabel('聯絡 QQ（選填）',{exact:true}).fill('345678');
  await page.getByRole('button',{name:'保存並選擇領域',exact:true}).click();
  await expect(page.getByRole('button',{name:'重試',exact:true})).toBeVisible();
  page.on('dialog',dialog=>void dialog.accept());await page.reload();
  await page.getByRole('button',{name:'重試',exact:true}).click();
  await expect(page.getByRole('heading',{name:'選擇領域',exact:true})).toBeFocused();
  expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
});

test('the existing minimum music requirement cannot be skipped from Beta welcome',async({page,context})=>{
  await login(context);
  await page.route('**/api/v2/music-access',async route=>{
    const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),enabled:true}});
  });
  await page.goto('/beta/welcome');await basics(page);
  await expect(page.getByRole('button',{name:'略過設定',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'保存並選擇領域',exact:true}).click();
  await page.getByRole('button',{name:'略過領域，選擇細分',exact:true}).click();
  await page.getByRole('button',{name:'選擇詞條後完成',exact:true}).click();
  await expect(page.getByRole('heading',{name:'選擇細分',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Aimer',exact:true}).click();
  await page.getByRole('button',{name:'保存基礎成分',exact:true}).click();
  await expect(page.getByRole('button',{name:'完成並返回',exact:true})).toBeEnabled();
});

test('the original PIN recovery retains Beta welcome and its complete destination',async({page,context})=>{
  await login(context);
  const destination='/beta/activities/listen?invite=one#participants';
  const welcome='/beta/welcome?'+new URLSearchParams({returnTo:destination});
  await page.goto(welcome);await page.getByRole('link',{name:'找回舊成分',exact:true}).click();
  await expect(page).toHaveURL(/\/me\/music\/recover\?/);
  expect(new URL(page.url()).pathname).toBe('/me/music/recover');
  expect(new URL(page.url()).searchParams.get('from')).toBe(welcome);
  await page.getByLabel('舊 QQ',{exact:true}).fill('10001');await page.getByLabel('原口令',{exact:true}).fill('123456');
  await page.getByRole('checkbox',{name:'確認以舊資料驗證取回權利，並將原成分關聯至完成 QQ 授權的帳號',exact:true}).check();
  await page.getByRole('button',{name:'驗證原口令',exact:true}).click();
  await page.getByRole('checkbox',{name:/我已閱讀並同意/}).check();
  await page.getByRole('button',{name:'前往 QQ 授權找回',exact:true}).click();
  await page.getByRole('button',{name:'確認綁定',exact:true}).click();
  await page.getByRole('checkbox',{name:'確認這是我的原成分，關聯至目前帳號',exact:true}).check();
  await page.getByRole('button',{name:'確認關聯原成分',exact:true}).click();
  await page.getByRole('link',{name:'繼續成分引導',exact:true}).click();
  await expect(page).toHaveURL(origin+welcome);
  await page.getByRole('button',{name:'完成並返回',exact:true}).click();
  await expect(page).toHaveURL(origin+destination);
});

test('optional anime controls keep sharing off and persist watch status and liking in Beta',async({page,context})=>{
  await login(context);
  const viewer=await(await context.request.get('/api/v2/session')).json();
  const created=await context.request.post('/api/v2/anime',{headers:{Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()},data:{command:'manual',title:'本機番劇',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12}});
  expect(created.ok()).toBe(true);await page.goto('/beta/welcome');await basics(page);
  await page.getByRole('button',{name:'保存並選擇領域',exact:true}).click();
  await page.getByRole('button',{name:'略過領域，選擇細分',exact:true}).click();
  await page.getByRole('button',{name:'Aimer',exact:true}).click();
  await page.getByRole('button',{name:'保存基礎成分',exact:true}).click();
  await page.getByRole('button',{name:'繼續填番劇（選填）',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'向登入會員分享觀看與會唱標記，並參與番劇匹配',exact:true})).not.toBeChecked();
  await option(page,'本機番劇觀看狀態','正在看');
  await expect(page.getByRole('combobox',{name:'本機番劇喜歡程度',exact:true})).toBeEnabled();
  await option(page,'本機番劇喜歡程度','很喜歡');
  await expect(page.getByRole('button',{name:'完成並返回',exact:true})).toBeEnabled();
  const anime=await(await context.request.get('/api/v2/me/anime',{headers:{'X-Account-Scope':viewer.scope}})).json();
  expect(anime.shared).toBe(false);expect(anime.preferences[0]).toMatchObject({status:'watching',liking:3});
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}

  let release!:()=>void;
  const saving=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v2/me/anime',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    const response=await route.fetch();await saving;await route.fulfill({response});
  });
  const status=page.getByRole('combobox',{name:'本機番劇觀看狀態',exact:true});
  const next=page.getByRole('link',{name:'補充觀看進度與會唱歌曲',exact:true});
  try {
    await status.click();await page.getByRole('option',{name:'看過',exact:true}).click();
    await expect(status).toBeDisabled();await next.focus();release();
    await expect(status).toBeEnabled();await expect(next).toBeFocused();
  } finally {release();}
  const savedAnime=await(await context.request.get('/api/v2/me/anime',{headers:{'X-Account-Scope':viewer.scope}})).json();
  expect(savedAnime.preferences[0]).toMatchObject({status:'completed',liking:3});
});

test('a competing local draft can be loaded from the Beta versions dialog without losing either input',async({page,context})=>{
  await login(context);await page.goto('/beta/welcome');await basics(page);
  const other=await context.newPage();await other.goto('/beta/welcome');
  await other.getByLabel('聯絡 QQ（選填）',{exact:true}).fill('456789');
  await expect.poll(async()=>JSON.stringify(await durableRows(other))).toContain('456789');
  await page.getByLabel('聯絡 QQ（選填）',{exact:true}).fill('345678');
  await page.getByRole('button',{name:'讀取已保存版本',exact:true}).click();
  await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();
  const versions=page.getByRole('button',{name:/^草稿版本（/});await versions.click();
  const dialog=page.getByRole('dialog',{name:'本機草稿版本',exact:true});
  await expect(dialog).toHaveClass(/beta-dialog/);
  await dialog.getByRole('button',{name:'載入此原稿（保留目前版本）',exact:true}).first().click();
  await expect(dialog).toHaveCount(0);await expect(versions).toBeFocused();
  await expect(page.getByLabel('聯絡 QQ（選填）',{exact:true})).toHaveValue('345678');
  const retained=JSON.stringify(await durableRows(page,'versions'));expect(retained).toContain('345678');expect(retained).toContain('456789');
  await other.close();
});
