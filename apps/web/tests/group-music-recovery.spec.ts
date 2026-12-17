import {test,expect,type Page,type Route} from '@playwright/test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
const root=fileURLToPath(new URL('../../../',import.meta.url)),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64),id='11111111-1111-4111-8111-111111111111';
let code='',styles='';
const fixtureHTML='<link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>';
async function fixtureAsset(route:Route,path:string){
 if(path==='/fixture.js'){await route.fulfill({contentType:'text/javascript',body:code});return true;}
 if(path==='/fixture.css'){await route.fulfill({contentType:'text/css',body:styles});return true;}
 return false;
}
test.beforeAll(async()=>{const result=await build({absWorkingDir:root,entryPoints:['apps/web/testsupport/group-page-lifetime.tsx'],outdir:'group-music-recovery-fixture',bundle:true,write:false,format:'iife',platform:'browser',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'layout-probe',setup(build){build.onResolve({filter:/^virtual:qgroup-vendor-pages\.css$/},()=>({path:root+'node_modules/yahha-ui/dist/style.css'}));build.onResolve({filter:/^\.\/layout$/},args=>args.importer.endsWith('/group-entry.tsx')?{path:fileURLToPath(new URL('../testsupport/group-page-lifetime.tsx',import.meta.url))}:undefined);build.onLoad({filter:/\/analytics\.ts$/},()=>({contents:'export const analyticsRequest=()=>{};',loader:'ts'}));}}]});code=result.outputFiles.find(file=>file.path.endsWith('.js'))!.text;styles=result.outputFiles.find(file=>file.path.endsWith('.css'))!.text;});
const result=(status='authorized')=>({status,claimId:id,expiresAt:'2027-01-01T00:00:00Z',profileId:status==='unavailable'?'':'m_'+'1'.repeat(24),name:status==='unavailable'?'':'原成分',legacyQQ:status==='unavailable'?'':'10001',targetNickname:status==='unavailable'?'':'本群帳號'});
async function setup(page:Page,authenticated=true){
 const requests:{path:string;method:string;query:string;body:any}[]=[],state={status:{status:'none'} as any,authority,fail:false,authenticated,member:authenticated};
 await page.route('https://lifetime.invalid/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname,method=route.request().method();
  if(await fixtureAsset(route,path))return;
  if(path==='/'){await route.fulfill({contentType:'text/html',body:fixtureHTML});return;}
  requests.push({path,method,query:url.search,body:route.request().postDataJSON()});
  if(path==='/__oauth'){await route.fulfill({body:'QQ 授權測試入口'});return;}
  if(path==='/api/v2/session'){await route.fulfill({json:{authenticated:state.authenticated,scope,csrf:'csrf',...(state.authenticated?{nickname:'global',administrator:false,musicEpoch:0,qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}}:{}),qqEnabled:true,privacyVersion:'v1',privacyAccepted:false,nameRegistrationEnabled:false,navigationMode:'group_isolated',musicAccess:{enabled:false,ready:false,revision:0}}});return;}
  if(path==='/api/v2/groups/'+a+'/session'){
   if(!state.authenticated||!state.member){await route.fulfill({status:404,json:{code:'GROUP_NOT_FOUND',message:'沒有會員資格'}});return;}
   await route.fulfill({json:{group:{id:a,name:'A',revision:1,status:'active',role:'member',membershipRevision:1},profile:{nickname:'本群帳號',revision:1},policy:{revision:1,policy:{}},musicEpoch:0,musicAccess:{enabled:false,ready:false,revision:1},scope:state.authority}});return;
  }
  if(path==='/api/v2/groups/'+a+'/music/claim/session'){await route.fulfill({json:{groupId:a,scope:state.authority}});return;}
  if(path==='/api/v2/groups/'+a+'/music/claim'){
   if(state.fail){await route.fulfill({status:503,json:{code:'INTERNAL_ERROR',message:'暫時無法核對'}});return;}
   await route.fulfill({json:state.status});return;
  }
  if(path==='/api/v2/groups/'+a+'/music/claim/start'){state.status={...result('pending'),claimId:route.request().postDataJSON().requestId};await route.fulfill({json:state.status});return;}
  if(path==='/api/v2/auth/qq/start'){await route.fulfill({json:{authorizeUrl:'https://lifetime.invalid/__oauth'}});return;}
  if(path==='/api/v2/groups/'+a+'/music/claim/cancel'){state.status={status:'none'};await route.fulfill({json:state.status});return;}
  await route.fulfill({status:404,json:{code:'NOT_FOUND',message:'沒有對應入口'}});
 });
 await page.goto('https://lifetime.invalid/?start='+encodeURIComponent('/g/'+a+'/me/music/recover'));
 await expect(page.getByRole('heading',{name:'找回成分',exact:true})).toBeVisible();
 return {requests,state};
}
async function original(page:Page,action='finish'){
 return page.evaluate(async({a,b,scope,id,action})=>{
  const s=(window as any).groupLifetime,key='qgroup:rebuild:group:'+a+':music:claim:v1:'+scope,other=key.replace(a,b),raw=JSON.stringify({version:'group_page_draft_v1',groupId:a,accountScope:scope,authorityScope:'c'.repeat(64),raw:JSON.stringify({requestId:id,legacyQQ:'10001',...(action?{action}:{})})}),bRaw=raw.replace(a,b);
  await s.saveDraft((await s.openDraft(key,scope)).handle,raw);await s.saveDraft((await s.openDraft(other,scope)).handle,bRaw);return {key,raw,other,bRaw};
 },{a,b,scope,id,action});
}
const refresh=(page:Page)=>page.getByRole('button',{name:'核對找回狀態',exact:true});
async function saved(page:Page){return page.evaluate(async({scope,a,b})=>{const s=(window as any).groupLifetime;return [...await s.listDurableDrafts(scope,a),...await s.listDurableDrafts(scope,b)];},{scope,a,b});}
async function versions(page:Page){return page.evaluate(async({scope,a,b})=>{const s=(window as any).groupLifetime;return [...await s.listDurableVersions(scope,a),...await s.listDurableVersions(scope,b)];},{scope,a,b});}
async function noSecrets(page:Page){expect(JSON.stringify([await saved(page),await versions(page)])).not.toMatch(/123456|pin_proof|input_digest|authorizeUrl/);}
for(const member of [true,false])test(`${member?'member':'admitted visitor'} starts only the captured group and explicitly binds account QQ authorization`,async({page})=>{
 const s=await setup(page,member);await expect(page.getByLabel('舊 QQ',{exact:true})).toBeEnabled();await page.getByLabel('舊 QQ',{exact:true}).fill('10001');await page.getByLabel('原口令',{exact:true}).fill('123456');await page.getByRole('checkbox',{name:/確認以舊資料驗證/}).check();await page.getByRole('button',{name:'驗證原口令',exact:true}).click();
 await expect(page.getByRole('button',{name:'前往 QQ 授權找回',exact:true})).toBeVisible();await noSecrets(page);
 const rows=await saved(page);expect(rows).toHaveLength(1);expect(rows[0].key).toContain(':group:'+a+':');expect(JSON.parse(JSON.parse(rows[0].raw).raw)).toEqual({requestId:s.state.status.claimId,legacyQQ:'10001'});
 await page.getByRole('checkbox',{name:/我已閱讀並同意/}).check();await page.getByRole('button',{name:'前往 QQ 授權找回',exact:true}).click();await expect(page).toHaveURL('https://lifetime.invalid/__oauth');
 const auth=s.requests.filter(r=>r.path.endsWith('/auth/qq/start'));expect(auth).toHaveLength(1);expect(auth[0]!.path).toBe('/api/v2/auth/qq/start');expect(auth[0]!.body).toMatchObject({musicClaimId:s.state.status.claimId,musicClaimGroupId:a,mode:member?'bind':'login'});expect(auth[0]!.body).not.toHaveProperty('pin');expect(s.requests.some(r=>r.path.includes(b))).toBe(false);
});
test('completed claim after authority change preserves exact original bytes and resolves by GET without replay',async({page})=>{
 const s=await setup(page),old=await original(page);s.state.status=result('completed');await page.reload();await expect(page.getByRole('link',{name:'編輯原成分',exact:true})).toBeVisible();expect((await saved(page)).find((r:any)=>r.key===old.key).raw).toBe(old.raw);
 await refresh(page).click();await expect.poll(async()=>(await saved(page)).find((r:any)=>r.key===old.key)?.raw).toBe(JSON.stringify({version:'group_page_draft_v1',groupId:a,accountScope:scope,authorityScope:authority,raw:'null'}));expect((await versions(page)).some((r:any)=>r.raw===old.raw)).toBe(true);expect((await saved(page)).find((r:any)=>r.key===old.other).raw).toBe(old.bRaw);expect(s.requests.filter(r=>r.method==='POST')).toHaveLength(0);await noSecrets(page);
});
test('successful visitor linking opens the member editor while the previous admission refresh is still pending',async({page})=>{
 const s=await setup(page),sessionURL='https://lifetime.invalid/api/v2/groups/'+a+'/session';s.state.member=false;s.state.status=result('authorized');
 await page.reload();await expect(page.getByRole('button',{name:'確認關聯原成分',exact:true})).toBeVisible();
 let seen!:()=>void,release!:()=>void,memberReads=0;
 const started=new Promise<void>(r=>seen=r),gate=new Promise<void>(r=>release=r);
 await page.route(sessionURL,async route=>{
  if(++memberReads===1){seen();await gate;}
  await route.fulfill({json:{group:{id:a,name:'A',revision:1,status:'active',role:'member',membershipRevision:1},profile:{nickname:'本群帳號',revision:1},policy:{revision:1,policy:{}},musicEpoch:1,musicAccess:{enabled:false,ready:false,revision:1},scope:authority}}).catch(()=>{});
 });
 await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/me/music',route=>route.fulfill({json:null}));
 let finishes=0;
 await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/music/claim/finish',async route=>{finishes++;s.state.member=true;s.state.status=result('completed');await route.fulfill({json:s.state.status});});
 try{
  await page.getByRole('checkbox',{name:/確認這是我的原成分/}).check();await page.getByRole('button',{name:'確認關聯原成分',exact:true}).click();
  await started;await page.getByRole('link',{name:'編輯原成分',exact:true}).click();
  await expect(page.getByTestId('local')).toHaveText('/me/music');await expect(page.getByTestId('music')).toHaveText('loaded');
  expect(memberReads).toBeGreaterThanOrEqual(2);expect(finishes).toBe(1);await noSecrets(page);
 }finally{release();}
});
test('revoked original finish can be retired locally only after an explicit read, with no authorization or finish POST',async({page})=>{
 const s=await setup(page),old=await original(page);s.state.status=result('unavailable');await page.reload();const retire=page.getByRole('button',{name:'結束失效的原操作',exact:true});await expect(retire).toBeDisabled();await expect(page.getByRole('button',{name:'確認原關聯操作結果',exact:true})).toHaveCount(0);await refresh(page).click();await expect(retire).toBeEnabled();await retire.click();expect((await versions(page)).some((r:any)=>r.raw===old.raw)).toBe(true);expect((await saved(page)).find((r:any)=>r.key===old.other).raw).toBe(old.bRaw);expect(s.requests.filter(r=>r.method==='POST')).toHaveLength(0);
});
test('revoked status with no local QQ can cancel only its exact claim ID and saves no secret',async({page})=>{
 const s=await setup(page);s.state.status=result('unavailable');await page.reload();await expect(page.getByRole('button',{name:'取消找回',exact:true})).toBeEnabled();await page.getByRole('button',{name:'取消找回',exact:true}).click();await expect(page.getByText('已取消找回，原成分與目前帳號均保留。',{exact:true})).toBeVisible();expect(s.requests.filter(r=>r.method==='POST').map(r=>({path:r.path,body:r.body}))).toEqual([{path:'/api/v2/groups/'+a+'/music/claim/cancel',body:{claimId:id,confirm:true}}]);await noSecrets(page);
});
test('claim service outage leaves original and other group bytes unchanged',async({page})=>{
 const s=await setup(page),old=await original(page);s.state.fail=true;await page.reload();await expect(page.getByText('暫時無法核對',{exact:true})).toBeVisible();expect((await saved(page)).find((r:any)=>r.key===old.key).raw).toBe(old.raw);expect((await saved(page)).find((r:any)=>r.key===old.other).raw).toBe(old.bRaw);expect(s.requests.filter(r=>r.method==='POST')).toHaveLength(0);
});
test('damaged scoped session record downloads exact bytes before clearing and never archives PIN',async({page})=>{
 await setup(page);const key='qgroup:rebuild:group:'+a+':music:claim:v1:'+scope,raw=JSON.stringify({version:'group_page_draft_v1',groupId:a,accountScope:scope,authorityScope:authority,raw:JSON.stringify({requestId:id,legacyQQ:'10001',pin:'123456'})});
 await page.evaluate(({key,raw})=>sessionStorage.setItem(key,raw),{key,raw});await page.reload();const clear=page.getByRole('button',{name:'清除已下載的舊紀錄',exact:true});await expect(clear).toBeDisabled();const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'下載舊操作紀錄',exact:true}).click();expect(await readFile((await(await downloaded).path())!,'utf8')).toBe(raw);expect((await versions(page)).some((r:any)=>r.raw===raw)).toBe(false);await clear.click();await expect(page.getByLabel('舊 QQ',{exact:true})).toBeEnabled();await noSecrets(page);
});
for(const kind of ['logout','music','group','edit'])test(`delayed read after local ${kind} cannot expose or acknowledge the old claim`,async({page})=>{
 const s=await setup(page),old=await original(page);let seen!:()=>void,release!:()=>void;const started=new Promise<void>(r=>seen=r),gate=new Promise<void>(r=>release=r);
 await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/music/claim?*',async route=>{seen();await gate;await route.fulfill({json:result('completed')}).catch(()=>{});});
 try{
  await page.reload();await started;
  await page.evaluate(async({kind,scope,a,key,raw})=>{const s=(window as any).groupLifetime;if(kind==='logout')await s.clearDurableDrafts();else if(kind==='music')await s.clearDurableDrafts(scope,a);else if(kind==='group')await s.clearDurableGroupDrafts(scope,a);else{const row=await s.openDraft(key,scope);await s.saveDraft(row.handle,raw.replace('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'));}},{kind,scope,a,key:old.key,raw:old.raw});
 }finally{release();}
 await expect(page.getByRole('link',{name:'編輯原成分',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'確認原關聯操作結果',exact:true})).toHaveCount(0);await expect(page.getByText(kind==='edit'?/其他分頁已更新原稿/:/此原稿已因登出或資料刪除失效/).first()).toBeVisible();expect(s.requests.filter(r=>r.method==='POST')).toHaveLength(0);
});
test('unscoped legacy recovery secrets stay in their original protocol and do not block a new group form',async({page})=>{
 const s=await setup(page),key='qgroup:rebuild:music:claim:v1:'+scope,raw=JSON.stringify({requestId:id,legacyQQ:'10001',pin:'123456'});await page.evaluate(({key,raw})=>sessionStorage.setItem(key,raw),{key,raw});await page.reload();await expect(page.getByLabel('舊 QQ',{exact:true})).toBeEnabled();await expect(page.getByRole('button',{name:'下載舊操作紀錄',exact:true})).toHaveCount(0);expect(await page.evaluate(key=>sessionStorage.getItem(key),key)).toBe(raw);expect(s.requests.filter(r=>r.method==='POST')).toHaveLength(0);await noSecrets(page);
});
for(const action of ['finish','cancel','uncertain'])test(`canonical claim OAuth ${action} retains the recovery return and does not enter welcome`,async({page})=>{
 const s=await setup(page,false),destination='/g/'+a+'/me/music/recover';
 await page.route('https://lifetime.invalid/api/v2/auth/qq/status',route=>route.fulfill({json:{status:'verified',attemptId:'d'.repeat(64),mode:'login',qqNickname:'授權帳號',currentNickname:'',targetNickname:'',existingAccount:false,conflict:false,returnTo:destination}}));
 await page.route('https://lifetime.invalid/api/v2/auth/qq/'+(action==='cancel'?'cancel':'finish'),async route=>{s.state.authenticated=true;s.state.status=result('authorized');await route.fulfill(action==='uncertain'?{body:'{',contentType:'application/json'}:{json:{returnTo:destination,switched:true,newAccount:true}});});
 await page.goto('https://lifetime.invalid/?start='+encodeURIComponent('/auth/confirm'));await expect(page.getByRole('button',{name:'確認登入',exact:true})).toBeVisible();
 await page.getByRole('button',{name:action==='cancel'?'取消並返回':'確認登入',exact:true}).click();
 if(action==='uncertain'){const link=page.getByRole('link',{name:'核對找回狀態',exact:true});await expect(link).toHaveAttribute('href',destination);await expect(page.getByRole('button',{name:'確認登入',exact:true})).toBeDisabled();}
 else{await expect(page.getByRole('heading',{name:'找回成分',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'確認關聯原成分',exact:true})).toBeVisible();expect(await page.evaluate(()=>(window as any).groupLifetime.router.state.location.pathname)).toBe(destination);}
 expect(s.requests.some(r=>r.path.includes('/welcome'))).toBe(false);
});
