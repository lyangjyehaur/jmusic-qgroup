import {test,expect} from './fixtures';
import type {BrowserContext,Page} from '@playwright/test';
import type {AnimeDetail,AnimeCatalog} from '@qgroup/contracts';
import type {z} from 'zod';
import {selectControl} from './kimi-controls';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
type Detail=z.infer<typeof AnimeDetail>;
async function login(context:BrowserContext){await context.addCookies([{name:'kanban_session',value:'fixture-alice',url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function create(context:BrowserContext,title:string){
 const session=await(await context.request.get('/api/v2/session')).json();
 const response=await context.request.post('/api/v2/anime',{headers:{Origin:origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':crypto.randomUUID()},data:{command:'manual',title,originalTitle:'',aliases:[],airDate:'2024-01-01',format:'TV',episodes:12}});
 expect(response.status(),await response.text()).toBe(200);return (await response.json()).id as string;
}
async function fixture(page:Page,context:BrowserContext,long=false){
 const id=await create(context,'番劇工具'),target=await create(context,'續作');
 const session=await(await context.request.get('/api/v2/session')).json();
 async function get(path:string){const response=await context.request.get(path,{headers:{'x-account-scope':session.scope}});expect(response.status(),await response.text()).toBe(200);return response.json();}
 const data:Detail=await get('/api/v2/anime/'+id),catalog:z.infer<typeof AnimeCatalog>=await get('/api/v2/anime?excludeRemoved=1');
 data.songs=Array.from({length:30},(_,i)=>({id:'s_'+i,title:long?'LongSongTitleWithoutSpaces'.repeat(8)+i:'歌曲 '+String(i).padStart(2,'0'),artist:i===29?'Aimer':'歌手',version:i===29?'Special Live':'通常版',note:i===29?'罕見備註':'曲目資料',role:i<15?'OP':'ED',sequence:i+1,sourceUrl:'',musicEntryId:i===14?'sub-4':null}));
 data.related=[{sourceId:101,title:long?'LongRelatedTitleWithoutSpaces'.repeat(12):'續作',relation:'續作'},{sourceId:102,title:'未收錄作品',relation:'外傳'}];
 catalog.entries=catalog.entries.map(entry=>entry.id===target?{...entry,sourceId:101}:entry);
 await page.route('**/api/v2/anime/'+id,route=>route.fulfill({json:data}));
 await page.route('**/api/v2/anime?*',route=>route.fulfill({json:catalog}));
 return {id,target,data,catalog};
}
const rows=(page:Page)=>page.getByRole('list',{name:'歌曲',exact:true}).locator(':scope>li');
const search=(page:Page)=>page.getByRole('searchbox',{name:'搜尋歌曲',exact:true});
test.use({musicMatches:true});

test('song search covers later songs and all text fields, combines roles and preserves unrelated URL state without writes',async({page,context})=>{
 await login(context);const {id}=await fixture(page,context),writes:string[]=[];page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.url());});
 await page.goto('/beta/interests/anime/'+id+'?extra=keep&songs=24#origin');await expect(rows(page)).toHaveCount(24);await page.getByRole('button',{name:'搜尋歌曲',exact:true}).click();await search(page).fill('ＳＰＥＣＩＡＬ');
 await expect(rows(page)).toHaveCount(1);await expect(rows(page)).toContainText('歌曲 29');await expect(page).toHaveURL(origin+'/beta/interests/anime/'+id+'?extra=keep&songQ='+encodeURIComponent('ＳＰＥＣＩＡＬ')+'#origin');
 for(const q of ['ＡＩＭＥＲ','罕見備註','歌曲 29']){await search(page).fill(q);await expect(rows(page)).toHaveCount(1);await expect(rows(page)).toContainText('歌曲 29');}
 await page.getByText('篩選',{exact:true}).click();await selectControl(page.getByRole('combobox',{name:'曲目用途',exact:true}),{label:'OP'});await expect(page.getByText('沒有符合的歌曲。',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'清除篩選',exact:true}).click();await expect(search(page)).toHaveValue('歌曲 29');await expect(rows(page)).toHaveCount(1);
 if(!await page.getByRole('combobox',{name:'曲目用途',exact:true}).isVisible())await page.getByText('篩選',{exact:true}).click();await selectControl(page.getByRole('combobox',{name:'曲目用途',exact:true}),{label:'OP'});await page.getByRole('button',{name:'清除歌曲條件',exact:true}).click();await expect(rows(page)).toHaveCount(12);await expect(page).toHaveURL(origin+'/beta/interests/anime/'+id+'?extra=keep#origin');expect(writes).toEqual([]);
});

test('music navigation returns to song query, role, expansion, hash and focused link',async({page,context})=>{
 await login(context);const {id}=await fixture(page,context),path='/beta/interests/anime/'+id+'?songQ='+encodeURIComponent('歌曲')+'&songRole=OP&songs=24&extra=keep#origin';
 await page.goto(path);await expect(rows(page)).toHaveCount(15);const link=rows(page).last().getByRole('link',{name:'音樂詞條',exact:true});await link.scrollIntoViewIfNeeded();const y=await page.evaluate(()=>scrollY);await link.click();await expect(page).toHaveURL(origin+'/beta/interests/music/sub-4');
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+path);await expect(search(page)).toHaveValue('歌曲');await expect(rows(page)).toHaveCount(15);await expect(link).toBeFocused();expect(Math.abs(await page.evaluate(()=>scrollY)-y)).toBeLessThanOrEqual(2);
 await page.reload();await expect(rows(page)).toHaveCount(15);await expect(search(page)).toHaveValue('歌曲');
});

test('related anime return waits for a fresh catalog before restoring the original link and position',async({page,context})=>{
 await login(context);const {id,target,catalog}=await fixture(page,context);let calls=0,release!:()=>void,started!:()=>void;const gate=new Promise<void>(r=>release=r),pending=new Promise<void>(r=>started=r);
 await page.route('**/api/v2/anime?*',async route=>{calls++;if(calls===2){started();await gate;}await route.fulfill({json:catalog});});
 try{
  const path='/beta/interests/anime/'+id+'?songQ='+encodeURIComponent('歌曲')+'&songRole=OP&songs=24#origin';await page.goto(path);const link=page.getByRole('list',{name:'相關作品',exact:true}).getByRole('link',{name:'續作',exact:true});await expect(link).toHaveAttribute('href','/beta/interests/anime/'+target);
  await expect(page.getByRole('link',{name:/未收錄作品.*Bangumi/})).toHaveAttribute('href','https://bgm.tv/subject/102');await link.scrollIntoViewIfNeeded();const y=await page.evaluate(()=>scrollY);await link.click();await expect(page).toHaveURL(origin+'/beta/interests/anime/'+target);
  await page.getByRole('button',{name:'返回',exact:true}).click();await pending;await expect(link).toHaveCount(0);release();await expect(page).toHaveURL(origin+path);await expect(rows(page)).toHaveCount(15);await expect(link).toBeFocused();expect(Math.abs(await page.evaluate(()=>scrollY)-y)).toBeLessThanOrEqual(2);
 }finally{release();}
});

test('a failed related catalog hides stale destinations, retains relation text and retries without hiding the detail',async({page,context})=>{
 await login(context);const {target,catalog}=await fixture(page,context);let failed=false;
 await page.route('**/api/v2/anime?*',route=>failed?route.fulfill({status:503,json:{code:'TEMPORARY',message:'詞庫暫時無法讀取'}}):route.fulfill({json:catalog}));
 await page.goto('/beta/interests/anime');await expect(page.getByRole('list',{name:'番劇',exact:true})).toBeVisible();failed=true;await page.getByRole('list',{name:'番劇',exact:true}).getByRole('link').filter({has:page.getByText('番劇工具',{exact:true})}).click();await expect(page.getByRole('heading',{level:1})).toHaveText('番劇工具');
 const list=page.getByRole('list',{name:'相關作品',exact:true});await expect(list).toContainText('續作');await expect(list.getByRole('link')).toHaveCount(0);await expect(page.getByText('詞庫暫時無法讀取',{exact:true})).toBeVisible();failed=false;await page.getByRole('button',{name:'重新讀取',exact:true}).click();await expect(list.getByRole('link',{name:'續作',exact:true})).toHaveAttribute('href','/beta/interests/anime/'+target);
});

test('guest reading validates unknown role and expansion values and never requests personal anime data',async({page,context})=>{
 await login(context);const {id,data,catalog}=await fixture(page,context);await context.clearCookies();await page.route('**/api/v2/anime/'+id,route=>route.fulfill({json:{...data,canEdit:false}}));await page.route('**/api/v2/anime?*',route=>route.fulfill({json:{entries:catalog.entries.map(entry=>({...entry,viewerCount:null}))}}));
 const privateCalls:string[]=[];page.on('request',r=>{if(r.url().includes('/me/anime'))privateCalls.push(r.url());});await page.goto('/beta/interests/anime/'+id+'?songRole=constructor&songs=-3');await expect(rows(page)).toHaveCount(12);await expect(page.getByRole('link',{name:'登入保存觀看記錄',exact:true})).toBeVisible();await expect(page.getByRole('list',{name:'相關作品',exact:true}).getByRole('link')).toHaveCount(2);await expect(page.getByRole('button',{name:'會唱',exact:true})).toHaveCount(0);expect(privateCalls).toEqual([]);
 await page.goto('/beta/interests/anime/'+id+'?songs=9007199254740992');await expect(rows(page)).toHaveCount(12);
});

test('keyboard search ignores progress typing and composition; Escape clears only the song query',async({page,context})=>{
 await login(context);const {id}=await fixture(page,context);await page.goto('/beta/interests/anime/'+id+'?songRole=OP&extra=keep#origin');const progress=page.getByRole('spinbutton',{name:'已看集數',exact:true});await expect(progress).toBeEnabled();await progress.focus();await progress.press('/');await expect(search(page)).toHaveCount(0);
 await page.keyboard.press('Control+k');await expect(search(page)).toBeFocused();await search(page).fill('歌曲');await search(page).evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,isComposing:true})));await expect(search(page)).toHaveValue('歌曲');await search(page).press('Escape');await expect(search(page)).toHaveCount(0);await expect(page).toHaveURL(origin+'/beta/interests/anime/'+id+'?songRole=OP&extra=keep#origin');await expect(page.getByRole('button',{name:'搜尋歌曲',exact:true})).toBeFocused();
});

test('related destinations and catalog requests stay in their captured group',async({page,context})=>{
 await login(context);const {data,catalog}=await fixture(page,context),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),source='a_'+'1'.repeat(24),targetFor=(group:string)=>'a_'+(group===a?'2':'3').repeat(24),calls:{path:string;scope:string|undefined;method:string}[]=[];
 await page.route('**/api/v2/groups/**',route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.split('/')[4]!,letter=group===a?'A':'B',target=targetFor(group);
  if(path.endsWith('/session'))return route.fulfill({json:{group:{id:group,name:letter+' 群',revision:1,status:'active',role:'member',membershipRevision:1},profile:{nickname:letter+' 稱呼',revision:1},policy:{revision:1,policy:{}},musicEpoch:0,musicAccess:{enabled:true,ready:true,revision:1},scope:letter.toLowerCase().repeat(64)}});
  if(path.endsWith('/appearance'))return route.fallback();
  calls.push({path,scope:request.headers()['x-group-scope'],method:request.method()});
  if(path.endsWith('/me/anime'))return route.fulfill({json:{shared:false,revision:0,preferences:[],skills:[]}});
  if(path.endsWith('/anime'))return route.fulfill({json:{entries:catalog.entries.map((entry,i)=>({...entry,id:i===0?source:target,sourceId:i===0?null:101}))}});
  if(path.endsWith('/anime/'+source))return route.fulfill({json:{...data,entry:{...data.entry,id:source,title:letter+' 作品'},related:[{sourceId:101,title:letter+' 續作',relation:'續作'}]}});
  if(path.endsWith('/anime/'+target))return route.fulfill({json:{...data,entry:{...data.entry,id:target,title:letter+' 續作'},songs:[],related:[]}});
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'未知群入口'}});
 });
 for(const group of [a,b]){const letter=group===a?'A':'B',path='/g/'+group+'/beta/interests/anime/'+source+'?songRole=OP&songs=24';await page.goto(path);const link=page.getByRole('list',{name:'相關作品',exact:true}).getByRole('link',{name:letter+' 續作',exact:true});await expect(link).toHaveAttribute('href','/g/'+group+'/beta/interests/anime/'+targetFor(group));await link.click();await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+path);await expect(link).toBeFocused();await expect(page.getByRole('heading',{level:1})).toHaveText(letter+' 作品');}
 for(const group of [a,b])for(const suffix of ['/anime','/anime/'+source,'/me/anime'])expect(calls.some(call=>call.path==='/api/v2/groups/'+group+suffix)).toBe(true);
 expect(calls.length).toBeGreaterThan(0);expect(calls.every(call=>call.method==='GET'&&call.scope===(call.path.includes(a)?'a':'b').repeat(64))).toBe(true);
});

for(const width of [320,390,731,768,1440])test('song and related controls wrap at '+width+'px in both themes',async({page,context})=>{
 await login(context);const {id}=await fixture(page,context,true);await page.setViewportSize({width,height:740});
 for(const colorScheme of ['light','dark'] as const){await page.emulateMedia({colorScheme,reducedMotion:'reduce'});await page.goto('/beta/interests/anime/'+id+'?songRole=OP&songQ=Long&songs=24');await expect(rows(page)).toHaveCount(15);await expect(page.getByRole('list',{name:'相關作品',exact:true}).getByRole('link')).toHaveCount(2);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await search(page).fill('missing');await expect(page.getByRole('button',{name:'清除歌曲條件',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});
