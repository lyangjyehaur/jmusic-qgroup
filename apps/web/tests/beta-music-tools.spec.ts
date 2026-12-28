import {test,expect} from './fixtures';
import type {BrowserContext,Page} from '@playwright/test';
import {selectControl} from './kimi-controls';
import {denyDraftWrites,durableRows,damageDraft} from './draft-helpers';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function auth(context:BrowserContext){const viewer=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'x-account-scope':viewer.scope,'x-csrf-token':viewer.csrf,'idempotency-key':crypto.randomUUID()};}
async function profile(context:BrowserContext){return(await context.request.get('/api/v2/me/music',{headers:await auth(context)})).json();}
const editFields=(page:Page)=>page.getByRole('button',{name:'編輯成分資料',exact:true}),editContact=(page:Page)=>page.getByRole('button',{name:'編輯聯絡 QQ',exact:true});
const image=(page:Page)=>page.getByRole('img',{name:'音樂成分分享圖片；完整詞條可見下方清單',exact:true});
test.use({musicMatches:true});

test('fields open from the music menu, save in one dialog and preserve selections and return focus',async({page,context})=>{
 await login(context);const before=await profile(context);await page.goto('/beta/me/music');await page.getByRole('button',{name:'更多成分功能'}).click();await page.getByRole('menuitem',{name:'成分資料',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/me/music/details');
 await editFields(page).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('成分稱呼',{exact:true}).fill('新版成分稱呼');await dialog.getByLabel('私人留言',{exact:true}).fill('保留原可見範圍');await selectControl(dialog.getByRole('combobox',{name:'性別',exact:true}),{label:'女'});await dialog.getByRole('checkbox',{name:'在成分卡公開性別'}).check();await dialog.getByRole('button',{name:'保存成分資料',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(editFields(page)).toBeFocused();
 expect((await profile(context)).selections).toEqual(before.selections);const fields=await(await context.request.get('/api/v2/me/music/fields',{headers:await auth(context)})).json();expect(fields).toMatchObject({name:'新版成分稱呼',note:'保留原可見範圍',gender:'female',genderPublic:true});
 await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/me/music');await expect(page.getByRole('button',{name:'更多成分功能'})).toBeFocused();
});

test('music menu return waits for a slow local draft read before restoring focus',async({page,context})=>{
 await login(context);await page.goto('/beta/me/music');const menu=page.getByRole('button',{name:'更多成分功能'});await expect(menu).toBeEnabled();
 await page.evaluate(()=>{
  const original=IDBIndex.prototype.getAll;
  IDBIndex.prototype.getAll=function(query,count){
   const request=original.call(this,query,count);
   if(this.objectStore.name==='versions'){
    let callback:typeof request.onsuccess=null;
    Object.defineProperty(request,'onsuccess',{get:()=>callback,set:(value:typeof callback)=>{callback=value;}});
    request.addEventListener('success',event=>{const ready=callback;setTimeout(()=>ready?.call(request,event),400);},{once:true});
   }
   return request;
  };
 });
 await menu.click();await page.getByRole('menuitem',{name:'成分資料',exact:true}).click();await expect(editFields(page)).toBeEnabled();await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/me/music');await expect(menu).toBeDisabled();await expect(menu).toBeFocused();
});

test('closing fields preserves a shared draft and a lost response retries the identical request after reload',async({page,context})=>{
 await login(context);await page.goto('/beta/me/music/details');await editFields(page).click();await page.getByLabel('私人留言',{exact:true}).fill('關閉後接續');await expect.poll(async()=>(await durableRows(page)).some(row=>row.key.includes('music:fields:')&&row.raw.includes('關閉後接續'))).toBe(true);await page.keyboard.press('Escape');await expect(editFields(page)).toBeFocused();await editFields(page).click();await expect(page.getByLabel('私人留言',{exact:true})).toHaveValue('關閉後接續');
 const attempts:{key:string;body:unknown}[]=[];let lose=true;await page.route('**/api/v2/me/music/fields',async route=>{if(route.request().method()==='PUT'){attempts.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});if(lose){lose=false;await route.fetch();return route.abort();}}return route.continue();});
 await page.getByRole('button',{name:'保存成分資料',exact:true}).click();await expect(page.getByRole('button',{name:'重試保存資料',exact:true})).toBeEnabled();page.on('dialog',dialog=>void dialog.accept());await page.reload();await editFields(page).click();await page.getByRole('button',{name:'重試保存資料',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);
 await page.goto('/me/music/details');await expect(page.getByLabel('私人留言',{exact:true})).toHaveValue('關閉後接續');
});

test('fields keep custom gender and local input through a version conflict until explicit review',async({page,context})=>{
 await login(context);const p=await profile(context),headers=await auth(context);const current=await(await context.request.get('/api/v2/me/music/fields',{headers})).json();expect(current.gender).toBe('不可外洩性別');expect((await context.request.put('/api/v2/me/music/fields',{headers,data:{profileId:current.profileId,musicEpoch:0,revision:current.revision,name:current.name,note:'原留言',gender:current.gender,genderPublic:false}})).status()).toBe(200);
 await page.goto('/beta/me/music/details');await editFields(page).click();await expect(page.getByLabel('自訂性別',{exact:true})).toHaveValue(current.gender);await expect(page.getByLabel('自訂性別',{exact:true})).toHaveAttribute('readonly','');await page.getByLabel('私人留言',{exact:true}).fill('本機修改');
 const latest=await(await context.request.get('/api/v2/me/music/fields',{headers:await auth(context)})).json();expect((await context.request.put('/api/v2/me/music/fields',{headers:await auth(context),data:{profileId:latest.profileId,musicEpoch:0,revision:latest.revision,name:'其他裝置稱呼',note:latest.note,gender:latest.gender,genderPublic:latest.genderPublic}})).status()).toBe(200);
 await page.getByRole('button',{name:'保存成分資料',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'成分資料已變更'}).first()).toBeVisible();await page.getByRole('button',{name:'核對目前資料',exact:true}).click();await expect(page.getByLabel('私人留言',{exact:true})).toHaveValue('本機修改');await expect(page.getByLabel('自訂性別',{exact:true})).toHaveValue(current.gender);await page.getByRole('button',{name:'保存成分資料',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);expect((await profile(context)).selections).toEqual(p.selections);expect((await(await context.request.get('/api/v2/me/music/fields',{headers:await auth(context)})).json()).gender).toBe(current.gender);
});

test('contact edits, clears and returns from its own member card with the same profile',async({page,context})=>{
 await login(context);const before=await profile(context);await page.goto('/beta/me/music/contact');await editContact(page).click();const input=page.getByLabel('聯絡 QQ',{exact:true});await input.fill('12');await expect(page.getByRole('button',{name:'保存聯絡 QQ',exact:true})).toBeDisabled();await input.fill('123456');await page.getByRole('button',{name:'保存聯絡 QQ',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(editContact(page)).toBeFocused();await expect(page.locator('.beta-music-data')).toContainText('123456');
 await page.getByRole('link',{name:'查看我的成分卡',exact:true}).click();await page.getByRole('button',{name:'返回',exact:true}).click();await expect(page).toHaveURL(origin+'/beta/me/music/contact');await expect(page.getByRole('link',{name:'查看我的成分卡',exact:true})).toBeFocused();
 await editContact(page).click();await input.fill('');await page.getByRole('button',{name:'保存聯絡 QQ',exact:true}).click();await expect(page.getByText('未填寫聯絡 QQ。',{exact:true})).toBeVisible();expect((await profile(context)).selections).toEqual(before.selections);
});

test('a lost contact write remains retryable through reload and shares the old editor record',async({page,context})=>{
 await login(context);await page.goto('/beta/me/music/contact');await editContact(page).click();await page.getByLabel('聯絡 QQ',{exact:true}).fill('654321');const attempts:{key:string;body:unknown}[]=[];let lose=true;
 await page.route('**/api/v2/me/music/contact',async route=>{if(route.request().method()==='PUT'){attempts.push({key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});if(lose){lose=false;await route.fetch();return route.abort();}}return route.continue();});
 await page.getByRole('button',{name:'保存聯絡 QQ',exact:true}).click();await expect(page.getByRole('button',{name:'重試保存聯絡 QQ',exact:true})).toBeEnabled();page.on('dialog',dialog=>void dialog.accept());await page.reload();await editContact(page).click();await page.getByRole('button',{name:'重試保存聯絡 QQ',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);await page.goto('/me/music/contact');await expect(page.getByLabel('聯絡 QQ',{exact:true})).toHaveValue('654321');
});

test('local storage failures send no field or contact writes and damaged data remains recoverable',async({page,context})=>{
 await login(context);let writes=0;page.on('request',request=>{if(request.method()==='PUT')writes++;});await page.goto('/beta/me/music/details');await editFields(page).click();await denyDraftWrites(page,'music:fields:');await page.getByLabel('私人留言',{exact:true}).fill('不能丟失');await page.getByRole('button',{name:'保存成分資料',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'無法保存原稿及操作編號'}).first()).toBeVisible();expect(writes).toBe(0);
 const clean=await context.newPage();await clean.goto('/beta/me/music/contact');await editContact(clean).click();await clean.getByLabel('聯絡 QQ',{exact:true}).fill('123456');await expect.poll(async()=>(await durableRows(clean)).some(row=>row.key.includes('music:contact:'))).toBe(true);await damageDraft(clean,'music:contact:','damaged contact draft');clean.on('dialog',dialog=>void dialog.accept());await clean.reload();await clean.getByRole('button',{name:'保全原稿後繼續',exact:true}).click();await expect.poll(async()=>(await durableRows(clean,'versions')).some(row=>row.raw==='damaged contact draft')).toBe(true);await editContact(clean).click();await expect(clean.getByLabel('聯絡 QQ',{exact:true})).toBeEnabled();await clean.close();
});

test('sharing the current draft changes no business data, keeps private fields out and copies full text',async({page,context})=>{
 await login(context);const before=await profile(context);await page.addInitScript(()=>{const w=window as any;w.shareLines=[];w.shareCopied='';const original=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){w.shareLines.push(text);return original.call(this,text,x,y,maxWidth);};Object.defineProperty(navigator,'clipboard',{value:{writeText:async(text:string)=>{w.shareCopied=text;}},configurable:true});});
 let writes=0;page.on('request',request=>{if(!['GET','HEAD'].includes(request.method()))writes++;});await page.goto('/beta/me/music');await page.getByRole('searchbox',{name:'搜尋音樂詞條'}).fill('米津');await page.getByRole('button',{name:'加入 米津玄師',exact:true}).click();await page.getByRole('button',{name:'更多成分功能'}).click();await page.getByRole('menuitem',{name:'分享成分',exact:true}).click();await page.getByRole('button',{name:'保留原稿並離開',exact:true}).click();await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();await expect(image(page)).toBeVisible();await page.getByRole('button',{name:'複製詞條清單',exact:true}).click();expect(await page.evaluate(()=>(window as any).shareCopied)).toContain('米津玄師');expect(await page.evaluate(()=>(window as any).shareLines.join(''))).not.toMatch(/csrf|private-pin|私人留言|性別/);expect(writes).toBe(0);expect((await profile(context)).selections).toEqual(before.selections);
});

test('share options redraw the prepared PNG and clipboard failure opens and selects the full list',async({page,context})=>{
 await login(context);await page.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('blocked');}},configurable:true});Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true});});await page.goto('/beta/me/music/share');await expect(image(page)).toBeVisible();const src=await image(page).getAttribute('src');await page.getByText('圖片選項',{exact:true}).click();await expect(page.getByRole('checkbox',{name:'包含我的聯絡 QQ',exact:true})).not.toBeChecked();await expect(page.getByRole('checkbox',{name:'包含推薦同好',exact:true})).not.toBeChecked();await expect(page.getByRole('combobox',{name:'分享推薦排序',exact:true})).toHaveCount(0);await page.getByRole('checkbox',{name:'包含推薦同好',exact:true}).check();await expect(page.getByRole('combobox',{name:'分享推薦排序',exact:true})).toBeVisible();await selectControl(page.getByRole('combobox',{name:'圖片配色'}),{label:'淺色'});await expect(image(page)).not.toHaveAttribute('src',src!);const download=page.waitForEvent('download');await page.getByRole('button',{name:'分享圖片',exact:true}).click();expect((await download).suggestedFilename()).toBe('我的音樂成分.png');await page.getByRole('button',{name:'複製詞條清單',exact:true}).click();const text=page.getByRole('textbox',{name:'詞條清單',exact:true});await expect(text).toBeFocused();expect(await text.evaluate((element:HTMLTextAreaElement)=>element.selectionEnd-element.selectionStart)).toBeGreaterThan(0);
});

test('an account switch hides previous share identity and data editing',async({page,context})=>{
 await login(context);await page.goto('/beta/me/music/details');await editFields(page).click();await page.getByLabel('私人留言',{exact:true}).fill('小青私稿');await expect.poll(async()=>(await durableRows(page)).some(row=>row.raw.includes('小青私稿'))).toBe(true);await login(context,'bob');await page.getByRole('button',{name:'保存成分資料',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'目前帳號已變更'}).first()).toBeVisible();page.on('dialog',dialog=>void dialog.accept());await page.reload();await editFields(page).click();await expect(page.getByLabel('私人留言',{exact:true})).not.toHaveValue('小青私稿');await page.keyboard.press('Escape');await page.goto('/beta/me/music/share');await expect(image(page)).toBeVisible();await page.getByRole('button',{name:'查看詞條清單',exact:true}).click();await expect(page.getByRole('textbox',{name:'詞條清單'})).not.toContainText('小青私稿');
});

test('group contact recovery stays with its original group while another group keeps separate data',async({page,context})=>{
 await login(context);const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),p=await profile(context),states=new Map([[a,{contactQQ:'111111',revision:0}],[b,{contactQQ:'222222',revision:0}]]),attempts:{path:string;key:string;body:unknown}[]=[];let lose=true;
 await page.route('**/api/v2/groups/**',async route=>{
  const path=new URL(route.request().url()).pathname,group=path.split('/')[4]!,state=states.get(group);if(!state)return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'未知群'}});
  if(path.endsWith('/session'))return route.fulfill({json:{group:{id:group,name:group===a?'A 群':'B 群',revision:1,status:'active',role:'member',membershipRevision:1},profile:{nickname:group===a?'A 稱呼':'B 稱呼',revision:1},policy:{revision:1,policy:{}},musicEpoch:0,musicAccess:{enabled:true,ready:true,revision:1},scope:(group===a?'a':'b').repeat(64)}});
  if(path.endsWith('/me/music/contact')){
   if(route.request().method()==='PUT'){attempts.push({path,key:route.request().headers()['idempotency-key']!,body:route.request().postDataJSON()});state.contactQQ=(attempts.at(-1)!.body as any).contactQQ;state.revision=1;if(lose){lose=false;return route.abort();}}
   return route.fulfill({json:{profileId:p.id,...state,source:'self_reported'}});
  }
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'沒有其他群入口'}});
 });
 await page.goto('/g/'+a+'/beta/me/music/contact');await editContact(page).click();await expect(page.getByLabel('聯絡 QQ',{exact:true})).toHaveValue('111111');await page.getByLabel('聯絡 QQ',{exact:true}).fill('333333');await page.getByRole('button',{name:'保存聯絡 QQ',exact:true}).click();await expect(page.getByRole('button',{name:'重試保存聯絡 QQ',exact:true})).toBeEnabled();page.on('dialog',dialog=>void dialog.accept());
 await page.goto('/g/'+b+'/beta/me/music/contact');await editContact(page).click();await expect(page.getByLabel('聯絡 QQ',{exact:true})).toHaveValue('222222');await page.keyboard.press('Escape');await page.goto('/g/'+a+'/beta/me/music/contact');await editContact(page).click();await page.getByRole('button',{name:'重試保存聯絡 QQ',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);expect(states.get(b)).toEqual({contactQQ:'222222',revision:0});
});

for(const width of [320,390,1440])test('music tools and short-screen dialogs fit '+width+'px in both themes',async({page,context})=>{
 await login(context);await page.setViewportSize({width,height:640});for(const colorScheme of ['light','dark'] as const){await page.emulateMedia({colorScheme});for(const path of ['/beta/me/music/details','/beta/me/music/contact','/beta/me/music/share']){await page.goto(path);await expect(page.getByRole('heading',{level:1})).toBeVisible();if(path.endsWith('share'))await expect(image(page)).toBeVisible();else{await(path.endsWith('details')?editFields(page):editContact(page)).click();const box=await page.getByRole('dialog').boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width);await page.keyboard.press('Escape');}expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}}
});
