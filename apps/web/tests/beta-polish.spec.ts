import { test, expect } from './fixtures';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
test.use({musicMatches:true,viewport:{width:390,height:720}});
test.beforeEach(async({context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
});

test('floating dock follows scroll distance in both directions and stops with the page',async({page})=>{
  await page.route('**/api/v2/music/catalog*',async route=>{
    const data=await(await route.fetch()).json();
    const entries=Array.from({length:36},(_,i)=>({...data.entries[0],id:'artist-'+i,name:'歌手'+i,count:36-i}));
    await route.fulfill({json:{...data,entries}});
  });
  await page.goto('/beta/interests/music');
  await expect(page.locator('.discovery-row')).toHaveCount(24);
  const dock=page.getByRole('navigation',{name:'主導航'});
  const scroll=(y:number)=>page.evaluate(y=>new Promise<void>(resolve=>{
    window.scrollTo(0,y);requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()));
  }),y);
  const offset=()=>dock.evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).m42);
  await expect(dock).toHaveCSS('position','fixed');
  await expect(dock).toHaveCSS('transition-duration','0s');
  await scroll(40);await expect(dock).toHaveCSS('opacity','1');
  await scroll(64);expect(await offset()).toBeCloseTo(24,1);
  const partial=await dock.evaluate(node=>Number(getComputedStyle(node).opacity));
  expect(partial).toBeGreaterThan(0);expect(partial).toBeLessThan(1);
  await page.waitForTimeout(300);expect(await offset()).toBeCloseTo(24,1);
  expect(await dock.evaluate(node=>Number(getComputedStyle(node).opacity))).toBe(partial);
  await scroll(80);expect(await offset()).toBeCloseTo(40,1);
  await scroll(70);expect(await offset()).toBeCloseTo(30,1);
  await scroll(67);expect(await offset()).toBeCloseTo(27,1);
  await scroll(250); await expect(dock).toHaveCSS('opacity','0');
  await expect(dock).toHaveCSS('pointer-events','none');
  const hidden=await offset();
  await scroll(247);expect(await offset()).toBeCloseTo(hidden-3,1);
  await expect(dock).not.toHaveAttribute('data-hidden','');
  await scroll(250-hidden);await expect(dock).toHaveCSS('opacity','1');
  await scroll(320); await expect(dock).toHaveCSS('opacity','0');
  await dock.getByRole('link').first().focus(); await expect(dock).toHaveCSS('opacity','1');
  await scroll(350);await expect(dock).toHaveCSS('opacity','1');
  await page.locator('#main').focus();
  await scroll(500);await expect(dock).toHaveCSS('opacity','0');
  await page.emulateMedia({reducedMotion:'reduce'});
  await scroll(600);await expect(dock).toHaveCSS('opacity','1');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await scroll(0); await expect(dock).toHaveCSS('opacity','1');
  await page.setViewportSize({width:1024,height:720}); await scroll(250);
  await expect(dock).not.toHaveAttribute('data-hidden','');
  await expect(dock).not.toHaveCSS('position','fixed');
  await expect(dock).toHaveCSS('opacity','1');
  await page.setViewportSize({width:390,height:720});await expect(dock).toHaveCSS('opacity','1');
  await scroll(270);expect(await offset()).toBeCloseTo(20,1);
  await scroll(1000);await expect(dock).toHaveCSS('opacity','0');
  await dock.getByRole('link',{name:'活動',exact:true}).focus();
  await dock.getByRole('link',{name:'活動',exact:true}).click();
  await expect(page).toHaveURL('/beta/activities');await expect(dock).toHaveCSS('opacity','1');
});

for(const browser of [
  {name:'Android QQ',ua:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36 QQ/9.0.0',top:10},
  {name:'Android QQ browser',ua:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36 MQQBrowser/13.0.0',top:10},
  {name:'Android Chrome',ua:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36',top:46},
  {name:'iOS Safari',ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',top:46},
])test(`beta shell uses the shared top inset in ${browser.name}`,async({page,context})=>{
  await page.addInitScript(ua=>Object.defineProperty(navigator,'userAgent',{value:ua}),browser.ua);
  const session=await context.newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:36,bottom:24,left:0,right:0}});
  await page.goto('/beta/activities');
  await expect(page.locator('.beta-header')).toHaveCSS('padding-top',browser.top+'px');
  const dock=page.getByRole('navigation',{name:'主導航'});
  await expect(dock).toHaveCSS('bottom','36px');
  expect((await dock.boundingBox())!.y+(await dock.boundingBox())!.height).toBeCloseTo(684,1);
  await session.detach();
});

test('editing a term offers it explicitly and saving preserves its list history',async({page})=>{
  await page.goto('/beta/interests/music?q=Eve');
  const term=page.locator('.discovery-row').filter({hasText:'Eve'}).first();
  await term.click(); await expect(page.getByRole('heading',{level:1})).toHaveText('Eve');
  const entry=page.url();
  await page.getByRole('link',{name:'編輯我的成分',exact:true}).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.getByRole('button',{name:'保存並返回'})).toHaveCount(0);
  await page.getByRole('button',{name:'加入 Eve',exact:true}).click();
  await page.getByRole('button',{name:'保存並返回'}).click();
  await expect(page).toHaveURL(entry);
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page).toHaveURL(origin+'/beta/interests/music?q=Eve');
  await expect(term).toBeFocused();
});

test('term member list keeps the expanded row and contact needs a deliberate action',async({page})=>{
  await page.route('**/api/v2/music/entries/main-0/members*',route=>route.fulfill({json:{
    entryId:'main-0',members:Array.from({length:40},(_,i)=>({id:'m_'+(i===25?2:100+i).toString(16).padStart(24,'0'),
      name:'成員 '+i,contactQQ:i===0?'12345678':'',contactSource:i===0?'self_reported':''}))
  }}));
  await page.goto('/beta/interests/music/main-0');
  const rows=page.locator('.discovery-row');
  await expect(rows).toHaveCount(24);await expect(page.getByText('12345678')).toHaveCount(0);
  const contact=page.getByRole('button',{name:'聯絡 成員 0'});
  await contact.click();await expect(page.getByRole('dialog')).toContainText('12345678');
  await page.keyboard.press('Escape');await expect(contact).toBeFocused();
  await page.getByRole('button',{name:/顯示更多/}).click();
  const member=rows.nth(25);
  await member.click();await expect(page.getByRole('heading',{name:'共同喜好'})).toBeVisible();
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(member).toBeFocused();await expect(member).toBeInViewport();
});

test('anime library filters preserve the originating work and the portrait poster',async({page})=>{
  const session=await(await page.request.get('/api/v2/session')).json();
  const response=await page.request.post('/api/v2/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'manual',title:'我的番劇返回測試',originalTitle:'Anime',aliases:[],airDate:'2022-10-08',format:'TV',episodes:12}});
  expect(response.status()).toBe(200);
  const entry=origin+'/beta/interests/anime/'+(await response.json()).id;
  await page.goto(entry);
  const poster=page.locator('.discovery-detail-heading .discovery-poster');
  await expect(poster).toHaveCSS('height','132px');
  await page.getByRole('link',{name:'我的番劇',exact:true}).click();
  await page.getByRole('button',{name:'搜尋我的番劇',exact:true}).click();
  await page.getByRole('searchbox',{name:'搜尋我的番劇'}).fill('anime');
  for(const name of ['排序','觀看狀態篩選']){
    await page.getByRole('combobox',{name}).click();
    await page.getByRole('option').nth(1).click();
  }
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(page).toHaveURL(entry);
});

test('dock retains the last interest and its filter without replaying action parameters',async({page})=>{
  await page.goto('/beta/interests/anime?q=Eve&preset=finish');
  const dock=page.getByRole('navigation',{name:'主導航'});
  await dock.getByRole('link',{name:'活動',exact:true}).click();
  await expect(page).toHaveURL('/beta/activities');
  await dock.getByRole('link',{name:'興趣'}).click();
  await expect(page).toHaveURL('/beta/interests/anime?q=Eve');
  await expect(page.getByRole('searchbox',{name:'搜尋番劇'})).toHaveValue('Eve');
});

test('mobile keyboard hides the dock only while editing with a reduced viewport',async({page})=>{
  await page.goto('/beta/interests/music');
  const dock=page.getByRole('navigation',{name:'主導航'});
  await page.getByRole('button',{name:'搜尋音樂',exact:true}).click();
  await page.getByRole('searchbox',{name:'搜尋音樂'}).focus();
  await page.setViewportSize({width:390,height:400});
  await expect(dock).toBeHidden();
  await page.setViewportSize({width:390,height:720});
  await expect(dock).toBeVisible();
});
