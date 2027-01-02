import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
test.use({karaokeActivity:true,rosterExamples:true});
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const level=(page:Page,title:string,text:string)=>page.getByRole('group',{name:'填寫 '+title+' 的會唱程度',exact:true}).getByRole('button',{name:text,exact:true});
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const v=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':v.scope,'X-CSRF-Token':v.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function enable(context:BrowserContext){expect((await context.request.post('/api/v2/activities/listen/playlist',{headers:await headers(context),data:{command:'settings',revision:0,enabled:true,locked:false}})).status()).toBe(200);}
async function add(page:Page,title:string){await button(page,'新增歌曲').click();await button(page,'找不到歌曲？自訂輸入').click();await page.getByLabel('歌名',{exact:true}).fill(title);await button(page,'加入歌單').click();await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();}

test('activity stays primary and secondary views retain the URL, keyboard navigation and browser history',async({page,context})=>{
  const reads:string[]=[];page.on('request',r=>{if(/\/rooms\/overview|\/playlist$/.test(r.url()))reads.push(r.url());});
  await page.goto('/beta/activities/listen?q=music');await expect(page.getByRole('heading',{name:'週末一起聽日系音樂',exact:true})).toBeVisible();expect(reads).toEqual([]);
  // Confirmed members load both personal shortcuts on the overview.
  await login(context);await page.reload();
  await expect.poll(()=>reads.map(url=>new URL(url).pathname).sort()).toEqual(['/api/v2/activities/listen/playlist','/api/v2/activities/listen/rooms/overview']);
  await page.getByRole('tab',{name:'分房',exact:true}).click();await expect(page).toHaveURL('/beta/activities/listen?q=music&view=rooms');await expect(page.getByText('尚未安排包間。',{exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'分房',exact:true}).press('ArrowRight');await expect(page.getByRole('tab',{name:'歌單',exact:true})).toBeFocused();await page.getByRole('tab',{name:'歌單',exact:true}).press('Enter');await expect(page).toHaveURL('/beta/activities/listen?q=music&view=songs');
  await page.goBack();await expect(page).toHaveURL('/beta/activities/listen?q=music&view=rooms');await page.reload();await expect(page.getByRole('tab',{name:'分房',exact:true})).toHaveAttribute('aria-selected','true');
});

test('organizer assigns each person once and saves the existing plan from a Beta dialog',async({page,context})=>{
  await login(context);await page.setViewportSize({width:390,height:720});await page.goto('/beta/activities/listen?view=rooms');await button(page,'分配包間').click();
  const dialog=page.getByRole('dialog',{name:'分配包間',exact:true});await expect(dialog).toBeVisible();
  await button(page,'新增包間').click();await page.getByLabel('包間 1 名稱',{exact:true}).fill('一房');await page.getByRole('combobox',{name:'包間 1 付款人',exact:true}).click();await page.getByRole('option').filter({hasText:'小青'}).first().click();
  const names=await dialog.getByRole('group',{name:/的包間$/}).evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
  expect(names.length).toBeGreaterThan(0);
  await dialog.getByRole('group',{name:names[0]!,exact:true}).getByRole('button',{name:'一房',exact:true}).click();
  await button(page,'新增包間').click();await page.getByLabel('包間 2 名稱',{exact:true}).fill('二房');await page.getByRole('combobox',{name:'包間 2 付款人',exact:true}).click();await page.getByRole('option').filter({hasText:'小青'}).first().click();
  await dialog.getByRole('group',{name:names[0]!,exact:true}).getByRole('button',{name:'二房',exact:true}).click();
  await page.getByRole('checkbox',{name:'已核對包間人員與付款人，確認保存。',exact:true}).check();await button(page,'保存預分包間').click();await expect(page.getByText('已保存。',{exact:true})).toBeVisible();
  const saved=await(await context.request.get('/api/v2/activities/listen/rooms',{headers:await headers(context)})).json();expect(saved.rooms[0].person_ids).toEqual([]);expect(saved.rooms[1].person_ids).toHaveLength(1);
  await button(page,'關閉包間安排').click();await expect(button(page,'分配包間')).toBeFocused();await expect(page.getByRole('heading',{name:'二房 · 1 人',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await button(page,'更多包間操作').click();await button(page,'預分歷史').click();
  const history=page.getByRole('dialog',{name:'預分歷史'});
  await history.getByRole('button',{name:/預分第 .* 版 · 2 間/}).first().click();
  await expect(history.getByRole('region',{name:'歷史包間安排'})).toContainText('二房');
  await button(page,'返回版本列表').click();await button(page,'關閉預分歷史').click();
  await expect(page).toHaveURL(/beta\/activities\/listen\?view=rooms/);
});

test('room draft survives closing and a lost save retries exactly the original operation',async({page,context})=>{
  await login(context);await page.goto('/beta/activities/listen?view=rooms');await button(page,'分配包間').click();await button(page,'新增包間').click();await page.getByLabel('包間 1 名稱',{exact:true}).fill('保留房');await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page,'分配包間').click();await button(page,'恢復本機原稿').click();await expect(page.getByLabel('包間 1 名稱',{exact:true})).toHaveValue('保留房');
  await page.getByRole('combobox',{name:'包間 1 付款人',exact:true}).click();await page.getByRole('option').filter({hasText:'小青'}).first().click();
  const keys:string[]=[];await page.route('**/activities/listen/rooms',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);const response=await route.fetch();await route.fulfill(keys.length===1?{response,body:'{'}:{response});});
  await page.getByRole('checkbox',{name:'已核對包間人員與付款人，確認保存。',exact:true}).check();await button(page,'保存預分包間').click();await expect(button(page,'重試保存包廂')).toBeVisible();await button(page,'重試保存包廂').click();await expect(page.getByText('已保存。',{exact:true})).toBeVisible();expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
});

test('mobile song replies, import controls and settings use Beta and keep focus',async({page,context})=>{
  await login(context);await enable(context);await page.setViewportSize({width:320,height:720});await page.goto('/beta/activities/listen?view=songs');
  await button(page,'新增歌曲').click();await expect(page.getByRole('dialog')).toHaveClass('beta-dialog');await page.keyboard.press('Escape');await expect(button(page,'新增歌曲')).toBeFocused();
  await add(page,'夜に駆ける');
  await page.setViewportSize({width:320,height:640});
  await page.evaluate(()=>window.scrollTo(0,0));
  await expect(level(page,'夜に駆ける','會唱')).toBeInViewport({ratio:1});
  await level(page,'夜に駆ける','會唱').click();await expect(level(page,'夜に駆ける','會唱')).toHaveAttribute('aria-pressed','true');await expect(page.locator('.beta-song-summary')).toContainText('1 人會唱');
  await button(page,'想唱 夜に駆ける').click();await expect(button(page,'想唱 夜に駆ける')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('group',{name:'篩選歌曲',exact:true}).getByRole('button',{name:'想唱',exact:true}).click();await expect(page.getByRole('heading',{name:'夜に駆ける',exact:true})).toBeVisible();
  await button(page,'更多歌單操作').click();await button(page,'匯入歌單').click();await expect(page.getByRole('dialog',{name:'匯入歌單',exact:true})).toHaveClass('beta-dialog');await page.keyboard.press('Escape');await expect(button(page,'更多歌單操作')).toBeFocused();
  await button(page,'更多歌單操作').click();await button(page,'歌單設定').click();await button(page,'鎖定歌單').click();await expect(button(page,'新增歌曲')).toBeDisabled();await expect(level(page,'夜に駆ける','會唱')).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('song custom draft and original idempotency key survive reload on the Beta URL',async({page,context})=>{
  await login(context);await enable(context);await page.goto('/beta/activities/listen?view=songs');await button(page,'新增歌曲').click();await button(page,'找不到歌曲？自訂輸入').click();await page.getByLabel('歌名',{exact:true}).fill('原請求歌曲');
  const keys:string[]=[];await page.route('**/activities/listen/playlist',async route=>{if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']!);const response=await route.fetch();await route.fulfill(keys.length===1?{response,body:'{'}:{response});});
  await button(page,'加入歌單').click();await expect(button(page,'重試保存')).toBeVisible();page.on('dialog',d=>void d.accept());await page.reload();await button(page,'重試保存').click();
  // The committed song may already be visible on reload. Wait for the
  // explicit retry to resolve before closing its intercepted request.
  await expect(button(page,'重試保存')).toHaveCount(0);
  await page.unrouteAll({behavior:'wait'});
  await expect(page.getByRole('heading',{name:'原請求歌曲',exact:true})).toHaveCount(1);expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
});

test('a member proposes and the organizer adopts while visitors only see selected songs',async({page,context})=>{
  await login(context);await enable(context);await login(context,'bob');await page.goto('/beta/activities/listen?view=songs');await button(page,'投稿歌曲').click();await button(page,'找不到歌曲？自訂輸入').click();await page.getByLabel('歌名',{exact:true}).fill('候選歌曲');await button(page,'送出投稿').click();await expect(page.getByRole('region',{name:'候選投稿',exact:true})).toContainText('候選歌曲');await expect(button(page,'採納')).toHaveCount(0);
  await login(context);await page.reload();await page.getByRole('tab',{name:/候選投稿/}).click();await button(page,'採納').click();await page.getByRole('tab',{name:'歌曲',exact:true}).click();await expect(page.getByRole('heading',{name:'候選歌曲',exact:true})).toBeVisible();
  await context.clearCookies();await page.reload();await expect(button(page,'新增歌曲')).toHaveCount(0);await expect(page.getByRole('radio')).toHaveCount(0);await expect(page.getByRole('region',{name:'活動歌單',exact:true}).getByRole('link',{name:'登入',exact:true})).toHaveAttribute('href',/returnTo=.*beta/);
});

test('room and playlist failures retry in place and invited activities stay private',async({page,context})=>{
  await login(context);let fail=true;await page.route('**/activities/listen/rooms/overview',route=>fail?route.fulfill({status:503,json:{code:'TEMPORARY',message:'分房暫時無法讀取'}}):route.continue());
  await page.goto('/beta/activities/listen?view=rooms');await expect(page.getByRole('alert')).toHaveText('分房暫時無法讀取');fail=false;await button(page,'重新讀取').click();await expect(page.getByText('尚未安排包間。',{exact:true})).toBeVisible();
  await context.clearCookies();await page.goto('/beta/activities/invite?view=songs');await expect(page.getByRole('alert')).toContainText('找不到活動或尚未公開');await expect(page.getByRole('region',{name:'活動歌單',exact:true})).toHaveCount(0);
});

test('a failed room editor read can close and reopen without trapping focus',async({page,context})=>{
  await login(context);let fail=true;await page.route('**/activities/listen/rooms',route=>fail?route.fulfill({status:503,json:{code:'TEMPORARY',message:'包間編輯暫時無法讀取'}}):route.continue());
  await page.goto('/beta/activities/listen?view=rooms');await button(page,'分配包間').click();await expect(page.getByRole('alert')).toHaveText('包間編輯暫時無法讀取');
  await expect(button(page,'關閉包間安排')).toBeEnabled();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(button(page,'分配包間')).toBeFocused();
  fail=false;await button(page,'分配包間').click();await expect(button(page,'新增包間')).toBeVisible();await expect(button(page,'關閉包間安排')).toBeEnabled();
});

test('the labelled list button returns through workspace tabs to the original hosted card',async({page,context})=>{
  await login(context);
  const list='/beta/activities?tab=hosted&q='+encodeURIComponent('週末');
  await page.goto(list);
  const card=page.locator('a.card[href$="/listen"]');
  await card.click();
  for(const name of ['分房','歌單','活動','歌單'])await page.getByRole('tab',{name,exact:true}).click();
  await page.goBack();
  await expect(page.getByRole('tab',{name:'活動',exact:true})).toHaveAttribute('aria-selected','true');
  await button(page,'活動列表').click();
  await expect(page).toHaveURL(list);
  await expect(card).toBeFocused();
});

test('the narrow room editor has one vertical scroller and excludes people missing from the current roster',async({page,context})=>{
  await login(context);await page.setViewportSize({width:390,height:844});
  await page.route('**/activities/listen/rooms/overview',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.rooms=[{id:'red',name:'紅組',payer_name:'小青',people:[{id:'old',name:'名單已變更',is_me:false,managed_guest:false,status:'',missing:true}]}];
    await route.fulfill({response,json:data});
  });
  await page.goto('/beta/activities/listen?view=rooms');
  await expect(page.getByRole('heading',{name:'紅組 · 0 人'})).toBeVisible();
  await expect(page.getByText('另有 1 人已不在名冊，未計入人數。')).toBeVisible();
  await button(page,'分配包間').click();
  await expect(page.locator('.beta-room-person').first()).toBeInViewport();
  await expect(page.locator('.beta-room-person-list')).toHaveCSS('overflow-y','visible');
  await expect(page.getByRole('dialog')).toHaveCSS('height','844px');
});

test('my room comes first and all members remain visible before and after search',async({page,context})=>{
  await login(context);
  await page.route('**/activities/listen/rooms/overview',async route=>{
    const response=await route.fetch(),data=await response.json();
    const people=Array.from({length:8},(_,i)=>({id:'p'+i,name:'成員'+i,status:'confirmed',is_me:i===7,managed_guest:false,missing:false}));
    data.rooms=[{id:'first',name:'一房',payer_name:'小青',people:[]},{id:'mine',name:'二房',payer_name:'小青',people}];
    await route.fulfill({response,json:{...data,kind:'plan',has_self:true,my_room_id:'mine',unassigned:[]}});
  });
  await page.setViewportSize({width:320,height:640});await page.goto('/beta/activities/listen?view=rooms');
  const first=page.locator('.beta-room-card').first();
  await expect(first).toHaveAccessibleName('二房');await expect(first).toContainText('我的包間');
  await expect(first.getByRole('listitem')).toHaveCount(8);await expect(first).toContainText('成員7');
  await page.getByLabel('找人或包間').fill('成員6');
  await expect(first.locator('[data-match] > div:last-child')).toHaveText('成員6');
  await expect(page.locator('.beta-room-card')).toHaveCount(1);
  await button(page,'清除搜尋').click();
  await expect(first.getByRole('listitem')).toHaveCount(8);
  await expect(first.getByRole('button',{name:/查看全部|收起人員/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('departed unassigned people disappear from the overview while uncertain people and existing assignments remain',async({page,context})=>{
  await login(context);
  let removed=true;
  await page.route('**/activities/listen/roster*',async route=>{
    const response=await route.fetch(),data=await response.json();
    const person=data.participants.find((p:{id:string})=>p.id==='managed-listen');
    data.participants.push(...(['restricted','pending','unavailable'] as const).map(accessState=>({...person,id:accessState,name:accessState,accessState})));
    person.accessState=removed?'removed':undefined;
    data.participants.find((p:{id:string})=>p.id==='self-listen').accessState='removed';
    await route.fulfill({response,json:data});
  });
  await page.route('**/activities/listen/rooms/overview',async route=>{
    const response=await route.fetch(),data=await response.json();
    const person=(id:string)=>({id,name:id,status:'confirmed',is_me:false,managed_guest:false,missing:false});
    data.rooms=[{id:'one',name:'一房',payer_name:'保留付款人',people:[person('self-listen')]}];
    data.unassigned=['managed-listen','guest-active','restricted','pending','unavailable'].map(person);
    await route.fulfill({response,json:data});
  });
  await page.goto('/beta/activities/listen?view=rooms');
  const pending=page.getByRole('region',{name:'未分配人員',exact:true});
  await expect(pending.getByRole('heading')).toHaveText('待分配 · 4 人');
  await expect(pending.getByRole('listitem')).toHaveCount(4);
  await expect(pending).not.toContainText('managed-listen');
  await expect(page.getByRole('region',{name:'一房',exact:true})).toContainText('self-listen');
  await expect(page.getByRole('region',{name:'一房',exact:true})).toContainText('保留付款人');
  removed=false;await button(page,'更多包間操作').click();await button(page,'更新包間').click();
  await expect(pending.getByRole('heading')).toHaveText('待分配 · 5 人');
  await expect(pending).toContainText('managed-listen');
});

test('no pending container remains when every unassigned person has departed',async({page,context})=>{
  await login(context);
  await page.route('**/activities/listen/roster*',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.participants.find((p:{id:string})=>p.id==='managed-listen').accessState='removed';
    await route.fulfill({response,json:data});
  });
  await page.route('**/activities/listen/rooms/overview',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.rooms=[{id:'one',name:'一房',payer_name:'小青',people:[]}];
    data.unassigned=[{id:'managed-listen',name:'已退群的人',status:'waiting',is_me:false,managed_guest:false,missing:false}];
    await route.fulfill({response,json:data});
  });
  await page.goto('/beta/activities/listen?view=rooms');
  await expect(page.getByRole('heading',{name:'一房 · 0 人'})).toBeVisible();
  await expect(page.getByRole('region',{name:'未分配人員',exact:true})).toHaveCount(0);
});

test('room editor excludes departed unassigned candidates from search and batch while preserving the saved assignment and payer',async({page,context})=>{
  await login(context);
  const h=await headers(context),initial=await(await context.request.get('/api/v2/activities/listen/rooms',{headers:h})).json();
  const payer=initial.payers[0].id;
  expect((await context.request.post('/api/v2/activities/listen/rooms',{headers:h,data:{revision:initial.revision,rooms:[{id:'a'.repeat(16),name:'一房',payer_id:payer,person_ids:['self-listen']}],reason:'',confirm:true}})).status()).toBe(200);
  await page.route('**/activities/listen/roster*',async route=>{
    const response=await route.fetch(),data=await response.json();
    for(const p of data.participants)if(['self-listen','managed-listen'].includes(p.id))p.accessState='removed';
    await route.fulfill({response,json:data});
  });
  await page.goto('/beta/activities/listen?view=rooms');await button(page,'分配包間').click();
  const dialog=page.getByRole('dialog',{name:'分配包間',exact:true});
  await expect(dialog.locator('.beta-room-person')).toHaveCount(2);
  await expect(dialog.locator('.beta-room-editor-summary')).toContainText('1 / 2');
  await expect(dialog.locator('.beta-room-editor-summary')).toContainText('待分配 1 人');
  await expect(dialog.getByRole('group',{name:'小青的包間',exact:true})).toBeVisible();
  await page.getByLabel('搜尋分房人員').fill('小白');await expect(dialog.locator('.beta-room-person')).toHaveCount(0);
  await page.getByLabel('搜尋分房人員').fill('');
  await page.getByRole('combobox',{name:'顯示人員',exact:true}).click();await page.getByRole('option',{name:'待分配',exact:true}).click();
  await expect(dialog.locator('.beta-room-person')).toHaveCount(1);
  await button(page,'多選').click();await page.getByRole('checkbox',{name:'選取目前顯示的 1 人',exact:true}).check();
  await page.locator('.room-batch').getByRole('button',{name:'一房',exact:true}).click();await expect(dialog.locator('.beta-room-person')).toHaveCount(0);
  await button(page,'復原').click();await expect(dialog.locator('.beta-room-person')).toHaveCount(1);
  await dialog.locator('.beta-room-destinations').getByRole('button',{name:'一房',exact:true}).click();
  await expect(dialog.locator('.beta-room-person')).toHaveCount(0);
  await page.getByRole('checkbox',{name:'已核對包間人員與付款人，確認保存。',exact:true}).check();await button(page,'保存預分包間').click();await expect(page.getByText('已保存。',{exact:true})).toBeVisible();
  const saved=await(await context.request.get('/api/v2/activities/listen/rooms',{headers:await headers(context)})).json();
  expect(saved.rooms[0].person_ids.sort()).toEqual(['guest-active','self-listen']);expect(saved.rooms[0].payer_id).toBe(payer);
  const roster=await(await context.request.get('/api/v2/activities/listen/roster',{headers:await headers(context)})).json();
  expect(roster.participants.map((p:{id:string})=>p.id).sort()).toEqual(['guest-active','managed-listen','self-listen']);
});

test('a roster refresh removes a departed batch selection without assigning it',async({page,context})=>{
  await login(context);await page.clock.install();let removed=false;
  await page.route('**/activities/listen/roster*',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.participants.find((p:{id:string})=>p.id==='managed-listen').accessState=removed?'removed':undefined;
    await route.fulfill({response,json:data});
  });
  await page.goto('/beta/activities/listen?view=rooms');await button(page,'分配包間').click();await button(page,'多選').click();
  const dialog=page.getByRole('dialog',{name:'分配包間',exact:true});
  await dialog.getByRole('checkbox',{name:'小白',exact:true}).check();await expect(page.getByRole('group',{name:'分配 1 人'})).toBeVisible();
  removed=true;await page.clock.runFor(60001);
  await expect(dialog.locator('.beta-room-person')).toHaveCount(2);await expect(page.getByRole('group',{name:'分配 1 人'})).toHaveCount(0);
  const plan=await(await context.request.get('/api/v2/activities/listen/rooms',{headers:await headers(context)})).json();expect(plan.rooms).toEqual([]);
});

test('playlist copy offers recent activities and does not write when cancelled',async({page,context})=>{
  await login(context);await enable(context);await page.setViewportSize({width:320,height:720});
  let writes=0;page.on('request',r=>{if(r.method()==='POST')writes++;});
  await page.goto('/beta/activities/listen?view=songs');
  await button(page,'更多歌單操作').click();await button(page,'複製歌單').click();
  const source=page.getByRole('group',{name:'從我的活動複製'}).getByRole('button').first();
  await expect(button(page,'複製正式歌曲')).toBeDisabled();
  await source.click();await expect(source).toHaveAttribute('aria-pressed','true');
  await expect(button(page,'複製正式歌曲')).toBeEnabled();
  await page.getByText('貼上其他活動連結').click();
  await expect(page.getByLabel('來源活動 ID 或網址')).not.toHaveValue('listen');
  await button(page,'關閉複製歌單').click();expect(writes).toBe(0);
});

test('song replies list the entire unanswered group on first open',async({page,context})=>{
  await login(context);await enable(context);
  await page.setViewportSize({width:320,height:640});
  await page.goto('/beta/activities/listen?view=songs');
  await add(page,'合唱');
  await page.route('**/activities/listen/playlist',async route=>{
    const response=await route.fetch(),data=await response.json();
    for(let i=1;i<=5;i++)data.people.push({id:'member-'+i,name:'成員'+i,status:'confirmed',canReply:false});
    await route.fulfill({response,json:data});
  });
  await page.reload();
  await button(page,'查看 合唱 的回覆').click();
  const group=page.getByRole('region',{name:'未填的人員'});
  await expect(group.getByRole('link',{name:/成員[1-5]/})).toHaveCount(5);
  await expect(group.getByRole('button')).toHaveCount(0);
  expect(await page.getByRole('dialog').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
});

test('room lookup includes unassigned people and clears in place',async({page,context})=>{
  await login(context);await page.setViewportSize({width:320,height:680});
  await page.route('**/activities/listen/rooms/overview',async route=>{
    const response=await route.fetch(),data=await response.json();
    const unassigned=Array.from({length:7},(_,i)=>({id:'p'+i,name:'成員'+i,status:'confirmed',is_me:false,managed_guest:false,missing:false}));
    const rooms=[{id:'one',name:'一房',payer_name:'小青',people:[]}];
    await route.fulfill({response,json:{...data,rooms,unassigned,my_room_id:null}});
  });
  await page.goto('/beta/activities/listen?view=rooms');
  const input=page.getByLabel('找人或包間');
  await input.fill('成員６');
  await expect(page.locator('.beta-room-members [data-match] > div:last-child')).toHaveText('成員6');
  await button(page,'清除搜尋').click();await expect(input).toBeFocused();
  await expect(page.locator('.beta-room-card')).toHaveCount(1);
  await expect(input).toHaveValue('');
});
