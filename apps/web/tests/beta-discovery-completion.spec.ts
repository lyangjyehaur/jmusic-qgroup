import {test,expect} from './fixtures';
import type {BrowserContext} from '@playwright/test';
import {selectControl} from './kimi-controls';
import {denyDraftWrites,durableRows} from './draft-helpers';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function viewer(context:BrowserContext){return (await context.request.get('/api/v2/session')).json();}
async function headers(context:BrowserContext){const s=await viewer(context);return {Origin:origin,'x-account-scope':s.scope,'x-csrf-token':s.csrf,'idempotency-key':crypto.randomUUID()};}
async function post(context:BrowserContext,path:string,data:object){const r=await context.request.post(path,{headers:await headers(context),data});expect(r.status(),await r.text()).toBe(200);return r.json();}
async function anime(context:BrowserContext,title='共同作品',airDate='2024-01-01'){return (await post(context,'/api/v2/anime',{command:'manual',title,originalTitle:'',aliases:[],airDate,format:'TV',episodes:12})).id as string;}
async function song(context:BrowserContext,id:string,title='歌曲',revision=0){await post(context,'/api/v2/anime/'+id,{command:'song',revision,title,artist:'歌手',version:'現場版',role:'OP',sequence:revision+1,note:'曲目備註'});const r=await context.request.get('/api/v2/anime/'+id,{headers:{'x-account-scope':(await viewer(context)).scope}});expect(r.status(),await r.text()).toBe(200);return (await r.json()).songs.find((s:{title:string})=>s.title===title).id as string;}
async function mine(context:BrowserContext){return (await context.request.get('/api/v2/me/anime',{headers:{'x-account-scope':(await viewer(context)).scope}})).json();}
async function profile(context:BrowserContext){return (await context.request.get('/api/v2/me/music',{headers:{'x-account-scope':(await viewer(context)).scope}})).json();}
test.use({musicMatches:true});

test('QQ lookup and direct comparison return to the query; missing and delayed results stay recoverable',async({page,context})=>{
 await login(context);await page.goto('/beta/people');await page.getByRole('button',{name:'搜尋同好',exact:true}).click();
 const search=page.getByRole('searchbox',{name:'搜尋同好'});await search.fill('20003');
 await page.getByRole('button',{name:'查詢 QQ 成分',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/people/m_000000000000000000000003');
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/people?q=20003');await expect(search).toHaveValue('20003');
 await page.getByRole('button',{name:'比較成分',exact:true}).click();await expect(page).toHaveURL(/m_000000000000000000000003\?compare=1$/);await expect(page.getByRole('heading',{name:'只有我選擇'})).toBeVisible();
 await page.getByRole('button',{name:'返回',exact:true}).click();await search.fill('999999');await page.getByRole('button',{name:'查詢 QQ 成分',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'找不到'})).toBeVisible();
 let release!:()=>void,started!:()=>void;const gate=new Promise<void>(r=>release=r),sent=new Promise<void>(r=>started=r);
 await page.route('**/api/v2/music/profiles/lookup',async route=>{const response=await route.fetch();started();await gate;await route.fulfill({response});});
 await search.fill('20003');await page.getByRole('button',{name:'查詢 QQ 成分',exact:true}).click();await sent;await search.fill('共同最多');const delivered=page.waitForResponse(r=>r.url().endsWith('/api/v2/music/profiles/lookup'));release();await delivered;
 await expect(page.getByRole('list',{name:'同好推薦'}).getByRole('link')).toHaveCount(1);await expect(page).toHaveURL(origin+'/beta/people?q='+encodeURIComponent('共同最多'));
});

test('anime peers work without a music profile and sharing preserves marks and the return path',async({page,context})=>{
 await login(context);const id=await anime(context),songId=await song(context,id);
 await post(context,'/api/v2/me/anime',{command:'watch',entryId:id,status:'watching',liking:2,progress:3,revision:0});await post(context,'/api/v2/me/anime',{command:'skill',songId,level:'yes',revision:0});
 await login(context,'bob');await post(context,'/api/v2/me/anime',{command:'watch',entryId:id,status:'completed',liking:2,progress:12,revision:0});await post(context,'/api/v2/me/anime',{command:'skill',songId,level:'partial',revision:0});await post(context,'/api/v2/me/anime',{command:'sharing',shared:true,revision:0});
 await login(context);await page.route('**/api/v2/me/music',r=>r.fulfill({json:null}));await page.goto('/beta/people');await expect(page.getByRole('heading',{level:1})).toHaveCount(1);await page.getByRole('button',{name:'番劇',exact:true}).click();
 const share=page.getByRole('checkbox',{name:'分享觀看與會唱標記',exact:true});await expect(share).toBeEnabled();await share.click();
 const list=page.getByRole('list',{name:'番劇同好'});await expect(list).toContainText('共同作品');await expect(list).toContainText('歌曲');await expect(list).toContainText('部分會');
 await page.getByRole('button',{name:'搜尋番劇同好',exact:true}).click();await page.getByRole('searchbox',{name:'搜尋番劇同好'}).fill('共同作品');
 const path='/beta/people?tab=anime&q='+encodeURIComponent('共同作品');await expect(page).toHaveURL(path);
 await list.getByRole('link',{name:/共同作品/}).click();await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(path);
 expect(await mine(context)).toMatchObject({shared:true,preferences:[{entryId:id,progress:3}],skills:[{songId,level:'yes'}]});
});

test('music filters combine with full catalog search and clear expansion; anime sorts years with unknown dates last',async({page,context})=>{
 await login(context);await page.goto('/beta/interests/music');await page.getByText('篩選',{exact:true}).click();
 await selectControl(page.getByRole('combobox',{name:'詞庫類型'}),{label:'細分'});await page.getByRole('button',{name:'搜尋音樂',exact:true}).click();await page.getByRole('searchbox',{name:'搜尋音樂'}).fill('Aimer');
 await expect(page.getByRole('list',{name:'音樂'}).getByRole('link')).toHaveCount(1);await expect(page).toHaveURL(/kind=sub/);await page.getByRole('button',{name:'清除篩選',exact:true}).click();await expect(page).not.toHaveURL(/kind=/);await expect(page.getByRole('searchbox',{name:'搜尋音樂'})).toHaveValue('Aimer');
 await anime(context,'舊作品','2000-01-01');await anime(context,'新作品','2025-01-01');await anime(context,'年份未知','');await page.goto('/beta/interests/anime');
 const rows=page.getByRole('list',{name:'番劇'}).getByRole('link');await expect(rows.first()).toContainText('新作品');await expect(rows.last()).toContainText('年份未知');
 await selectControl(page.getByRole('combobox',{name:'排序',exact:true}),{label:'年份：舊到新'});await expect(rows.first()).toContainText('舊作品');await expect(rows.last()).toContainText('年份未知');
 await rows.first().click();await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/interests/anime?sort=year-old');await expect(rows.first()).toBeFocused();
});

test('all songs expand and a lost skill response reloads and retries the identical request',async({page,context})=>{
 await login(context);const id=await anime(context);let songId='';for(let i=0;i<13;i++)songId=await song(context,id,'歌曲 '+i,i);
 await page.goto('/beta/interests/anime/'+id);await expect(page.locator('.discovery-song-list>li')).toHaveCount(12);await page.getByRole('button',{name:/更多歌曲/}).click();await expect(page.locator('.discovery-song-list>li')).toHaveCount(13);
 const row=page.locator('.discovery-song-list>li').filter({has:page.getByText('歌曲 12',{exact:true})}),yes=row.getByRole('button',{name:'會唱',exact:true});
 const attempts:{key:string;body:unknown}[]=[];let lose=true;await page.route('**/api/v2/me/anime',async route=>{if(route.request().method()==='POST'){attempts.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});if(lose){lose=false;await route.fetch();return route.abort();}}return route.continue();});
 await expect(yes).toBeEnabled();await yes.click();await expect(page.getByRole('button',{name:'重試保存',exact:true})).toBeVisible();await page.reload();await expect(page.locator('.discovery-song-list>li')).toHaveCount(13);
 await page.getByRole('button',{name:'重試保存',exact:true}).click();await expect(yes).toHaveAttribute('aria-pressed','true');expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);expect((await mine(context)).skills).toEqual([{songId,level:'yes',revision:1}]);
 await row.getByRole('button',{name:'未標記',exact:true}).click();await expect(yes).toBeEnabled();await expect(row.getByRole('button',{name:'未標記',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('skill conflicts refresh revisions and failed local commits send no operation',async({page,context})=>{
 await login(context);const id=await anime(context),songId=await song(context,id);await page.goto('/beta/interests/anime/'+id);
 const group=page.getByRole('group',{name:'歌曲會唱程度'}),yes=group.getByRole('button',{name:'會唱',exact:true});await expect(yes).toBeEnabled();await post(context,'/api/v2/me/anime',{command:'skill',songId,level:'partial',revision:0});
 await yes.click();await expect(page.locator('.beta-toasts').getByRole('alert')).toBeVisible();await expect(group.getByRole('button',{name:'部分會',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('button',{name:'重試保存',exact:true})).toHaveCount(0);
 await yes.click();await expect(yes).toHaveAttribute('aria-pressed','true');expect((await mine(context)).skills[0]).toMatchObject({revision:2});
 let writes=0;page.on('request',r=>{if(r.url().endsWith('/api/v2/me/anime')&&r.method()==='POST')writes++;});await denyDraftWrites(page,'anime-draft');await group.getByRole('button',{name:'不會',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'無法保存原稿及操作編號'})).toBeVisible();expect(writes).toBe(0);
});

test('a music term edits one selection in a Beta dialog, saves and returns focus',async({page,context})=>{
 await login(context);const before=await profile(context);await page.goto('/beta/interests/music/sub-4');const trigger=page.getByRole('button',{name:'選取此詞條',exact:true});await trigger.click();
 const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'本命',exact:true}).click();await dialog.getByRole('button',{name:'保存成分',exact:true}).click();await expect(dialog).toHaveCount(0);
 const saved=await profile(context);expect(saved.selections.filter((p:{entryId:string})=>p.entryId!=='sub-4')).toEqual(before.selections);expect(saved.selections).toContainEqual({entryId:'sub-4',level:4});
 const selected=page.getByRole('button',{name:'我的選擇 · 本命',exact:true});await expect(selected).toBeFocused();await selected.click();await dialog.getByRole('button',{name:'聽過一些',exact:true}).click();await dialog.getByRole('button',{name:'保存成分',exact:true}).click();await expect(page.getByRole('button',{name:'我的選擇 · 聽過一些',exact:true})).toBeVisible();
});

test('a term preserves limits and rebases conflicts before an explicit save',async({page,context})=>{
 await login(context);let initial=await profile(context);const seeded=await context.request.put('/api/v2/me/music',{headers:await headers(context),data:{profileId:initial.id,musicEpoch:0,revision:initial.revision,selections:[...initial.selections,{entryId:'main-2',level:1},{entryId:'main-3',level:1},{entryId:'main-4',level:1}]}});expect(seeded.status()).toBe(200);initial=await profile(context);await page.goto('/beta/interests/music/main-5');await page.getByRole('button',{name:'選取此詞條',exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'本命',exact:true}).click();await expect(dialog.getByText('領域最多 5 項、細分最多 15 項，合計最多 20 項。')).toBeVisible();await expect(dialog.getByRole('button',{name:'保存成分',exact:true})).toBeDisabled();await page.keyboard.press('Escape');
 await page.goto('/beta/interests/music/sub-4');await page.getByRole('button',{name:'選取此詞條',exact:true}).click();await dialog.getByRole('button',{name:'本命',exact:true}).click();
 const result=await context.request.put('/api/v2/me/music',{headers:await headers(context),data:{profileId:initial.id,musicEpoch:0,revision:initial.revision,selections:initial.selections}});expect(result.status(),await result.text()).toBe(200);
 await dialog.getByRole('button',{name:'保存成分',exact:true}).click();await dialog.getByRole('button',{name:'讀取最新版本',exact:true}).click();await expect(dialog.getByRole('button',{name:'本命',exact:true})).toHaveAttribute('aria-pressed','true');await dialog.getByRole('button',{name:'保存成分',exact:true}).click();await expect(dialog).toHaveCount(0);expect((await profile(context)).revision).toBe(initial.revision+2);
});

test('preexisting music drafts cannot submit other hidden choices from a term',async({page,context})=>{
 await login(context);await page.goto('/beta/me/music');await page.getByRole('searchbox',{name:'搜尋音樂詞條'}).fill('Eve');await page.getByRole('button',{name:'加入 Eve',exact:true}).click();
 await expect.poll(async()=> (await durableRows(page)).some(row=>row.key.includes('music:v1:')&&row.raw.includes('sub-6'))).toBe(true);
 await page.goto('/beta/interests/music/sub-4');await page.getByRole('button',{name:'選取此詞條',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toContainText('請先核對原稿再修改');await expect(dialog.getByRole('button',{name:'保存成分',exact:true})).toHaveCount(0);
 await dialog.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await expect(dialog.getByRole('button',{name:'保存成分',exact:true})).toHaveCount(0);await expect(dialog.getByRole('link',{name:'繼續編輯我的成分',exact:true})).toBeVisible();
});

for(const width of [320,390,1440])test('completion controls and dialogs fit '+width+'px in both themes',async({page,context})=>{
 await login(context);const id=await anime(context,'長名稱'.repeat(60));await song(context,id,'長歌名'.repeat(60));await page.setViewportSize({width,height:844});
 for(const colorScheme of ['light','dark'] as const){await page.emulateMedia({colorScheme});for(const path of ['/beta/people?q=20003','/beta/people?tab=anime','/beta/interests/music/sub-4','/beta/interests/anime/'+id]){await page.goto(path);await expect(page.getByRole('heading',{level:1})).toBeVisible();if(path.endsWith('sub-4')){await page.getByRole('button',{name:'選取此詞條',exact:true}).click();const box=await page.getByRole('dialog').boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width);await page.keyboard.press('Escape');}expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}}
});

test('a lost direct music save keeps the original operation for an explicit retry',async({page,context})=>{
 await login(context);await page.goto('/beta/interests/music/sub-4');await page.getByRole('button',{name:'選取此詞條',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'本命',exact:true}).click();
 const attempts:{key:string;body:unknown}[]=[];let lose=true;await page.route('**/api/v2/me/music',async route=>{if(route.request().method()==='PUT'){attempts.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});if(lose){lose=false;await route.fetch();return route.abort();}}return route.continue();});
 await dialog.getByRole('button',{name:'保存成分',exact:true}).click();await dialog.getByRole('button',{name:'重試保存',exact:true}).click();await expect(dialog).toHaveCount(0);expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);expect((await profile(context)).selections).toContainEqual({entryId:'sub-4',level:4});
});

test('failed local music commits never send a term save and comparison marks sparse data',async({page,context})=>{
 await login(context);await page.goto('/beta/people/m_000000000000000000000008?compare=1');await expect(page.getByRole('status').filter({hasText:'成分資料較少'})).toBeVisible();
 await page.goto('/beta/interests/music/sub-4');await page.getByRole('button',{name:'選取此詞條',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'本命',exact:true}).click();
 await expect(page.getByText('正在保存本機原稿…',{exact:true})).toHaveCount(0);let writes=0;page.on('request',r=>{if(r.url().endsWith('/api/v2/me/music')&&r.method()==='PUT')writes++;});await denyDraftWrites(page,'music:v1:');await dialog.getByRole('button',{name:'保存成分',exact:true}).click();await expect(dialog.getByRole('alert').filter({hasText:'無法保存原稿及操作編號'})).toBeVisible();expect(writes).toBe(0);
});

test('long anime peer names and expanded shared items wrap within the viewport',async({page,context})=>{
 await login(context);await page.route('**/api/v2/anime/matches',route=>route.fulfill({json:{shared:true,matches:[{
  name:'LongAnimePeerNameWithoutSpaces'.repeat(10),musicProfileId:'m_000000000000000000000002',
  anime:Array.from({length:7},(_,i)=>({id:'a_'+i,title:'LongAnimeTitleWithoutSpaces'.repeat(8)+i,myStatus:'watching',theirStatus:'completed',bothLiked:true})),
  songs:Array.from({length:5},(_,i)=>({id:'s_'+i,title:'LongSongTitleWithoutSpaces'.repeat(8)+i,artist:'LongArtistNameWithoutSpaces'.repeat(8),myLevel:'yes',theirLevel:'partial'}))
 }]}}));
 for(const width of [320,390,1440])for(const colorScheme of ['light','dark'] as const){
  await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme});await page.goto('/beta/people?tab=anime');const list=page.getByRole('list',{name:'番劇同好'});await expect(list).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await list.getByText('更多共同項目',{exact:true}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(list.getByRole('link')).toHaveCount(8);
 }
});
