import { test,expect } from './fixtures';
import { selectControl, expectControlValue } from './kimi-controls';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
async function login(context:import('@playwright/test').BrowserContext,user='alice'){
 await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function create(context:import('@playwright/test').BrowserContext,title='測試番劇'){
 const viewer=(await context.request.get('/api/v2/session')).json();const session=await viewer;
 const result=await context.request.post('/api/v2/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'manual',title,originalTitle:'Test Anime',aliases:['測試別名'],airDate:'2022-10-08',format:'TV',episodes:12}});expect(result.status(),await result.text()).toBe(200);return(await result.json()).id as string;
}
test('manual creation, viewing and song marks persist independently on mobile',async({page,context})=>{
 await login(context);await page.setViewportSize({width:390,height:844});await page.goto('/anime/new');
 await page.getByRole('button',{name:'手動新增',exact:true}).click();await page.getByRole('textbox',{name:'名稱',exact:true}).fill('測試番劇');
 await page.getByRole('textbox',{name:'原文名稱',exact:true}).fill('Test Anime');await page.getByRole('spinbutton',{name:'集數',exact:true}).fill('12');
 await page.getByRole('button',{name:'新增番劇',exact:true}).click();await expect(page).toHaveURL(/\/anime\/a_[a-f0-9]{24}$/);
 await selectControl(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'completed');await expectControlValue(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'completed');
 await selectControl(page.getByRole('combobox',{name:'喜歡程度',exact:true}),'2');await expectControlValue(page.getByRole('combobox',{name:'喜歡程度',exact:true}),'2');
 await page.getByRole('button',{name:'補充歌曲',exact:true}).click();await page.getByRole('textbox',{name:'歌名',exact:true}).fill('試唱曲');await page.getByRole('textbox',{name:'歌手',exact:true}).fill('試唱歌手');
 await selectControl(page.getByRole('combobox',{name:'用途',exact:true}),'insert');await page.getByRole('button',{name:'保存歌曲',exact:true}).click();
 await expect(page.getByRole('heading',{name:'試唱曲',exact:true})).toBeVisible();await page.getByRole('button',{name:'部分會',exact:true}).click();await expect(page.getByRole('button',{name:'部分會',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.reload();await expect(page.getByRole('button',{name:'部分會',exact:true})).toHaveAttribute('aria-pressed','true');await expectControlValue(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'completed');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await page.locator('select').count()).toBe(0);expect(await page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}).evaluate(el=>el.tagName)).toBe('BUTTON');
});
test('public metadata search is reviewed before importing and failed searches offer manual creation',async({page,context})=>{
 await login(context);await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:true,entries:[{sourceId:328609,title:'孤独摇滚！',originalTitle:'ぼっち・ざ・ろっく！',aliases:[],airDate:'2022-10-08',format:'TV',episodes:12,summary:'',posterUrl:null}],message:''}}));
 await page.goto('/anime/new');await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('孤独');await page.getByRole('button',{name:'搜尋',exact:true}).click();
 await expect(page.getByRole('heading',{name:'孤独摇滚！',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'確認並加入',exact:true})).toBeVisible();
 await page.unroute('**/api/v2/anime/search?*');await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:false,entries:[],message:'番劇搜尋暫時無法使用，可以手動新增，稍後再搜尋。'}}));
 await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('別的作品');await page.getByRole('button',{name:'搜尋',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'番劇搜尋暫時無法使用'})).toBeVisible();await page.getByRole('button',{name:'手動新增',exact:true}).click();await expect(page.getByRole('textbox',{name:'名稱',exact:true})).toBeVisible();
});
test('lost mutation responses preserve the exact operation and retry without duplicate state',async({page,context})=>{
 await login(context);const id=await create(context);await page.goto('/anime/'+id);
 let failed=false;const keys:string[]=[];await page.route('**/api/v2/me/anime',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);if(!failed){failed=true;await route.fetch();return route.abort();}return route.continue();});
 await selectControl(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeVisible();await page.getByRole('button',{name:'核對／重試原操作',exact:true}).click();
 await expectControlValue(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toHaveCount(0);expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
});
test('manual drafts and unsaved progress survive navigation and account changes',async({page,context})=>{
 await login(context);const id=await create(context);await page.goto('/anime/'+id);await page.getByRole('spinbutton',{name:'看到第幾集',exact:true}).fill('3');
 await page.getByRole('link',{name:'番劇庫',exact:true}).click();await expect(page.getByRole('dialog',{name:'尚未提交的修改',exact:true})).toBeVisible();await page.getByRole('button',{name:'保留原稿並離開',exact:true}).click();
 await page.goto('/anime/'+id);await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'看到第幾集',exact:true})).toHaveValue('3');await page.getByRole('button',{name:'保存進度',exact:true}).click();
 await expect(page.getByRole('button',{name:'保存進度',exact:true})).toBeDisabled();await login(context,'bob');await page.reload();await expect(page.getByRole('spinbutton',{name:'看到第幾集',exact:true})).toHaveValue('');
 await expect(page.getByRole('button',{name:'修正資料',exact:true})).toHaveCount(0);
});
test('anime matching is opt-in and never shows another account private fields',async({page,context})=>{
 await login(context);const id=await create(context);const session=await(await context.request.get('/api/v2/session')).json();
 await context.request.post('/api/v2/me/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'watch',entryId:id,status:'completed',liking:2,progress:null,revision:0}});
 await page.goto('/anime/matches');await expect(page.getByRole('checkbox')).not.toBeChecked();await page.getByRole('checkbox').click();await expect(page.getByRole('checkbox')).toBeChecked();await expect(page.getByRole('status').filter({hasText:'目前沒有共同觀看'})).toBeVisible();
 await page.getByRole('checkbox').click();await expect(page.getByRole('checkbox')).not.toBeChecked();await expect(page.locator('.anime-match')).toHaveCount(0);
});

test('changing status and adding songs keep unsaved episode progress until explicitly saved',async({page,context})=>{
 await login(context);const id=await create(context);await page.goto('/anime/'+id);const progress=page.getByRole('spinbutton',{name:'看到第幾集',exact:true});await progress.fill('3');
 await selectControl(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expectControlValue(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expect(progress).toHaveValue('3');
 await page.getByRole('button',{name:'補充歌曲',exact:true}).click();await page.getByRole('textbox',{name:'歌名',exact:true}).fill('保留進度歌曲');await page.getByRole('button',{name:'保存歌曲',exact:true}).click();await expect(page.getByRole('heading',{name:'保留進度歌曲',exact:true})).toBeVisible();await expect(progress).toHaveValue('3');
 const session=await(await context.request.get('/api/v2/session')).json();const personal=await(await context.request.get('/api/v2/me/anime',{headers:{'x-account-scope':session.scope}})).json();expect(personal.preferences[0].progress).toBeNull();
 await page.getByRole('button',{name:'保存進度',exact:true}).click();await expect(page.getByRole('button',{name:'保存進度',exact:true})).toBeDisabled();await page.reload();await expect(progress).toHaveValue('3');
});

test('bound anime fetches its own songs automatically and retries without a second title search',async({page,context})=>{
 await login(context);const id=await create(context);const session=await(await context.request.get('/api/v2/session')).json();const read=await context.request.get('/api/v2/anime/'+id,{headers:{'x-account-scope':session.scope}});expect(read.status(),await read.text()).toBe(200);const original=await read.json();let available=false,imported=false;const sources:string[]=[],commands:unknown[]=[];
 await page.route('**/api/v2/anime/'+id,async route=>{
  if(route.request().method()==='POST'){const input=route.request().postDataJSON();commands.push(input);imported=true;return route.fulfill({json:{id,revision:1,duplicate:false}});}
  return route.fulfill({json:{...original,entry:{...original.entry,sourceId:328609,revision:imported?1:0},songs:imported?[{id:'s_bound',title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:1,note:'',sourceUrl:'https://bgm.tv/subject/400957',musicEntryId:null}]:[]}});
 });
 await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{sources.push(new URL(route.request().url()).searchParams.get('sourceId')!);return route.fulfill({json:{available,candidate:available?{sourceId:'bgm_328609',title:'孤独摇滚！',originalTitle:'ぼっち・ざ・ろっく！',year:2022,format:'TV'}:null,songs:available?[{title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:1,note:''}]:[],message:available?'':'無法取得這部作品的歌曲資料，可以重試或手動補充。'}});});
 let fuzzy=false;page.on('request',request=>{if(request.url().includes('/theme-search'))fuzzy=true;});await page.goto('/anime/'+id);
 await expect(page.getByRole('button',{name:'重試取得歌曲',exact:true})).toBeVisible();const progress=page.getByRole('spinbutton',{name:'看到第幾集',exact:true});await progress.fill('3');available=true;
 await page.getByRole('button',{name:'重試取得歌曲',exact:true}).click();await page.getByRole('button',{name:'加入歌曲',exact:true}).click();
 await expect(page.getByRole('heading',{name:'青春コンプレックス',exact:true})).toBeVisible();await expect(progress).toHaveValue('3');expect(sources).toEqual(['bgm_328609','bgm_328609']);expect(fuzzy).toBe(false);expect(commands).toEqual([{command:'themes',revision:0,sourceId:'bgm_328609',confirm:true}]);
});
