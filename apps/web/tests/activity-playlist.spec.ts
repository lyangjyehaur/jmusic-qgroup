import { test,expect } from './fixtures';
test.use({ karaokeActivity: true });
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
test.use({rosterExamples:true});

test('organizer adds manual songs, participants reply, and the playlist can be locked',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'啟用歌單',exact:true}).click();
  await page.getByRole('button',{name:'新增歌曲',exact:true}).click();await page.getByRole('button',{name:'找不到歌曲？自訂輸入',exact:true}).click();
  await page.getByRole('textbox',{name:'歌名',exact:true}).fill('夜に駆ける');await page.getByRole('textbox',{name:'歌手',exact:true}).fill('YOASOBI');
  await page.getByRole('button',{name:'加入歌單',exact:true}).click();await expect(page.getByRole('heading',{name:'夜に駆ける',exact:true})).toBeVisible();
  await page.getByRole('radio',{name:'會唱',exact:true}).click();await expect(page.getByRole('radio',{name:'會唱',exact:true})).toBeChecked();await expect(page.locator('.playlist-summary')).toContainText('1 人會唱');
  await page.getByRole('button',{name:'想唱 夜に駆ける',exact:true}).click();await expect(page.locator('.playlist-summary')).toContainText('1 人想唱');
  await page.getByRole('button',{name:'歌單設定',exact:true}).click();await page.getByRole('button',{name:'鎖定歌單',exact:true}).click();await expect(page.getByRole('button',{name:'新增歌曲',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'想唱 夜に駆ける',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'歌單設定',exact:true}).click();await page.getByRole('button',{name:'解鎖歌單',exact:true}).click();await expect(page.getByRole('button',{name:'新增歌曲',exact:true})).toBeEnabled();
});

test('mobile member submits a candidate and organizer adopts it without horizontal overflow',async({page,context})=>{
  await page.setViewportSize({width:390,height:844});
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  let viewer=await(await context.request.get('/api/v2/session')).json();
  expect((await context.request.post('/api/v2/activities/listen/playlist',{headers:{Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()},data:{command:'settings',revision:0,enabled:true,locked:false}})).ok()).toBe(true);
  await context.addCookies([{name:'kanban_session',value:'fixture-bob',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'投稿歌曲',exact:true}).click();await page.getByRole('button',{name:'找不到歌曲？自訂輸入',exact:true}).click();
  await page.getByRole('textbox',{name:'歌名',exact:true}).fill('千本桜');await page.getByRole('textbox',{name:'歌手',exact:true}).fill('黒うさP');
  await page.getByRole('button',{name:'送出投稿',exact:true}).click();await expect(page.locator('.playlist-proposals')).toContainText('千本桜');await expect(page.getByRole('button',{name:'採納',exact:true})).toHaveCount(0);
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);await page.reload();await page.getByRole('tab',{name:/候選投稿/}).click();
  await page.getByRole('button',{name:'採納',exact:true}).click();await expect(page.locator('.playlist-proposals')).not.toContainText('千本桜');await page.getByRole('tab',{name:'我的回覆',exact:true}).click();await expect(page.getByRole('heading',{name:'千本桜',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('lost save response survives reload and replays the original request once',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'啟用歌單',exact:true}).click();
  await page.getByRole('button',{name:'新增歌曲',exact:true}).click();await page.getByRole('button',{name:'找不到歌曲？自訂輸入',exact:true}).click();await page.getByRole('textbox',{name:'歌名',exact:true}).fill('斷線測試歌曲');
  let original='';let complete!:()=>void;const dropped=new Promise<void>(resolve=>{complete=resolve;});await page.route('**/api/v2/activities/listen/playlist',async route=>{
    if(route.request().method()==='POST'&&route.request().postDataJSON().command==='add'){original=route.request().headers()['idempotency-key']??'';await route.fetch();await route.abort('connectionfailed');complete();}else await route.continue();
  });
  await page.getByRole('button',{name:'加入歌單',exact:true}).click();await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeVisible();expect(original).not.toBe('');await dropped;await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeEnabled();
  await page.unroute('**/api/v2/activities/listen/playlist');await page.reload();await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeVisible();
  let replay='';page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/playlist'))replay=request.headers()['idempotency-key']??'';});
  await page.getByRole('button',{name:'核對／重試原操作',exact:true}).click();await expect(page.getByRole('heading',{name:'斷線測試歌曲',exact:true})).toHaveCount(1);expect(replay).toBe(original);
  const viewer=await(await context.request.get('/api/v2/session')).json(),result=await(await context.request.get('/api/v2/activities/listen/playlist',{headers:{'X-Account-Scope':viewer.scope}})).json();expect(result.songs).toHaveLength(1);
});

test('search adds directly with covers and quick replies, stats and row maintenance stay consistent',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'啟用歌單',exact:true}).click();
  const eventContext=page.getByRole('button',{name:'活動資訊與報名',exact:true});
  await expect(eventContext).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('.playlist-event-context .event-facts')).toHaveCount(1);
  await expect(page.locator('.playlist-event-context .event-facts')).not.toBeVisible();
  await eventContext.focus();await eventContext.press('Enter');await expect(eventContext).toHaveAttribute('aria-expanded','true');await expect(page.locator('.event-facts')).toBeVisible();
  await eventContext.press('Space');await expect(eventContext).toHaveAttribute('aria-expanded','false');await expect(page.locator('.playlist-event-context .event-facts')).not.toBeVisible();
  await page.route('https://is1-ssl.mzstatic.com/**',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')}));
  await page.route('**/playlist/artwork',route=>route.fulfill({json:{songs:[{sourceId:'42',artworkUrl:'https://is1-ssl.mzstatic.com/image/test-cover.png'}]}}));
  await page.route('**/playlist/search?*',route=>route.fulfill({json:{available:true,message:'',songs:[{title:'検索結果',artist:'テスト歌手',version:'',sourceId:'42',durationMs:190000,artworkUrl:'https://is1-ssl.mzstatic.com/image/test-cover.png'}]}}));
  await page.getByRole('button',{name:'新增歌曲',exact:true}).click();expect(await page.getByRole('dialog').evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');await page.getByRole('textbox',{name:'歌名或歌手',exact:true}).fill('テスト');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  await expect(page.locator('.playlist-search-results .playlist-cover img')).toHaveAttribute('src','https://is1-ssl.mzstatic.com/image/test-cover.png');
  await expect(page.getByRole('textbox',{name:'歌名',exact:true})).toHaveCount(0);
  const pick=page.getByRole('button',{name:'加入 検索結果 · テスト歌手',exact:true});
  await page.setViewportSize({width:320,height:844});await expect(pick).toHaveAttribute('type','button');expect((await pick.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await pick.evaluate(el=>{const cover=el.querySelector('.playlist-cover')!.getBoundingClientRect(),info=el.querySelector('.playlist-search-info')!.getBoundingClientRect(),action=el.querySelector('.playlist-search-action')!.getBoundingClientRect();return cover.right<=info.left&&info.right<=action.left&&info.width>0;})).toBe(true);
  await pick.focus();await pick.press('Space');await expect(page.getByRole('button',{name:'已加入 検索結果 · テスト歌手',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'關閉歌曲編輯',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.playlist-song .playlist-cover img')).toHaveAttribute('src','https://is1-ssl.mzstatic.com/image/test-cover.png');
  const row=page.locator('.playlist-song').filter({has:page.getByRole('heading',{name:'検索結果',exact:true})});
  await row.getByRole('radio',{name:'部分',exact:true}).click();await expect(row.getByRole('radio',{name:'部分',exact:true})).toBeChecked();await expect(page.locator('.playlist-progress')).toContainText('已填 1 / 1');
  await row.getByRole('button',{name:'想唱 検索結果',exact:true}).click();await expect(row.getByRole('button',{name:'想唱 検索結果',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('tab',{name:'回覆統計',exact:true}).click();await expect(row.locator('.playlist-stat-values')).toContainText('部分1');
  await row.getByRole('button',{name:'查看 検索結果 的回覆',exact:true}).click();await expect(row.locator('.playlist-person-list')).toContainText('小青');
  await row.getByRole('button',{name:'管理 検索結果',exact:true}).click();await page.getByRole('button',{name:'修正資料',exact:true}).click();await page.getByRole('textbox',{name:'歌名',exact:true}).fill('検索結果・修正');await page.getByRole('button',{name:'儲存修正',exact:true}).click();
  await page.getByRole('tab',{name:'我的回覆',exact:true}).click();await expect(page.getByRole('radio',{name:'部分',exact:true})).toBeChecked();await expect(page.getByRole('button',{name:'想唱 検索結果・修正',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('radio',{name:'未填',exact:true}).click();await expect(page.getByRole('radio',{name:'未填',exact:true})).toBeChecked();await expect(page.locator('.playlist-progress')).toContainText('已填 0 / 1');
  for(const width of [360,390,768,1280]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});

test('direct selection submits a candidate, keeps a manual draft and falls back when covers fail',async({page,context})=>{
  await page.setViewportSize({width:360,height:800});
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  const viewer=await(await context.request.get('/api/v2/session')).json();
  await context.request.post('/api/v2/activities/listen/playlist',{headers:{Origin:origin,'X-Account-Scope':viewer.scope,'X-CSRF-Token':viewer.csrf,'Idempotency-Key':crypto.randomUUID()},data:{command:'settings',revision:0,enabled:true,locked:false}});
  await context.addCookies([{name:'kanban_session',value:'fixture-bob',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.route('**/playlist/search?*',route=>route.fulfill({json:{available:true,message:'',songs:[{title:'API 投稿',artist:'歌手',version:'',sourceId:'43',durationMs:180000,artworkUrl:'https://is1-ssl.mzstatic.com/image/missing.jpg'}]}}));
  await page.route('**/playlist/artwork',route=>route.fulfill({json:{songs:[{sourceId:'43',artworkUrl:null}]}}));
  await page.route('https://is1-ssl.mzstatic.com/**',route=>route.abort());
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'投稿歌曲',exact:true}).click();
  await page.getByRole('button',{name:'找不到歌曲？自訂輸入',exact:true}).click();await page.getByRole('textbox',{name:'歌名',exact:true}).fill('未完成自訂草稿');
  await page.getByRole('button',{name:'返回搜尋',exact:true}).click();await page.getByRole('textbox',{name:'歌名或歌手',exact:true}).fill('歌曲');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  await expect(page.locator('.playlist-search-results .playlist-cover svg')).toBeVisible();
  await page.getByRole('button',{name:'投稿 API 投稿 · 歌手',exact:true}).click();await expect(page.getByRole('button',{name:'已投稿 API 投稿 · 歌手',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'採納',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'關閉歌曲編輯',exact:true}).click();await expect(page.locator('.playlist-proposals')).toContainText('API 投稿');
  await page.getByRole('button',{name:'繼續草稿',exact:true}).click();await expect(page.getByRole('textbox',{name:'歌名',exact:true})).toHaveValue('未完成自訂草稿');
  await page.getByRole('button',{name:'關閉歌曲編輯',exact:true}).click();await page.reload();await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await page.getByRole('button',{name:'繼續草稿',exact:true}).click();await expect(page.getByRole('textbox',{name:'歌名',exact:true})).toHaveValue('未完成自訂草稿');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('a direct API selection with a lost response retries the same UUID after reload',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.route('**/playlist/search?*',route=>route.fulfill({json:{available:true,message:'',songs:[{title:'API 斷線',artist:'歌手',version:'',sourceId:'44',durationMs:null,artworkUrl:null}]}}));
  await page.route('**/playlist/artwork',route=>route.fulfill({json:{songs:[{sourceId:'44',artworkUrl:null}]}}));
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'啟用歌單',exact:true}).click();await page.getByRole('button',{name:'新增歌曲',exact:true}).click();
  await page.getByRole('textbox',{name:'歌名或歌手',exact:true}).fill('歌曲');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  let original='',originalBody:unknown;await page.route('**/api/v2/activities/listen/playlist',async route=>{
    if(route.request().method()==='POST'&&route.request().postDataJSON().command==='add'){original=route.request().headers()['idempotency-key']??'';originalBody=route.request().postDataJSON();await route.fetch();await route.abort('connectionfailed');}else await route.continue();
  });
  await page.getByRole('button',{name:'加入 API 斷線 · 歌手',exact:true}).click();await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeEnabled();
  expect(originalBody).toEqual({command:'add',revision:1,song:{title:'API 斷線',artist:'歌手',version:'',sourceId:'44',durationMs:null}});
  await page.unroute('**/api/v2/activities/listen/playlist');await page.reload();let replay='';page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/playlist'))replay=request.headers()['idempotency-key']??'';});
  await page.getByRole('button',{name:'核對／重試原操作',exact:true}).click();await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toHaveCount(0);
  expect(replay).toBe(original);expect(original).not.toBe('');await expect(page.getByRole('heading',{name:'API 斷線',exact:true})).toHaveCount(1);
});
