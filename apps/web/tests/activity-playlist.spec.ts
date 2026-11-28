import { test,expect } from './fixtures';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
test.use({rosterExamples:true});

test('organizer adds manual songs, participants reply, and the playlist can be locked',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'啟用歌單',exact:true}).click();
  await page.getByRole('button',{name:'新增歌曲',exact:true}).click();await page.getByRole('tab',{name:'手動輸入',exact:true}).click();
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
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'投稿歌曲',exact:true}).click();await page.getByRole('tab',{name:'手動輸入',exact:true}).click();
  await page.getByRole('textbox',{name:'歌名',exact:true}).fill('千本桜');await page.getByRole('textbox',{name:'歌手',exact:true}).fill('黒うさP');
  await page.getByRole('button',{name:'送出投稿',exact:true}).click();await expect(page.locator('.playlist-proposals')).toContainText('千本桜');await expect(page.getByRole('button',{name:'採納',exact:true})).toHaveCount(0);
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);await page.reload();await page.getByRole('tab',{name:/候選投稿/}).click();
  await page.getByRole('button',{name:'採納',exact:true}).click();await expect(page.locator('.playlist-proposals')).not.toContainText('千本桜');await page.getByRole('tab',{name:'我的回覆',exact:true}).click();await expect(page.getByRole('heading',{name:'千本桜',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('lost save response survives reload and replays the original request once',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'啟用歌單',exact:true}).click();
  await page.getByRole('button',{name:'新增歌曲',exact:true}).click();await page.getByRole('tab',{name:'手動輸入',exact:true}).click();await page.getByRole('textbox',{name:'歌名',exact:true}).fill('斷線測試歌曲');
  let original='';let complete!:()=>void;const dropped=new Promise<void>(resolve=>{complete=resolve;});await page.route('**/api/v2/activities/listen/playlist',async route=>{
    if(route.request().method()==='POST'&&route.request().postDataJSON().command==='add'){original=route.request().headers()['idempotency-key']??'';await route.fetch();await route.abort('connectionfailed');complete();}else await route.continue();
  });
  await page.getByRole('button',{name:'加入歌單',exact:true}).click();await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeVisible();expect(original).not.toBe('');await dropped;await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeEnabled();
  await page.unroute('**/api/v2/activities/listen/playlist');await page.reload();await expect(page.getByRole('button',{name:'核對／重試原操作',exact:true})).toBeVisible();
  let replay='';page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/playlist'))replay=request.headers()['idempotency-key']??'';});
  await page.getByRole('button',{name:'核對／重試原操作',exact:true}).click();await expect(page.getByRole('heading',{name:'斷線測試歌曲',exact:true})).toHaveCount(1);expect(replay).toBe(original);
  const viewer=await(await context.request.get('/api/v2/session')).json(),result=await(await context.request.get('/api/v2/activities/listen/playlist',{headers:{'X-Account-Scope':viewer.scope}})).json();expect(result.songs).toHaveLength(1);
});

test('search selection keeps a closed draft and quick replies, stats and row maintenance stay consistent',async({page,context})=>{
  await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/activities/listen?view=songs');await page.getByRole('button',{name:'啟用歌單',exact:true}).click();
  await expect(page.locator('.playlist-event-context')).not.toHaveAttribute('open','');
  await page.getByText('活動資訊與報名',{exact:true}).click();await expect(page.locator('.event-facts')).toBeVisible();await page.getByText('活動資訊與報名',{exact:true}).click();
  await page.route('**/playlist/search?*',route=>route.fulfill({json:{available:true,message:'',songs:[{title:'検索結果',artist:'テスト歌手',version:'',sourceId:'42',durationMs:190000}]}}));
  await page.getByRole('button',{name:'新增歌曲',exact:true}).click();expect(await page.getByRole('dialog').evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');await page.getByRole('textbox',{name:'歌名或歌手',exact:true}).fill('テスト');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  await page.getByRole('button',{name:'選用',exact:true}).click();await expect(page.getByRole('textbox',{name:'歌名',exact:true})).toHaveValue('検索結果');
  await page.getByRole('button',{name:'關閉歌曲編輯',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'繼續草稿',exact:true}).click();await expect(page.getByRole('textbox',{name:'歌名',exact:true})).toHaveValue('検索結果');await page.getByRole('button',{name:'加入歌單',exact:true}).click();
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
