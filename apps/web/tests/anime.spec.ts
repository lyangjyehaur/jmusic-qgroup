import { test,expect } from './fixtures';
import { AnimeDetail, AnimeThemePreview } from '../../../packages/contracts/src/anime';
import { selectControl, expectControlValue } from './kimi-controls';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
async function login(context:import('@playwright/test').BrowserContext,user='alice'){
 await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function create(context:import('@playwright/test').BrowserContext,title='測試番劇',airDate='2022-10-08'){
 const viewer=(await context.request.get('/api/v2/session')).json();const session=await viewer;
 const result=await context.request.post('/api/v2/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'manual',title,originalTitle:'Test Anime',aliases:['測試別名'],airDate,format:'TV',episodes:12}});expect(result.status(),await result.text()).toBe(200);return(await result.json()).id as string;
}
test('metadata and nested song disclosures preserve content and independent keyboard state',async({page,context})=>{
 await login(context);const id=await create(context),session=await(await context.request.get('/api/v2/session')).json();
 const original=await(await context.request.get('/api/v2/anime/'+id,{headers:{'x-account-scope':session.scope}})).json();
 const savedNote='既存曲目資料 · 保留原文',candidateNote='候選曲目資料 · 保留原文';let previews=0,writes=0;
 const detail=AnimeDetail.parse({...original,entry:{...original.entry,sourceId:328609,summary:'作品簡介原文\n第二段'},songs:[{id:'s_note',title:'既存歌曲',artist:'歌手',version:'',role:'OP',sequence:1,note:savedNote,sourceUrl:'',musicEntryId:null}]});
 const preview=AnimeThemePreview.parse({available:true,candidate:{sourceId:'bgm_328609',title:'測試番劇',originalTitle:'Test Anime',year:2022,format:'TV'},songs:[{title:'候選歌曲',artist:'歌手',version:'',role:'OP',sequence:1,note:candidateNote,selectionKey:'a'.repeat(64)}],message:''});
 await page.route('**/api/v2/anime/'+id,route=>route.fulfill({json:detail}));
 await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{previews++;return route.fulfill({json:preview});});
 page.on('request',request=>{if(!['GET','HEAD','OPTIONS'].includes(request.method()))writes++;});
 await page.addInitScript(()=>localStorage.setItem('qgroup:appearance:v1',JSON.stringify({theme:'dark',preset:'pink',density:'compact',wallpapers:false})));
 await page.setViewportSize({width:320,height:844});await page.goto('/anime/'+id);await expect(page.getByRole('heading',{level:1})).toHaveText('測試番劇');
 async function toggle(section:import('@playwright/test').Locator,content:string,level:number){
  const trigger=section.locator(':scope > .disclosure-item > .disclosure-heading > .disclosure-trigger'),panel=section.locator(':scope > .disclosure-item > .disclosure-panel');
  await expect(section.getByRole('heading',{level})).toHaveCount(1);await expect(trigger).toHaveAttribute('aria-expanded','false');
  await expect(panel.locator('p')).toHaveText(content);await expect(panel.locator('p')).not.toBeVisible();
  expect(await panel.getAttribute('aria-labelledby')).toBe(await trigger.getAttribute('id'));
  await trigger.focus();await trigger.press('Enter');await expect(trigger).toHaveAttribute('aria-expanded','true');await expect(panel.locator('p')).toBeVisible();expect(await trigger.getAttribute('aria-controls')).toBe(await panel.getAttribute('id'));
  expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);expect(await trigger.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);expect(await trigger.evaluate(el=>parseFloat(getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(8);
  await trigger.press('Space');await expect(trigger).toHaveAttribute('aria-expanded','false');await expect(panel.locator('p')).toHaveText(content);await expect(panel.locator('p')).not.toBeVisible();await expect(trigger).toBeFocused();
 }
 await toggle(page.locator('.anime-entry-note').filter({has:page.getByRole('button',{name:'別名',exact:true})}),'測試別名',2);
 await toggle(page.locator('.anime-entry-note').filter({has:page.getByRole('button',{name:'作品簡介',exact:true})}),'作品簡介原文\n第二段',2);
 await toggle(page.locator('.anime-song-links .anime-song-note'),savedNote,4);expect(previews).toBe(0);expect(writes).toBe(0);
 await page.getByRole('button',{name:'檢索關聯音樂',exact:true}).click();
 const category=page.locator('.anime-theme-category'),candidate=category.locator('.anime-song-note');
 await toggle(candidate,candidateNote,5);await candidate.getByRole('button',{name:'曲目資料',exact:true}).click();
 await page.getByRole('button',{name:'OP · 1',exact:true}).click();await expect(candidate.locator('.disclosure-panel p')).not.toBeVisible();await expect(candidate.locator('.disclosure-panel p')).toHaveText(candidateNote);
 await page.getByRole('button',{name:'OP · 1',exact:true}).click();await expect(candidate.getByRole('button',{name:'曲目資料',exact:true})).toHaveAttribute('aria-expanded','true');await expect(candidate.locator('.disclosure-panel p')).toBeVisible();
 await expect(category.getByRole('checkbox',{name:'候選歌曲 · 歌手',exact:true})).not.toBeChecked();expect(previews).toBe(1);expect(writes).toBe(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('manual creation, viewing and song marks persist independently on mobile',async({page,context})=>{
 await login(context);await page.setViewportSize({width:390,height:844});await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:true,entries:[],message:''}}));await page.goto('/anime/new');
 await expect(page.getByRole('button',{name:'手動新增',exact:true})).toHaveCount(0);await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('測試番劇');await page.getByRole('button',{name:'搜尋',exact:true}).click();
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
 await expect(page.getByRole('heading',{name:'孤独摇滚！',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'確認並加入',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'手動新增',exact:true})).toHaveCount(0);
 await page.unroute('**/api/v2/anime/search?*');await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:false,entries:[],message:'番劇搜尋暫時無法使用，可以手動新增，稍後再搜尋。'}}));
 await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('別的作品');await page.getByRole('button',{name:'搜尋',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'番劇搜尋暫時無法使用'})).toBeVisible();await page.getByRole('button',{name:'手動新增',exact:true}).click();await expect(page.getByRole('textbox',{name:'名稱',exact:true})).toHaveValue('別的作品');
});
test('creators maintain their own entries while account administrators can maintain any entry',async({page,context})=>{
 await login(context);const aliceEntry=await create(context,'建立者的番劇');await login(context,'bob');const bobEntry=await create(context,'另一位建立者的番劇','2023-10-08');
 await page.goto('/anime/'+bobEntry);await expect(page.getByRole('button',{name:'修正資料',exact:true})).toBeVisible();
 await page.goto('/anime/'+aliceEntry);await expect(page.getByRole('heading',{name:'建立者的番劇',exact:true})).toBeVisible();
 for(const name of ['修正資料','關聯公開資料','補充歌曲'])await expect(page.getByRole('button',{name,exact:true})).toHaveCount(0);
 await login(context,'registration-admin');await page.reload();
 for(const name of ['修正資料','關聯公開資料','補充歌曲'])await expect(page.getByRole('button',{name,exact:true})).toBeVisible();
 await page.getByRole('button',{name:'修正資料',exact:true}).click();await page.getByRole('textbox',{name:'名稱',exact:true}).fill('管理員修正的番劇');
 await page.getByRole('button',{name:'保存資料',exact:true}).click();await expect(page.getByRole('heading',{name:'管理員修正的番劇',exact:true})).toBeVisible();
 await page.goto('/anime/'+bobEntry);await expect(page.getByRole('button',{name:'修正資料',exact:true})).toBeVisible();
 await login(context);await page.goto('/anime/'+aliceEntry);await expect(page.getByRole('button',{name:'修正資料',exact:true})).toBeVisible();
 await page.goto('/anime/'+bobEntry);await expect(page.getByRole('heading',{name:'另一位建立者的番劇',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'修正資料',exact:true})).toHaveCount(0);
});
test('manual fallback follows the current completed search and preserves a draft without searching again',async({page,context})=>{
 await login(context);let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/v2/anime/search?*',async route=>{if(new URL(route.request().url()).searchParams.get('term')==='新作品'){await gate;return route.abort();}return route.fulfill({json:{available:true,entries:[],message:''}});});
 try {
  await page.goto('/anime/new');const search=page.getByRole('searchbox',{name:'番劇名稱',exact:true}),manual=page.getByRole('button',{name:'手動新增',exact:true});await expect(manual).toHaveCount(0);
  await search.fill('找不到');await page.getByRole('button',{name:'搜尋',exact:true}).click();await expect(page.locator('.notice-empty .notice-message').filter({hasText:'沒有找到番劇'})).toBeVisible();await expect(manual).toBeVisible();
  await search.fill('新作品');await expect(manual).toHaveCount(0);await page.getByRole('button',{name:'搜尋',exact:true}).click();await expect(page.getByRole('button',{name:'搜尋',exact:true})).toHaveAttribute('aria-busy','true');await expect(manual).toHaveCount(0);release();await expect(page.getByRole('button',{name:'重新讀取',exact:true})).toBeVisible();await manual.click();await expect(page.getByRole('textbox',{name:'名稱',exact:true})).toHaveValue('新作品');
  await page.getByRole('textbox',{name:'名稱',exact:true}).fill('手動保留原稿');await page.getByRole('link',{name:'番劇庫',exact:true}).click();await page.getByRole('button',{name:'保留原稿並離開',exact:true}).click();await expect(page).toHaveURL(origin+'/anime');
  await page.goto('/anime/new');await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await expect(page.getByRole('textbox',{name:'名稱',exact:true})).toHaveValue('手動保留原稿');await expect(search).toHaveCount(0);await page.getByRole('button',{name:'捨棄草稿',exact:true}).click();await expect(search).toBeVisible();await expect(manual).toHaveCount(0);
 } finally {release();}
});
test('lost mutation responses preserve the exact operation and retry without duplicate state',async({page,context})=>{
 await login(context);const id=await create(context);await page.goto('/anime/'+id);
 let failed=false;const keys:string[]=[];await page.route('**/api/v2/me/anime',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);if(!failed){failed=true;await route.fetch();return route.abort();}return route.continue();});
 await selectControl(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expect(page.getByRole('button',{name:'重試保存',exact:true})).toBeVisible();await page.getByRole('button',{name:'重試保存',exact:true}).click();
 await expectControlValue(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expect(page.getByRole('button',{name:'重試保存',exact:true})).toHaveCount(0);expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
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
 await page.goto('/anime/matches');await expect(page.getByRole('checkbox')).not.toBeChecked();await page.getByRole('checkbox').click();await expect(page.getByRole('checkbox')).toBeChecked();await expect(page.locator('.notice-empty .notice-message').filter({hasText:'目前沒有共同觀看'})).toBeVisible();
 await page.getByRole('checkbox').click();await expect(page.getByRole('checkbox')).not.toBeChecked();await expect(page.locator('.anime-match')).toHaveCount(0);
});

test('changing status and adding songs keep unsaved episode progress until explicitly saved',async({page,context})=>{
 await login(context);const id=await create(context);await page.goto('/anime/'+id);const progress=page.getByRole('spinbutton',{name:'看到第幾集',exact:true});await progress.fill('3');
 await selectControl(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expectControlValue(page.getByRole('combobox',{name:'測試番劇觀看狀態',exact:true}),'watching');await expect(progress).toHaveValue('3');
 await page.getByRole('button',{name:'補充歌曲',exact:true}).click();await page.getByRole('textbox',{name:'歌名',exact:true}).fill('保留進度歌曲');await page.getByRole('button',{name:'保存歌曲',exact:true}).click();await expect(page.getByRole('heading',{name:'保留進度歌曲',exact:true})).toBeVisible();await expect(progress).toHaveValue('3');
 const session=await(await context.request.get('/api/v2/session')).json();const personal=await(await context.request.get('/api/v2/me/anime',{headers:{'x-account-scope':session.scope}})).json();expect(personal.preferences[0].progress).toBeNull();
 await page.getByRole('button',{name:'保存進度',exact:true}).click();await expect(page.getByRole('button',{name:'保存進度',exact:true})).toBeDisabled();await page.reload();await expect(progress).toHaveValue('3');
});

test('bound anime only searches on request and imports explicitly selected categories',async({page,context})=>{
 await login(context);const id=await create(context);const session=await(await context.request.get('/api/v2/session')).json();const read=await context.request.get('/api/v2/anime/'+id,{headers:{'x-account-scope':session.scope}});expect(read.status(),await read.text()).toBe(200);const original=await read.json();let available=false,imported=false;const sources:string[]=[],commands:unknown[]=[];
 await page.route('**/api/v2/anime/'+id,async route=>{
  if(route.request().method()==='POST'){const input=route.request().postDataJSON();commands.push(input);imported=true;return route.fulfill({json:{id,revision:1,duplicate:false}});}
  return route.fulfill({json:{...original,entry:{...original.entry,sourceId:328609,revision:imported?1:0},songs:imported?[{id:'s_bound',title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:1,note:'',sourceUrl:'https://bgm.tv/subject/400957',musicEntryId:null}]:[]}});
 });
 await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{sources.push(new URL(route.request().url()).searchParams.get('sourceId')!);return route.fulfill({json:{available,candidate:available?{sourceId:'bgm_328609',title:'孤独摇滚！',originalTitle:'ぼっち・ざ・ろっく！',year:2022,format:'TV'}:null,songs:available?[{title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:1,note:'',selectionKey:'a'.repeat(64)},{title:'角色の歌',artist:'聲優',version:'',role:'character',sequence:1,note:'角色專輯',selectionKey:'b'.repeat(64)},{title:'劇伴',artist:'作曲',version:'',role:'soundtrack',sequence:1,note:'OST',selectionKey:'c'.repeat(64)}]:[],message:available?'':'無法取得這部作品的歌曲資料，可以重試或手動補充。'}});});
 let fuzzy=false;page.on('request',request=>{if(request.url().includes('/theme-search'))fuzzy=true;});await page.goto('/anime/'+id);
 await expect(page.getByRole('button',{name:'檢索關聯音樂',exact:true})).toBeVisible();expect(sources).toEqual([]);await page.reload();await expect(page.getByRole('button',{name:'檢索關聯音樂',exact:true})).toBeVisible();expect(sources).toEqual([]);await page.getByRole('button',{name:'檢索關聯音樂',exact:true}).click();await expect(page.getByRole('button',{name:'重試取得歌曲',exact:true})).toBeVisible();const progress=page.getByRole('spinbutton',{name:'看到第幾集',exact:true});await progress.fill('3');available=true;
 await page.getByRole('button',{name:'重試取得歌曲',exact:true}).click();await expect(page.getByRole('button',{name:'加入勾選歌曲（0）',exact:true})).toBeDisabled();await expect(page.locator('.anime-theme-group')).toHaveCount(3);await expect(page.locator('.anime-theme-group input:checked')).toHaveCount(0);await page.getByRole('button',{name:'角色曲 · 1',exact:true}).click();await page.getByRole('button',{name:'全選 角色曲',exact:true}).click();await expect(page.getByRole('checkbox',{name:'角色の歌 · 聲優',exact:true})).toBeChecked();await page.getByRole('button',{name:'清除 角色曲',exact:true}).click();await page.getByRole('checkbox',{name:'青春コンプレックス · 結束バンド',exact:true}).check();await page.getByRole('button',{name:'加入勾選歌曲（1）',exact:true}).click();
 await expect(page.getByRole('heading',{name:'青春コンプレックス',exact:true})).toBeVisible();await expect(progress).toHaveValue('3');expect(sources).toEqual(['bgm_328609','bgm_328609']);expect(fuzzy).toBe(false);expect(commands).toEqual([{command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys:['a'.repeat(64)],confirm:true}]);await page.reload();await expect(page.getByRole('heading',{name:'青春コンプレックス',exact:true})).toBeVisible();expect(sources).toHaveLength(2);
});

test('anime import shows immediate loading, slow-source feedback and opening until navigation',async({page,context})=>{
 await login(context);const id=await create(context,'等待番劇');await page.setViewportSize({width:390,height:844});await page.clock.install();
 const metadata={sourceId:328609,title:'等待番劇',originalTitle:'ぼっち・ざ・ろっく！',aliases:[],airDate:'2022-10-08',format:'TV',episodes:12,summary:'',posterUrl:null};
 await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:true,entries:[metadata,{...metadata,sourceId:1424,title:'另一部番劇'}],message:''}}));
 let releaseImport!:()=>void,releaseRefresh!:()=>void,responded=false;const importGate=new Promise<void>(resolve=>releaseImport=resolve),refreshGate=new Promise<void>(resolve=>releaseRefresh=resolve),requests:unknown[]=[];
 await page.route('**/api/v2/anime',async route=>{if(route.request().method()!=='POST')return route.continue();requests.push(route.request().postDataJSON());await importGate;responded=true;return route.fulfill({json:{id,revision:0,duplicate:false}});});
 await page.route('**/api/v2/me/anime',async route=>{if(responded)await refreshGate;return route.continue();});
 try {
  await page.goto('/anime/new');await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('等待');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  const selected=page.locator('.anime-search-card').filter({has:page.getByRole('heading',{name:'等待番劇',exact:true})}),other=page.locator('.anime-search-card').filter({has:page.getByRole('heading',{name:'另一部番劇',exact:true})});
  await selected.getByRole('button',{name:'確認並加入',exact:true}).click();await expect(selected.getByRole('button',{name:'加入中…',exact:true})).toBeDisabled();await expect(selected.getByRole('button',{name:'加入中…',exact:true})).toHaveAttribute('aria-busy','true');await expect(selected.getByRole('status')).toHaveText('正在取得番劇資料…');await expect(other.getByRole('button',{name:'確認並加入',exact:true})).toBeDisabled();await expect(page.getByRole('searchbox',{name:'番劇名稱',exact:true})).toBeDisabled();await expect(page.getByText('上次操作的結果尚未確認。',{exact:true})).toHaveCount(0);
  await page.clock.fastForward(8001);await expect(selected.getByRole('status')).toContainText('資料來源回應較慢');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  releaseImport();await expect(selected.getByRole('button',{name:'開啟中…',exact:true})).toBeDisabled();await expect(selected.getByRole('status')).toHaveText('已加入，正在開啟詞條…');releaseRefresh();await expect(page).toHaveURL('/anime/'+id);await expect(page.getByRole('heading',{name:'等待番劇',exact:true})).toBeVisible();expect(requests).toEqual([{command:'import',sourceId:328609,confirm:true}]);
 } finally {releaseImport();releaseRefresh();}
});

test('failed anime import stops loading and shows the same operation loading again on retry',async({page,context})=>{
 await login(context);const id=await create(context,'重試番劇');const metadata={sourceId:328609,title:'重試番劇',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12,summary:'',posterUrl:null};
 await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:true,entries:[metadata],message:''}}));
 let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve),keys:string[]=[];
 await page.route('**/api/v2/anime',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);if(keys.length===1)return route.abort();await gate;return route.fulfill({json:{id,revision:0,duplicate:false}});});
 try {
  await page.goto('/anime/new');await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('重試');await page.getByRole('button',{name:'搜尋',exact:true}).click();await page.getByRole('button',{name:'確認並加入',exact:true}).click();await expect(page.getByRole('button',{name:'重試保存',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'加入中…',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'重試保存',exact:true}).click();await expect(page.getByRole('button',{name:'加入中…',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'重試保存',exact:true})).toHaveCount(0);release();await expect(page).toHaveURL('/anime/'+id);expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
 } finally {release();}
});

test('anime catalog sorts by added time, year and shared viewers while keeping unknown years last',async({page,context})=>{
 await login(context);const old=await create(context,'較早番劇','2010-04-07'),newer=await create(context,'較新番劇','2024-04-01');await create(context,'年份未知','');
 async function mark(user:string,entries:{entryId:string;status:string}[]){await login(context,user);const session=await(await context.request.get('/api/v2/session')).json();const headers={Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};for(const entry of entries){const result=await context.request.post('/api/v2/me/anime',{headers:{...headers,'idempotency-key':crypto.randomUUID()},data:{command:'watch',...entry,liking:0,progress:null,revision:0}});expect(result.status(),await result.text()).toBe(200);}const result=await context.request.post('/api/v2/me/anime',{headers:{...headers,'idempotency-key':crypto.randomUUID()},data:{command:'sharing',shared:true,revision:0}});expect(result.status(),await result.text()).toBe(200);}
 await mark('alice',[{entryId:old,status:'completed'}]);await mark('bob',[{entryId:old,status:'paused'},{entryId:newer,status:'watching'}]);await login(context);await page.setViewportSize({width:390,height:844});await page.goto('/anime');
 const titles=page.locator('.anime-card h2'),sort=page.getByRole('combobox',{name:'番劇排序',exact:true});await expectControlValue(sort,'year-new');await expect(titles).toHaveText(['較新番劇','較早番劇','年份未知']);
 await selectControl(sort,'recent');await expect(page).toHaveURL(/sort=recent/);await expect(titles).toHaveText(['年份未知','較新番劇','較早番劇']);await page.reload();await expectControlValue(sort,'recent');await selectControl(sort,'year-new');await expect(titles).toHaveText(['較新番劇','較早番劇','年份未知']);await selectControl(sort,'year-old');await expect(titles).toHaveText(['較早番劇','較新番劇','年份未知']);
 await selectControl(sort,'viewers');await expect(titles).toHaveText(['較早番劇','較新番劇','年份未知']);await expect(page.locator('.anime-card .anime-meta').filter({hasText:'人觀看'})).toHaveText(['2 人觀看','1 人觀看','0 人觀看']);await expect(page.getByText('人數僅計入已分享的正在看、看過與擱置紀錄。',{exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await selectControl(page.getByRole('combobox',{name:'篩選觀看狀態',exact:true}),'completed');await expect(titles).toHaveText(['較早番劇']);await selectControl(page.getByRole('combobox',{name:'篩選觀看狀態',exact:true}),'all');await page.reload();await expectControlValue(page.getByRole('combobox',{name:'番劇排序',exact:true}),'viewers');await expect(titles).toHaveText(['較早番劇','較新番劇','年份未知']);
 await context.clearCookies();await page.reload();await expectControlValue(page.getByRole('combobox',{name:'番劇排序',exact:true}),'year-new');await expect(titles).toHaveText(['較新番劇','較早番劇','年份未知']);await expect(page.locator('.anime-card .anime-meta').filter({hasText:'人觀看'})).toHaveCount(0);
});


test('catalog actions and personal watching and matching use the existing page navigation',async({page,context})=>{
 await login(context);await page.setViewportSize({width:430,height:932});const id=await create(context,'已看番劇');await create(context,'未標記番劇');
 const session=await(await context.request.get('/api/v2/session')).json();const result=await context.request.post('/api/v2/me/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'watch',entryId:id,status:'completed',liking:0,progress:null,revision:0}});expect(result.status(),await result.text()).toBe(200);
 await page.goto('/anime');const add=page.locator('.anime-page > .page-header').getByRole('link',{name:'新增番劇',exact:true});await expect(add).toHaveAttribute('data-variant','secondary');await expect(page.locator('.anime-page > .page-header').getByRole('link',{name:'我的觀看',exact:true})).toHaveAttribute('data-variant','primary');await expect(page.locator('.anime-tabs')).toHaveCount(0);await add.click();await expect(page).toHaveURL(origin+'/anime/new');await page.getByRole('link',{name:'番劇庫',exact:true}).click();
 await page.getByRole('link',{name:'我的觀看',exact:true}).click();await expect(page).toHaveURL(origin+'/me/anime');await expect(page.getByRole('heading',{level:1,name:'我的觀看',exact:true})).toBeVisible();await expect(page.locator('.anime-card h2')).toHaveText(['已看番劇']);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('link',{name:'番劇庫',exact:true}).click();await expect(page).toHaveURL(origin+'/anime');
 await page.goto('/people');await page.getByRole('link',{name:'番劇同好',exact:true}).click();await expect(page).toHaveURL(origin+'/people/anime');await expect(page.getByRole('heading',{level:1,name:'同好',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'番劇同好',exact:true})).toHaveAttribute('aria-current','page');await expect(page.getByRole('checkbox')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('link',{name:'查詢／比較',exact:true}).click();await expect(page).toHaveURL(origin+'/people?tab=search');
 await page.goto('/anime?view=mine&sort=year-old');await expect(page).toHaveURL(origin+'/me/anime?sort=year-old');await expectControlValue(page.getByRole('combobox',{name:'番劇排序',exact:true}),'year-old');await page.goto('/anime/matches');await expect(page).toHaveURL(origin+'/people/anime');
});

test('expanded music roles keep singing marks and can be searched by release or filtered by use',async({page,context})=>{
 await login(context);const id=await create(context);const session=await(await context.request.get('/api/v2/session')).json();
 const write=async(input:object)=>{const response=await context.request.post('/api/v2/anime/'+id,{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:input});expect(response.status(),await response.text()).toBe(200);};
 await write({command:'song',revision:0,title:'角色の歌',artist:'角色（CV：声優）',version:'',role:'character',sequence:1,note:'角色專輯 Vol.1'});
 await write({command:'song',revision:1,title:'劇伴',artist:'作曲家',version:'',role:'soundtrack',sequence:1,note:'OST Vol.2'});
 await page.setViewportSize({width:430,height:932});await page.goto('/anime/'+id);
 await expect(page.getByRole('heading',{name:'角色の歌',exact:true})).toBeVisible();await selectControl(page.getByRole('combobox',{name:'曲目用途',exact:true}),'soundtrack');
 await expect(page.getByRole('heading',{name:'劇伴',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'角色の歌',exact:true})).toHaveCount(0);
 await selectControl(page.getByRole('combobox',{name:'曲目用途',exact:true}),'all');await page.getByRole('searchbox',{name:'篩選關聯音樂',exact:true}).fill('Vol.1');
 const song=page.locator('.anime-song').filter({has:page.getByRole('heading',{name:'角色の歌',exact:true})});await song.getByRole('button',{name:'會唱',exact:true}).click();await expect(song.getByRole('button',{name:'會唱',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('heading',{name:'劇伴',exact:true})).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.reload();await expect(page.locator('.anime-song').filter({has:page.getByRole('heading',{name:'角色の歌',exact:true})}).getByRole('button',{name:'會唱',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('music lookup is hidden for other members and stays idle for administrators until clicked',async({page,context})=>{
 await login(context);const id=await create(context,'檢索權限');
 await page.route('**/api/v2/anime/'+id,async route=>{const response=await route.fetch();const body=await response.json();return route.fulfill({json:{...body,entry:{...body.entry,sourceId:328609}}});});
 let requests=0;await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{requests++;return route.fulfill({json:{available:true,candidate:{sourceId:'bgm_328609',title:'作品',originalTitle:'',year:2022,format:'TV'},songs:[],message:''}});});
 await login(context,'bob');await page.goto('/anime/'+id);await expect(page.getByRole('heading',{name:'檢索權限',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'檢索關聯音樂',exact:true})).toHaveCount(0);expect(requests).toBe(0);
 await login(context,'registration-admin');await page.reload();await expect(page.getByRole('button',{name:'檢索關聯音樂',exact:true})).toBeVisible();expect(requests).toBe(0);await page.getByRole('button',{name:'檢索關聯音樂',exact:true}).click();await expect(page.getByText('這部番劇的資料來源沒有收錄可確認的曲目，可手動補充歌曲。',{exact:true})).toBeVisible();expect(requests).toBe(1);
});

test('selected music is a durable draft and uncertain imports retry the exact selected keys',async({page,context})=>{
 await login(context);const id=await create(context,'勾選原稿');await page.setViewportSize({width:430,height:932});let searches=0,imported=false;const keys:string[]=[],bodies:unknown[]=[];
 await page.route('**/api/v2/anime/'+id,async route=>{
  if(route.request().method()==='POST'){keys.push(route.request().headers()['idempotency-key']!);bodies.push(route.request().postDataJSON());imported=true;if(keys.length===1)return route.abort();return route.fulfill({json:{id,revision:1,duplicate:false,sourceComplete:true}});}
  const response=await route.fetch();const body=await response.json();return route.fulfill({json:{...body,entry:{...body.entry,sourceId:328609,revision:imported?1:0},songs:imported?[{id:'s_character',title:'選ぶ歌',artist:'聲優',version:'',role:'character',sequence:1,note:'',sourceUrl:'https://bgm.tv/subject/328609',musicEntryId:null}]:[]}});
 });
 await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{searches++;return route.fulfill({json:{available:true,candidate:{sourceId:'bgm_328609',title:'作品',originalTitle:'',year:2022,format:'TV'},songs:[{title:'選ぶ歌',artist:'聲優',version:'',role:'character',sequence:1,note:'角色專輯',selectionKey:'b'.repeat(64)}],message:''}});});
 await page.goto('/anime/'+id);await page.getByRole('button',{name:'檢索關聯音樂',exact:true}).click();await page.getByRole('button',{name:'角色曲 · 1',exact:true}).click();await page.getByRole('checkbox',{name:'選ぶ歌 · 聲優',exact:true}).check();
 await page.getByRole('link',{name:'番劇庫',exact:true}).click();await page.getByRole('button',{name:'保留原稿並離開',exact:true}).click();await page.goto('/anime/'+id);await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await expect(page.getByRole('button',{name:'檢索關聯音樂',exact:true})).toBeVisible();expect(searches).toBe(1);
 await page.getByRole('button',{name:'檢索關聯音樂',exact:true}).click();await page.getByRole('button',{name:'角色曲 · 1',exact:true}).click();await expect(page.getByRole('checkbox',{name:'選ぶ歌 · 聲優',exact:true})).toBeChecked();await page.getByRole('button',{name:'加入勾選歌曲（1）',exact:true}).click();await expect(page.getByRole('button',{name:'重試保存',exact:true})).toBeVisible();await page.getByRole('button',{name:'重試保存',exact:true}).click();
 await expect(page.getByRole('heading',{name:'選ぶ歌',exact:true})).toBeVisible();expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(bodies[0]).toEqual(bodies[1]);expect(bodies[0]).toEqual({command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys:['b'.repeat(64)],confirm:true});expect(searches).toBe(2);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('new public anime automatically looks up music once but never imports unchecked songs',async({page,context})=>{
 await login(context);const id=await create(context,'新增檢索番劇');const metadata={sourceId:328609,title:'新增檢索番劇',originalTitle:'ぼっち・ざ・ろっく！',aliases:[],airDate:'2022-10-08',format:'TV',episodes:12,summary:'',posterUrl:null};
 await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:true,entries:[metadata],message:''}}));
 await page.route('**/api/v2/anime',route=>route.request().method()==='POST'?route.fulfill({json:{id,revision:0,duplicate:false}}):route.continue());
 let imports=0;await page.route('**/api/v2/anime/'+id,async route=>{if(route.request().method()==='POST')imports++;const response=await route.fetch();const body=await response.json();return route.fulfill({json:{...body,entry:{...body.entry,sourceId:328609}}});});
 let lookups=0;await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{lookups++;return route.fulfill({json:{available:true,candidate:{sourceId:'bgm_328609',title:'作品',originalTitle:'',year:2022,format:'TV'},songs:[{title:'自動找到的曲目',artist:'歌手',version:'',role:'OP',sequence:1,note:'',selectionKey:'a'.repeat(64)}],message:''}});});
 await page.goto('/anime/new');await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('新增檢索');await page.getByRole('button',{name:'搜尋',exact:true}).click();await page.getByRole('button',{name:'確認並加入',exact:true}).click();
 await expect(page).toHaveURL(origin+'/anime/'+id);await expect(page.getByRole('button',{name:'加入勾選歌曲（0）',exact:true})).toBeDisabled();await expect(page.getByRole('checkbox',{name:'自動找到的曲目 · 歌手',exact:true})).not.toBeChecked();expect(lookups).toBe(1);expect(imports).toBe(0);expect(await page.evaluate(()=>history.state.usr)).toBeNull();
 await page.reload();await expect(page.getByRole('button',{name:'檢索關聯音樂',exact:true})).toBeVisible();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));expect(lookups).toBe(1);await expect(page.getByRole('button',{name:'加入勾選歌曲（0）',exact:true})).toHaveCount(0);
 await page.getByRole('link',{name:'番劇庫',exact:true}).click();await page.goBack();await expect(page.getByRole('heading',{name:'新增檢索番劇',exact:true})).toBeVisible();expect(lookups).toBe(1);
 // Cached detail renders before its background request finishes. Drain the
 // fixture handlers before context teardown disposes route.fetch responses.
 await page.unrouteAll({behavior:'wait'});
});

test('duplicate imports do not automatically look up existing anime music',async({page,context})=>{
 await login(context);const id=await create(context,'重複番劇');const metadata={sourceId:328609,title:'重複番劇',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12,summary:'',posterUrl:null};
 await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:true,entries:[metadata],message:''}}));await page.route('**/api/v2/anime',route=>route.request().method()==='POST'?route.fulfill({json:{id,revision:0,duplicate:true}}):route.continue());
 await page.route('**/api/v2/anime/'+id,async route=>{const response=await route.fetch();const body=await response.json();return route.fulfill({json:{...body,entry:{...body.entry,sourceId:328609}}});});let lookups=0;await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{lookups++;return route.abort();});
 await page.goto('/anime/new');await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('重複');await page.getByRole('button',{name:'搜尋',exact:true}).click();await page.getByRole('button',{name:'確認並加入',exact:true}).click();await expect(page).toHaveURL(origin+'/anime/'+id);await expect(page.getByRole('button',{name:'檢索關聯音樂',exact:true})).toBeVisible();expect(lookups).toBe(0);
});

test('failed automatic lookup on creation waits for a manual retry',async({page,context})=>{
 await login(context);const id=await create(context,'新增歌曲失敗');const metadata={sourceId:328609,title:'新增歌曲失敗',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12,summary:'',posterUrl:null};
 await page.route('**/api/v2/anime/search?*',route=>route.fulfill({json:{available:true,entries:[metadata],message:''}}));await page.route('**/api/v2/anime',route=>route.request().method()==='POST'?route.fulfill({json:{id,revision:0,duplicate:false}}):route.continue());await page.route('**/api/v2/anime/'+id,async route=>{const response=await route.fetch();const body=await response.json();return route.fulfill({json:{...body,entry:{...body.entry,sourceId:328609}}});});let lookups=0;await page.route('**/api/v2/anime/'+id+'/theme-preview?*',route=>{lookups++;return route.fulfill({json:{available:false,candidate:null,songs:[],message:'歌曲來源暫時不可用。'}});});
 await page.goto('/anime/new');await page.getByRole('searchbox',{name:'番劇名稱',exact:true}).fill('新增');await page.getByRole('button',{name:'搜尋',exact:true}).click();await page.getByRole('button',{name:'確認並加入',exact:true}).click();await expect(page.getByRole('button',{name:'重試取得歌曲',exact:true})).toBeVisible();expect(lookups).toBe(1);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));expect(lookups).toBe(1);await page.getByRole('button',{name:'重試取得歌曲',exact:true}).click();await expect.poll(()=>lookups).toBe(2);
});
