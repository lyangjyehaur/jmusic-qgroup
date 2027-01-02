import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
test.use({karaokeActivity:true,rosterExamples:true});
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const level=(page:Page,title:string,text:string)=>page.getByRole('group',{name:'填寫 '+title+' 的會唱程度',exact:true}).getByRole('button',{name:text,exact:true});
async function login(context:BrowserContext){await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function headers(context:BrowserContext){const v=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':v.scope,'X-CSRF-Token':v.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function songs(context:BrowserContext){const h=await headers(context);await context.request.post('/api/v2/activities/listen/playlist',{headers:h,data:{command:'settings',revision:0,enabled:true,locked:false}});for(const title of ['第一首','第二首','第三首']){const d=await(await context.request.get('/api/v2/activities/listen/playlist',{headers:await headers(context)})).json();expect((await context.request.post('/api/v2/activities/listen/playlist',{headers:await headers(context),data:{command:'add',revision:d.revision,song:{title,artist:'測試歌手',version:'',sourceId:null,durationMs:null}}})).status()).toBe(200);}}

test('import dialog opens only on request and preserves blank and parsed drafts across playlist remounts',async({page,context})=>{
  await login(context);await songs(context);await page.goto('/beta/activities/listen');
  const tab=(name:string)=>page.getByRole('tab',{name,exact:true}),dialog=page.getByRole('dialog',{name:'匯入歌單',exact:true});
  await tab('歌單').click();await expect(page.getByRole('region',{name:'活動歌單',exact:true})).toBeVisible();await expect(dialog).toHaveCount(0);
  await button(page,'更多歌單操作').click();await button(page,'匯入歌單').click();await expect(dialog).toBeVisible();await expect(page.getByLabel('公開歌單連結')).toHaveValue('');await page.keyboard.press('Escape');
  await tab('分房').click();await tab('歌單').click();await expect(button(page,'更多歌單操作')).toBeEnabled();await expect(dialog).toHaveCount(0);
  const url='https://music.163.com/playlist?id=3778678';let parses=0,writes=0;
  await page.route('**/api/v2/activities/listen/playlist/parse',route=>{parses++;return route.fulfill({json:{platform:'netease',name:'保留的匯入草稿',total:1,returned:1,complete:true,skipped:0,warnings:[],songs:[{title:'草稿歌曲',artist:'歌手',version:'',sourceId:null,durationMs:null}]}});});
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/v2/activities/listen/playlist'))writes++;});
  await button(page,'更多歌單操作').click();await button(page,'匯入歌單').click();await page.getByLabel('公開歌單連結').fill(url);await button(page,'解析歌單').click();await expect(page.getByRole('heading',{name:'保留的匯入草稿',exact:true})).toBeVisible();await page.keyboard.press('Escape');
  await tab('分房').click();await button(page,'保留原稿並離開').click();await tab('歌單').click();await expect(button(page,'恢復本機原稿')).toBeEnabled();await expect(dialog).toHaveCount(0);
  await button(page,'恢復本機原稿').click();await expect(button(page,'更多歌單操作')).toBeEnabled();await expect(dialog).toHaveCount(0);
  await button(page,'更多歌單操作').click();await button(page,'匯入歌單').click();await expect(page.getByLabel('公開歌單連結')).toHaveValue(url);await expect(page.getByRole('checkbox',{name:'草稿歌曲 歌手',exact:true})).toBeChecked();await page.keyboard.press('Escape');
  page.once('dialog',prompt=>prompt.accept());await page.reload();await expect(button(page,'恢復本機原稿')).toBeEnabled();await expect(dialog).toHaveCount(0);
  await button(page,'恢復本機原稿').click();await expect(button(page,'更多歌單操作')).toBeEnabled();await expect(dialog).toHaveCount(0);await button(page,'更多歌單操作').click();await button(page,'匯入歌單').click();await expect(page.getByLabel('公開歌單連結')).toHaveValue(url);await expect(page.getByRole('checkbox',{name:'草稿歌曲 歌手',exact:true})).toBeChecked();
  expect(parses).toBe(1);expect(writes).toBe(0);
});

test('direct replies preserve wants, returns focus, and filters answered songs without a page change',async({page,context})=>{
  await login(context);await songs(context);await page.setViewportSize({width:390,height:760});await page.goto('/beta/activities/listen?view=songs');
  await button(page,'想唱 第一首').click();await expect(button(page,'想唱 第一首')).toHaveAttribute('aria-pressed','true');
  await level(page,'第一首','會唱').click();await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('radio')).toHaveCount(0);await expect(level(page,'第一首','會唱')).toBeFocused();
  await expect(button(page,'想唱 第一首')).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('status')).toContainText('已填 1 / 3');
  await page.getByRole('group',{name:'篩選歌曲',exact:true}).getByRole('button',{name:'待填',exact:true}).click();await expect(page.getByRole('heading',{name:'第一首',exact:true})).toHaveCount(0);
  await level(page,'第二首','不會').click();await expect(page.getByRole('heading',{name:'第二首',exact:true})).toHaveCount(0);
  await expect(level(page,'第三首','會唱')).toBeFocused();
  await button(page,'回覆統計').click();await expect(page.locator('.beta-song-row')).toHaveCount(1);
  await button(page,'回覆統計').click();await button(page,'全部').click();
  await level(page,'第一首','會唱').click();await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','false');
  await expect(button(page,'想唱 第一首')).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('status')).toContainText('已填 1 / 3');
  await expect(page).toHaveURL('/beta/activities/listen?view=songs');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('organizer searches and arranges songs directly, then confirms removal while preserving other replies',async({page,context})=>{
  await login(context);await songs(context);await page.goto('/beta/activities/listen?view=songs');
  await button(page,'搜尋歌單').click();await page.getByRole('textbox',{name:'在歌單中搜尋',exact:true}).fill('第二');await expect(page.locator('.beta-song-row')).toHaveCount(1);
  await button(page,'更多歌單操作').click();await button(page,'編排歌單').click();await expect(page.locator('.beta-song-row')).toHaveCount(3);await button(page,'上移 第三首').click();await expect(page.locator('.beta-song-identity h3')).toHaveText(['第一首','第三首','第二首']);
  await button(page,'完成編排').click();await level(page,'第一首','會部分').click();await expect(level(page,'第一首','會部分')).toHaveAttribute('aria-pressed','true');
  await button(page,'管理 第二首').click();await button(page,'移除歌曲').click();await expect(page.getByRole('dialog',{name:'移除歌曲',exact:true})).toBeVisible();await button(page,'取消').click();await expect(page.getByRole('heading',{name:'第二首',exact:true})).toBeVisible();
  await button(page,'管理 第二首').click();await button(page,'移除歌曲').click();await button(page,'確認移除').click();await expect(page.getByRole('dialog',{name:'移除歌曲',exact:true})).toHaveCount(0);await expect(page.getByRole('heading',{name:'第二首',exact:true})).toHaveCount(0);await expect(level(page,'第一首','會部分')).toHaveAttribute('aria-pressed','true');
});

test('room workspace selects people in a search, assigns the batch once and reviews removing an occupied room',async({page,context})=>{
  await login(context);await page.setViewportSize({width:390,height:760});await page.goto('/beta/activities/listen?view=rooms');await button(page,'分配包間').click();await button(page,'新增包間').click();await page.getByLabel('包間 1 名稱',{exact:true}).fill('同房');
  await page.getByRole('combobox',{name:'包間 1 付款人',exact:true}).click();await page.getByRole('option').filter({hasText:'小青'}).first().click();
  await button(page,'收起包間設定').click();await expect(page.getByLabel('包間 1 名稱',{exact:true})).toBeHidden();
  await button(page,'多選').click();
  const rows=page.locator('.beta-room-person'),names=await rows.getByRole('checkbox').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')||n.getAttribute('aria-labelledby')));expect(names.length).toBeGreaterThan(1);
  const search=page.getByRole('textbox',{name:'搜尋分房人員',exact:true});await search.fill('小青');await page.getByRole('checkbox',{name:/選取目前顯示的/}).check();
  const selected=await rows.count();expect(selected).toBeGreaterThan(0);
  await button(page,'清除搜尋').click();await expect(search).toBeFocused();await expect(search).toHaveValue('');
  await expect(rows).toHaveCount(names.length);await expect(rows.getByRole('checkbox',{checked:true})).toHaveCount(selected);
  await search.fill('找不到');await search.press('Escape');await expect(search).toHaveValue('');
  await search.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('.room-batch').getByRole('button',{name:'同房',exact:true}).click();
  await expect(page.locator('.room-batch')).toHaveCount(0);await search.fill('');await page.getByRole('combobox',{name:'顯示人員',exact:true}).click();await page.getByRole('option',{name:'同房',exact:true}).click();await expect(rows).toHaveCount(selected);
  await button(page,'展開包間設定').click();await button(page,'移除包間 1').click();await expect(page.getByText('移除包間後，'+selected+' 人回到待分配。',{exact:true})).toBeVisible();await button(page,'取消').click();await expect(rows).toHaveCount(selected);
  await page.getByRole('checkbox',{name:'已核對包間人員與付款人，確認保存。',exact:true}).check();await button(page,'保存預分包間').click();await expect(page.getByText('已保存。',{exact:true})).toBeVisible();
  const saved=await(await context.request.get('/api/v2/activities/listen/rooms',{headers:await headers(context)})).json();expect(saved.rooms[0].person_ids).toHaveLength(selected);expect(new Set(saved.rooms.flatMap((r:{person_ids:string[]})=>r.person_ids)).size).toBe(selected);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('switching between myself and a guest keeps song levels and wants separate',async({page,context})=>{
  await login(context);await songs(context);await page.setViewportSize({width:320,height:720});
  await page.goto('/beta/activities/listen?view=songs');
  const who=page.getByRole('combobox',{name:'替誰填寫',exact:true});
  await level(page,'第一首','會唱').click();await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','true');
  await who.click();await page.getByRole('option',{name:/未認領同行/}).click();
  await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','false');
  await level(page,'第一首','會部分').click();await expect(level(page,'第一首','會部分')).toHaveAttribute('aria-pressed','true');
  await button(page,'想唱 第一首').click();await expect(button(page,'想唱 第一首')).toHaveAttribute('aria-pressed','true');
  await who.click();await page.getByRole('option',{name:/小青/}).click();
  await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','true');
  await expect(button(page,'想唱 第一首')).toHaveAttribute('aria-pressed','false');
  await button(page,'查看 第一首 的回覆').click();
  await expect(page.getByRole('region',{name:'會部分的人員'})).toContainText('未認領同行');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('a long room name switches to a selector without losing a direct assignment',async({page,context})=>{
  await login(context);await page.setViewportSize({width:320,height:720});await page.goto('/beta/activities/listen?view=rooms');
  await button(page,'分配包間').click();await button(page,'新增包間').click();
  const name=page.getByLabel('包間 1 名稱',{exact:true}),row=page.locator('.beta-room-person').first();
  await name.fill('一房');await row.getByRole('button',{name:'一房'}).click();
  await name.fill('靠近門口的包間');await expect(row.getByRole('combobox')).toContainText('靠近門口的包間');
  await row.getByRole('combobox').click();await page.getByRole('option',{name:'待分配',exact:true}).click();
  await name.fill('一房');await expect(row.getByRole('button',{name:'待分配'})).toHaveAttribute('aria-pressed','true');
  expect(await page.getByRole('dialog').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
});

test('a song reply stays open after leaving the filter, and returns from an attendee',async({page,context})=>{
  await login(context);await songs(context);await page.setViewportSize({width:320,height:740});
  await page.goto('/beta/activities/listen?view=songs');
  await button(page,'想唱 第一首').click();
  await expect(button(page,'想唱 第一首')).toHaveAttribute('aria-pressed','true');
  await button(page,'想唱').click();
  await button(page,'第一首').click();
  const dialog=page.getByRole('dialog',{name:'第一首',exact:true});
  await dialog.getByRole('button',{name:'會唱',exact:true}).click();
  await expect(dialog.getByRole('button',{name:'會唱',exact:true})).toHaveAttribute('aria-pressed','true');
  await dialog.getByRole('button',{name:'已標記想唱'}).click();
  await expect(dialog.getByRole('button',{name:'想唱',exact:true})).toHaveAttribute('aria-pressed','false');
  await dialog.getByRole('link',{name:'小青',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'音樂成分'})).toBeVisible();
  await page.goBack();await expect(dialog).toBeVisible();
  await button(page,'完成').click();
  await expect(page.locator('.beta-song-row')).toHaveCount(0);
  await expect(button(page,'想唱')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('tab',{name:'活動',exact:true}).click();
  await expect(page).toHaveURL(origin+'/beta/activities/listen');
});

test('compact playlist keeps search and filter when closing a singer card',async({page,context})=>{
  await login(context);await songs(context);await page.setViewportSize({width:320,height:740});
  await page.goto('/beta/activities/listen?view=songs');
  await level(page,'第一首','會唱').click();
  await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','true');
  await button(page,'精簡歌曲列表').click();
  await expect(page.locator('.beta-song-row[data-compact]')).toHaveCount(3);
  await button(page,'搜尋歌單').click();
  const input=page.getByRole('textbox',{name:'在歌單中搜尋'});
  await input.fill('第一');
  await button(page,'第一首').click();
  await page.getByRole('dialog').getByRole('link',{name:'小青',exact:true}).click();
  await button(page,'關閉成分').click();
  await expect(page.getByRole('dialog',{name:'第一首'})).toBeVisible();
  await button(page,'完成').click();
  await expect(input).toHaveValue('第一');
  await expect(page.locator('.beta-song-row[data-compact]')).toHaveCount(1);
  await button(page,'精簡歌曲列表').click();
  await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','true');
});

test('personal home opens only my known songs and restores that shortcut after roster authorization',async({page,context})=>{
  await login(context);await songs(context);
  await page.setViewportSize({width:320,height:700});
  await page.goto('/beta/activities/listen?view=songs');
  await level(page,'第一首','會唱').click();
  await expect(level(page,'第一首','會唱')).toHaveAttribute('aria-pressed','true');
  // The single-group fixture does not project the group roster's playlist flag.
  let permission=Promise.resolve();
  await page.route('**/api/v2/activities/listen/roster*',async route=>{
    await permission;
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),hasPlaylist:true}});
  });
  await page.goto('/beta/me');
  const shortcut=page.locator('.home-song-links a[href*="mix=known"]');
  await expect(shortcut).toHaveText('會唱 1');
  await expect(page.locator('.home-song-links a[href*="mix=unanswered"]')).toHaveText('待填 2');
  await shortcut.click();
  await expect(button(page,'我會唱')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.beta-song-row')).toHaveCount(1);
  let release!:()=>void;
  permission=new Promise<void>(resolve=>{release=resolve;});
  await button(page,'我的').click();
  await expect(page.locator('.beta-next-event')).toBeVisible();
  release();
  await expect(shortcut).toBeFocused();
});

test('my current room opens a scoped song list without posting or using a guest identity',async({page,context})=>{
  await login(context);await songs(context);await page.setViewportSize({width:320,height:700});
  await page.route('**/activities/listen/roster*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),hasPlaylist:true}});
  });
  const member=(id:string)=>({id,name:id,status:'confirmed',missing:false,is_me:id==='self-listen',managed_guest:false});
  await page.route('**/activities/listen/rooms/overview',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),kind:'plan',has_self:true,my_room_id:'one',
      rooms:[{id:'one',name:'紅組',payer_name:'小青',people:[member('self-listen'),member('peer')]}],unassigned:[]}});
  });
  await page.route('**/activities/listen/playlist',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.people.push({...member('peer'),canReply:false},{...member('outside'),canReply:false});
    data.songs.forEach((song:{replies:unknown[]},i:number)=>{
      song.replies=['self-listen',i?'outside':'peer'].map(attendeeId=>({attendeeId,wants:false,level:'yes',revision:1}));
    });
    await route.fulfill({response,json:data});
  });
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});
  await page.goto('/beta/activities/listen?view=rooms');
  await page.getByRole('link',{name:'同房一起唱'}).click();
  await expect(page.locator('.beta-song-row')).toHaveCount(1);
  await expect(page.locator('.beta-song-row')).toContainText('第一首');
  await expect(page.getByRole('combobox',{name:'替誰填寫'})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.reload();await expect(page.locator('.beta-song-row')).toHaveCount(1);
  await button(page,'全部').click();await expect(page.locator('.beta-song-row')).toHaveCount(3);
  await page.goBack();await expect(page).toHaveURL('/beta/activities/listen?view=rooms');
  await expect(page.getByRole('link',{name:'同房一起唱'})).toBeVisible();
  await page.unrouteAll({behavior:'wait'});
  expect(writes).toEqual([]);
});

test('finished playlist can advance to a song and prepare a private copy before saving',async({page,context})=>{
  await login(context);await songs(context);
  await page.route('**/api/v2/activities/listen',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),phase:'ended',lifecycle:'ended',estimatedOver:true}});
  });
  const writes:string[]=[];
  page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/me/songs'))writes.push(req.url());});
  await page.goto('/beta/activities/listen?view=songs');
  await button(page,'第一首').click();
  await button(page,'下一首').click();
  await page.getByRole('dialog',{name:'第二首'}).getByRole('link',{name:'加入我的歌單'}).click();
  await expect(page.locator('.library-pick')).toContainText('第二首');
  await button(page,'設定會唱程度').click();
  await expect(page.getByLabel('歌名',{exact:true})).toHaveValue('第二首');
  await expect(page.getByLabel('歌手',{exact:true})).toHaveValue('測試歌手');
  expect(writes).toHaveLength(0);
  await button(page,'加入歌單').click();
  await expect(page.locator('.library-pick')).toContainText('已在我的歌單');
  expect(writes).toHaveLength(1);
});

test('clearing a song search preserves the filter and Escape returns to its trigger',async({page,context})=>{
  await login(context);await songs(context);await page.setViewportSize({width:320,height:680});
  await page.goto('/beta/activities/listen?view=songs&mix=unanswered&songq=第二');
  const search=page.getByLabel('在歌單中搜尋');
  await expect(page.locator('.beta-song-row')).toHaveCount(1);
  await button(page,'清除歌單搜尋').click();await expect(search).toBeFocused();
  await expect(page).not.toHaveURL(/songq=/);await expect(page).toHaveURL(/mix=unanswered/);
  await expect(page.locator('.beta-song-row')).toHaveCount(3);
  await search.fill('找不到');await search.press('Escape');await expect(search).toHaveValue('');
  await search.press('Escape');await expect(search).toHaveCount(0);await expect(button(page,'搜尋歌單')).toBeFocused();
});
