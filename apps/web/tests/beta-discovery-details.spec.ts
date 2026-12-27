import {test,expect} from './fixtures';
import type {BrowserContext} from '@playwright/test';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function create(context:BrowserContext){
 const session=await(await context.request.get('/api/v2/session')).json();
 const response=await context.request.post('/api/v2/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'manual',title:'測試番劇長名稱',originalTitle:'Original Anime',aliases:['測試別名'],airDate:'2022-10-08',format:'TV',episodes:12}});
 expect(response.status(),await response.text()).toBe(200);return (await response.json()).id as string;
}
test.use({musicMatches:true});
test('people search includes later rows and restores the expanded list',async({page,context})=>{
 await login(context);
 await page.route('**/api/v2/music/matches*',async route=>{const data=await(await route.fetch()).json();await route.fulfill({json:{...data,matches:Array.from({length:40},(_,i)=>({...data.matches[0],member:{...data.matches[0].member,id:i===35?data.matches[0].member.id:'m_'+(100+i).toString(16).padStart(24,'0'),name:'同好 '+i}})),sparseMatches:[]}});});
 await page.goto('/beta/people');const rows=page.getByRole('list',{name:'同好推薦'}).getByRole('link');
 await expect(rows).toHaveCount(24);await page.getByRole('button',{name:/顯示更多/}).click();await expect(rows).toHaveCount(40);
 const row=rows.nth(35);await row.click();await expect(page).toHaveURL(/\/beta\/people\/m_/);await expect(page.getByRole('heading',{name:'共同最多',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/people?take=48');await expect(rows).toHaveCount(40);await expect(row).toBeFocused();
 await page.getByRole('button',{name:'搜尋同好',exact:true}).click();const search=page.getByRole('searchbox',{name:'搜尋同好'});await search.fill('同好 39');await expect(rows).toHaveCount(1);await expect(rows).toContainText('同好 39');
 await search.press('Escape');await expect(search).toHaveCount(0);await page.getByRole('button',{name:'搜尋同好',exact:true}).click();await search.fill('J-POP');await expect(rows).toHaveCount(24);
});
test('music details return through personal editing to the exact list',async({page,context})=>{
 await login(context);await page.goto('/beta/interests/music?q=J-POP');const row=page.getByRole('list',{name:'音樂'}).getByRole('link').first(),title=await row.locator('strong').textContent();
 await row.click();await expect(page).toHaveURL(/\/beta\/interests\/music\/main-/);await expect(page.getByRole('heading',{level:1})).toHaveText(title!);
 await page.getByRole('link',{name:'編輯我的成分',exact:true}).click();await expect(page).toHaveURL(/\/beta\/me\/music\?returnTo=/);
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page.getByRole('heading',{level:1})).toHaveText(title!);
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/interests/music?q='+encodeURIComponent('J-POP'));await expect(row).toBeFocused();
});
test('person details show four levels and support nested music return',async({page,context})=>{
 await login(context);await page.goto('/beta/people');await page.getByRole('list',{name:'同好推薦'}).getByRole('link').first().click();
 await expect(page.getByRole('heading',{name:'共同喜好'})).toBeVisible();await expect(page.locator('.discovery-degree').filter({hasText:'我：只聽過幾首'}).first()).toBeVisible();
 await page.getByRole('button',{name:'比較成分',exact:true}).click();await expect(page.getByRole('heading',{name:'只有我選擇'})).toBeVisible();
 const term=page.locator('.discovery-picks').first().getByRole('link').first();await term.click();await expect(page).toHaveURL(/\/beta\/interests\/music\//);
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page.getByRole('heading',{name:'共同最多',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'收起比較'})).toBeVisible();await expect(term).toBeFocused();
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/people');
});
test('guest and profile-less person detail use Beta access gates',async({page,context})=>{
 const requests:string[]=[];page.on('request',r=>{if(r.url().includes('/music/profiles/'))requests.push(r.url());});
 await page.goto('/beta/people/m_000000000000000000000002');await expect(page.locator('main').getByRole('link',{name:'前往登入'})).toHaveAttribute('href',/\/beta\/login\?/);expect(requests).toHaveLength(0);
 await login(context);await page.route('**/api/v2/me/music',route=>route.fulfill({json:null}));await page.reload();await expect(page.getByRole('link',{name:'設定我的成分'})).toHaveAttribute('href','/beta/me/music');expect(requests).toHaveLength(0);
});
test('a denied profile never renders cached contact or picks',async({page,context})=>{
 await login(context);await page.goto('/beta/people/m_000000000000000000000002');await expect(page.getByRole('heading',{name:'共同最多',exact:true})).toBeVisible();
 await page.route('**/api/v2/music/profiles/*',route=>route.fulfill({status:404,json:{code:'NOT_FOUND',message:'找不到成分或沒有存取權限'}}));
 await page.goto('/beta/people');await page.getByRole('list',{name:'同好推薦'}).getByRole('link').first().click();await expect(page.getByText('找不到成分或沒有存取權限').first()).toBeVisible();await expect(page.getByRole('heading',{name:'共同最多',exact:true})).toHaveCount(0);
});
test('switching accounts cannot retain the previous person identity',async({page,context})=>{
 await login(context);await page.goto('/beta/people/m_000000000000000000000002');await expect(page.getByRole('heading',{name:'共同最多',exact:true})).toBeVisible();
 await context.clearCookies();await page.reload();await expect(page.getByRole('link',{name:'前往登入'})).toBeVisible();await expect(page.getByRole('heading',{name:'共同最多',exact:true})).toHaveCount(0);
});
test('anime save retries the same operation after a lost response and reload',async({page,context})=>{
 await login(context);const id=await create(context);await page.goto('/beta/interests/anime?q=測試別名');await page.getByRole('list',{name:'番劇'}).getByRole('link').first().click();
 const input=page.getByRole('spinbutton',{name:'已看集數'}),keys:string[]=[];let lose=true;
 await page.route('**/api/v2/me/anime',async route=>{if(route.request().method()==='POST'){keys.push(route.request().headers()['idempotency-key']!);if(lose){lose=false;await route.fetch();return route.abort();}}return route.continue();});
 await expect(input).toBeEnabled();await input.fill('3');await page.getByRole('button',{name:'保存進度',exact:true}).click();await expect(page.getByRole('button',{name:'重試保存',exact:true})).toBeVisible();
 await page.reload();await expect(input).toHaveValue('3');await expect(page.getByRole('button',{name:'恢復本機原稿',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'重試保存',exact:true}).click();await expect(input).toBeEnabled();await expect(input).toHaveValue('3');expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
 const session=await(await context.request.get('/api/v2/session')).json(),mine=await(await context.request.get('/api/v2/me/anime',{headers:{'x-account-scope':session.scope}})).json();expect(mine.preferences.find((v:{entryId:string})=>v.entryId===id)).toMatchObject({progress:3,revision:1});
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/interests/anime?q='+encodeURIComponent('測試別名'));
});
test('anime revision conflicts keep the entered progress for an explicit new save',async({page,context})=>{
 await login(context);const id=await create(context);await page.goto('/beta/interests/anime/'+id);const input=page.getByRole('spinbutton',{name:'已看集數'});await expect(input).toBeEnabled();await input.fill('4');
 const session=await(await context.request.get('/api/v2/session')).json();const response=await context.request.post('/api/v2/me/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'watch',entryId:id,status:'watching',liking:1,progress:2,revision:0}});expect(response.status()).toBe(200);
 await page.getByRole('button',{name:'保存進度',exact:true}).click();await expect(input).toBeEnabled();await expect(input).toHaveValue('4');await expect(page.getByRole('button',{name:'重試保存',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'保存進度',exact:true}).click();await expect(input).toBeEnabled();const mine=await(await context.request.get('/api/v2/me/anime',{headers:{'x-account-scope':session.scope}})).json();expect(mine.preferences.find((v:{entryId:string})=>v.entryId===id)).toMatchObject({progress:4,revision:2});
});
test('Beta shows offline state without covering navigation',async({page,context})=>{
 await login(context);await page.setViewportSize({width:320,height:700});await page.goto('/beta/people');await expect(page.getByRole('list',{name:'同好推薦'})).toBeVisible();await context.setOffline(true);await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await expect(page.getByText('目前已離線，無法讀取或提交資料。請連線後重試。')).toBeVisible();const notice=await page.locator('.beta-update-notices').boundingBox(),nav=await page.getByRole('navigation',{name:'主導航'}).boundingBox();expect(notice!.y+notice!.height).toBeLessThanOrEqual(nav!.y);await context.setOffline(false);
});
for(const width of [320,390,731,768,1440])test('detail layouts fit '+width+'px',async({page,context})=>{
 await login(context);const id=await create(context);await page.setViewportSize({width,height:840});
 for(const dark of [false,true]){await page.emulateMedia({colorScheme:dark?'dark':'light'});for(const path of ['/beta/interests/music/main-0','/beta/people/m_000000000000000000000002','/beta/interests/anime/'+id]){await page.goto(path);await expect(page.getByRole('heading',{level:1})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}}
});

test('unknown episode count and missing poster keep valid progress bounds',async({page,context})=>{
 await login(context);const id=await create(context);await page.route('**/api/v2/anime/'+id,async route=>{const data=await(await route.fetch()).json();await route.fulfill({json:{...data,entry:{...data.entry,episodes:null,posterUrl:null,title:'長名稱'.repeat(50)}}});});
 await page.setViewportSize({width:320,height:840});await page.goto('/beta/interests/anime/'+id);await expect(page.getByText(/集數未定/)).toBeVisible();const input=page.getByRole('spinbutton',{name:'已看集數'});await expect(input).toBeEnabled();await expect(input).toHaveAttribute('max','10000');await input.fill('10001');await expect(page.getByRole('button',{name:'保存進度',exact:true})).toBeDisabled();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const width of [320,768])test('offline notices remain above personal save controls at '+width+'px',async({page,context})=>{
 await login(context);await page.setViewportSize({width,height:840});await page.goto('/beta/me/music');const search=page.getByRole('searchbox',{name:'搜尋音樂詞條'});await expect(search).toBeEnabled();await search.fill('Eve');await page.getByRole('button',{name:'加入 Eve',exact:true}).click();const save=page.locator('.beta-music-save');await expect(save).toBeVisible();await save.scrollIntoViewIfNeeded();await context.setOffline(true);await page.evaluate(()=>window.dispatchEvent(new Event('offline')));await expect(page.getByText('目前已離線，無法讀取或提交資料。請連線後重試。')).toBeVisible();await expect.poll(async()=>{const box=await save.boundingBox(),notice=await page.locator('.beta-update-notices').boundingBox();return notice!.y+notice!.height<box!.y;}).toBe(true);await context.setOffline(false);
});
