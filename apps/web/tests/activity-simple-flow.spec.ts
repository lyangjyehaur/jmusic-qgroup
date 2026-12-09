import { test, expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
import { setActivityStart, advancedActivity } from './activity-authoring-controls';
import { expectControlValue } from './kimi-controls';
const origin=`http://127.0.0.1:${process.env.REBUILD_TEST_PORT??5082}`;
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin}]);}
async function headers(context:BrowserContext){const v=await(await context.request.get('/api/v2/session')).json();return {Origin:origin,'X-Account-Scope':v.scope,'X-CSRF-Token':v.csrf,'Idempotency-Key':crypto.randomUUID()};}
async function read(context:BrowserContext,path:string){const r=await context.request.get('/api/v2'+path,{headers:await headers(context)});expect(r.ok()).toBe(true);return r.json();}
async function activity(context:BrowserContext,minimumParticipants=0,category='约K',capacity=5){
  await login(context);const r=await context.request.post('/api/v2/activities/drafts',{headers:await headers(context),data:{publish:true,confirm:true,acceptConditions:true,values:{title:'簡化活動流程',category,location:'原集合地點',startsAt:'2099-12-12T18:00:00+08:00',deadline:'2099-12-12T21:00:00+08:00',capacity,minimumParticipants,description:'原注意事項',feePolicy:'原費用'}}});expect(r.ok()).toBe(true);return (await r.json()).id as string;
}
async function changeTime(page:Page,time:string){await page.getByRole('link',{name:'修改時間',exact:true}).click();await page.getByLabel('開始時間',{exact:true}).fill(time);await page.getByLabel('修改原因（重要安排變更必填）',{exact:true}).fill('調整集合時間');await page.getByRole('button',{name:'保存活動安排',exact:true}).click();await page.getByRole('button',{name:'完成，返回活動',exact:true}).click();}
async function lifecycle(context:BrowserContext,id:string,action:'pause'|'finish'|'cancel'){
  const current=await read(context,'/activities/'+id+'/lifecycle');
  const response=await context.request.post('/api/v2/activities/'+id+'/lifecycle',{headers:await headers(context),data:{revision:current.revision,action,reason:action==='cancel'?'取消隔離測試活動':'',confirm:true}});
  expect(response.ok(),await response.text()).toBe(true);
}

test('ordinary publishing needs only the short form and produces no management tasks',async({page,context})=>{
  await login(context);await page.goto('/activities/new');await expect(page.getByLabel('費用規則',{exact:true})).toHaveCount(0);await expect(page.getByLabel('人數上限',{exact:true})).toBeHidden();await expect(page.getByLabel('啟用成團條件',{exact:true})).toBeVisible();await expect(page.getByLabel('啟用成團條件',{exact:true})).not.toBeChecked();await expect(page.getByLabel('注意事項',{exact:true})).toBeVisible();await page.getByLabel('注意事項',{exact:true}).fill('費用依實際人數分攤\n請帶水壺');
  await page.getByLabel('活動名稱',{exact:true}).fill('普通約人');await page.getByLabel('地點',{exact:true}).fill('集合地點');await setActivityStart(page,'2099-12-12T18:00');await page.getByRole('button',{name:'發布活動',exact:true}).click();
  await expect(page.getByRole('heading',{name:'已報名',exact:true})).toBeVisible();const id=new URL(page.url()).pathname.split('/')[2];const saved=await read(context,'/activities/'+id+'/arrangements');expect(saved.values).toMatchObject({minimumParticipants:0,description:'費用依實際人數分攤\n請帶水壺',feePolicy:''});expect((await read(context,'/me/todos?event='+id)).todos).toEqual([]);
  await expect(page.getByRole('navigation',{name:'活動內容',exact:true}).getByRole('link')).toHaveCount(2);await expect(page.getByRole('link',{name:'結束並結算',exact:true})).toHaveCount(0);await expect(page.locator('.detail-aside')).toHaveCount(0);
});
test('browsing keeps five entry links and directly visible status filters',async({page,context})=>{
  await login(context);await page.goto('/activities');const tabs=page.getByRole('navigation',{name:'活動篩選',exact:true});await expect(tabs.getByRole('link')).toHaveCount(5);await expect(page.getByText('我的待辦',{exact:true})).toHaveCount(0);await expect(page.getByLabel('篩選活動狀態',{exact:true})).toBeVisible();await expect(tabs.getByRole('link',{name:'時間投票',exact:true})).toBeVisible();await expect(tabs.getByRole('link',{name:'參與統計',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'更多篩選',exact:true})).toHaveCount(0);
  await page.getByLabel('篩選活動狀態',{exact:true}).click();await page.getByRole('option',{name:'報名中',exact:true}).click();await expect(page).toHaveURL(/status=open/);
  await page.goto('/me/activities');await expect(page.getByLabel('篩選活動狀態',{exact:true})).toBeVisible();
});
test('activity list replaces the open status with own registration and keeps arrangement and ended states',async({page,context})=>{
  const id=await activity(context,0,'其他',2),base='/activities/'+id;
  const row=page.locator('.activity-row').filter({has:page.locator('a.activity-card-link[href="'+base+'"]')}),status=row.locator('.activity-status');
  await page.goto('/activities');await expect(status.getByText('已報名',{exact:true})).toBeVisible();await expect(row.locator('.my-registration')).toHaveCount(0);
  await login(context,'bob');await page.goto('/activities');await expect(status.getByText('報名中',{exact:true})).toBeVisible();
  await page.goto(base);await page.getByRole('button',{name:'本人報名',exact:true}).click();await expect(page.getByRole('heading',{name:'已報名',exact:true})).toBeVisible();
  await page.goto('/activities?status=full');await expect(status.getByText('已報名',{exact:true})).toBeVisible();await expect(status.getByText('已額滿',{exact:true})).toHaveCount(0);
  await login(context);await page.goto(base);await changeTime(page,'19:00:00');
  await login(context,'bob');await page.goto('/activities');await expect(status.getByText('已報名',{exact:true})).toBeVisible();await expect(status.getByText('安排待確認',{exact:true})).toBeVisible();
  await login(context);await lifecycle(context,id,'pause');await login(context,'bob');await page.goto('/me/activities');await expect(status.getByText('已報名',{exact:true})).toBeVisible();await expect(status.getByText('安排待確認',{exact:true})).toBeVisible();
  await login(context);await lifecycle(context,id,'finish');await login(context,'bob');await page.goto('/activities?period=history');await expect(status.getByText('已結束',{exact:true})).toBeVisible();await expect(status.getByText('已報名',{exact:true})).toHaveCount(0);
});
test('activity list shows the own waiting position and prioritizes cancellation over a retained waiting entry',async({page,context})=>{
  const id=await activity(context,0,'其他',1),base='/activities/'+id;
  const row=page.locator('.activity-row').filter({has:page.locator('a.activity-card-link[href="'+base+'"]')}),status=row.locator('.activity-status');
  await login(context,'bob');await page.goto(base);await page.getByRole('button',{name:'本人加入候補',exact:true}).click();await page.getByRole('dialog',{name:'確認加入候補',exact:true}).getByRole('button',{name:'確認加入候補',exact:true}).click();await expect(page.getByRole('heading',{name:'候補第 1 位',exact:true})).toBeVisible();
  await page.goto('/activities');await expect(status.getByText('候補第 1 位',{exact:true})).toBeVisible();await expect(status.getByText('已報名',{exact:true})).toHaveCount(0);await expect(row.locator('.my-registration')).toHaveCount(0);
  await page.setViewportSize({width:320,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await login(context);await lifecycle(context,id,'cancel');await login(context,'bob');await page.goto('/activities?period=history');await expect(status.getByText('已取消',{exact:true})).toBeVisible();await expect(status.getByText('候補第 1 位',{exact:true})).toHaveCount(0);
});
for(const category of ['约K','聚餐','运动','出游','游戏','其他'])test(`only karaoke has a direct playlist tab: ${category}`,async({page,context})=>{
  const id=await activity(context,0,category),base='/activities/'+id,hasPlaylist=category==='约K';
  const writes:string[]=[];page.on('request',r=>{if(r.method()!=='GET'&&r.url().includes('/api/'))writes.push(r.url());});
  await page.goto(base+'?from=%2Fme%2Fparticipation%3Fstatus%3Dactive');
  const nav=page.getByRole('navigation',{name:'活動內容',exact:true});
  await expect(nav).toHaveCount(Number(hasPlaylist));
  await expect(nav.getByRole('link')).toHaveCount(hasPlaylist?2:0);
  await expect(page.getByRole('link',{name:'報名名單',exact:true})).toHaveCount(0);
  await expect(page.locator('#participants')).toBeVisible();
  await expect(nav.getByRole('link',{name:'歌單',exact:true})).toHaveCount(Number(hasPlaylist));
  await page.getByRole('button',{name:'更多活動操作',exact:true}).click();
  await expect(page.locator('.activity-menu').getByRole('link',{name:'歌單',exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  if(hasPlaylist){
    await nav.getByRole('link',{name:'歌單',exact:true}).click();
    await expect(page.locator('.playlist-workspace')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('from')).toBe('/me/participation?status=active');
    await expect(nav.getByRole('link',{name:'歌單',exact:true})).toHaveCount(1);
  }else{
    await page.goto(base+'?view=songs');
    await expect(page.locator('#participants')).toBeVisible();
    await expect(page.locator('.playlist-workspace')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'啟用歌單',exact:true})).toHaveCount(0);
  }
  await page.goto(base+'?view=members#participants');
  await expect(page.locator('#participants').getByRole('link',{name:'管理此人的報名',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'報名名單',exact:true})).toHaveCount(0);
  expect(writes).toEqual([]);
});
test('repeat activity reviews new dates and preserves rules without copying the roster',async({page,context})=>{
  const id=await activity(context,4);await page.goto('/activities/'+id);await page.getByRole('button',{name:'更多活動操作',exact:true}).click();await page.getByRole('link',{name:'再辦一次',exact:true}).click();
  await expect(page.getByLabel('活動日期',{exact:true})).toHaveValue('');await expect(page.getByLabel('費用規則',{exact:true})).toHaveCount(0);await expect(page.getByLabel('注意事項',{exact:true})).toHaveValue('原注意事項\n\n費用規則：\n原費用');await expect(page.getByLabel('最低成團人數',{exact:true})).toHaveValue('4');
  await setActivityStart(page,'2099-12-20T18:00');await advancedActivity(page);await expectControlValue(page.getByLabel('報名截止',{exact:true}),'2099-12-20T21:00');await page.getByLabel('啟用成團條件',{exact:true}).uncheck();await page.getByRole('button',{name:'發布活動',exact:true}).click();
  await expect(page).toHaveURL(/\/activities\/[a-f0-9]{16}$/);const next=new URL(page.url()).pathname.split('/')[2]!;expect(next).not.toBe(id);expect((await read(context,'/activities/'+next+'/roster')).participants).toHaveLength(1);expect((await read(context,'/activities/'+next+'/arrangements')).values).toMatchObject({minimumParticipants:0,description:'原注意事項\n\n費用規則：\n原費用',feePolicy:''});
});
test('copying long existing notes and fees keeps all text and rejects overflow without creating an activity',async({page,context})=>{
  const id=await activity(context),current=await read(context,'/activities/'+id+'/arrangements');
  const description='長'.repeat(3000),feePolicy='費'.repeat(1000);
  const response=await context.request.put('/api/v2/activities/'+id+'/arrangements',{headers:await headers(context),data:{revision:current.revision,values:{...current.values,description,feePolicy},reason:'核對原說明'}});expect(response.ok()).toBe(true);
  await page.goto('/activities/new?copyFrom='+id);const notes=page.getByLabel('注意事項',{exact:true}),combined=description+'\n\n費用規則：\n'+feePolicy;
  await expect(notes).toHaveValue(combined);await setActivityStart(page,'2099-12-20T18:00');
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/activities/drafts'))writes.push(r.url());});
  await page.getByRole('button',{name:'建立活動草稿',exact:true}).click();await expect(page.getByText('注意事項最多 3000 字，請縮短後再保存。',{exact:true})).toBeVisible();await expect(notes).toHaveValue(combined);expect(writes).toEqual([]);
});
test('pending arrangement consent does not block repeated edits and the participant can accept the latest version',async({page,context})=>{
  const id=await activity(context);await login(context,'bob');await page.goto('/activities/'+id);await page.getByRole('button',{name:'本人報名',exact:true}).click();await expect(page.getByRole('heading',{name:'已報名',exact:true})).toBeVisible();
  await login(context);await page.goto('/activities/'+id);await changeTime(page,'19:00:00');await expect(page.locator('.activity-detail-status')).toContainText('1 人待確認');await changeTime(page,'20:00:00');
  await login(context,'bob');await page.goto('/activities/'+id);const own=page.getByRole('region',{name:'我的報名',exact:true});await expect(own).toContainText('原報名與名額保留');await own.getByRole('link',{name:'確認新安排',exact:true}).click();await expect(page.getByRole('heading',{name:'目前安排 · 第 3 版',exact:true})).toBeVisible();
  await page.getByLabel('已核對第 3 版安排，確認提交此人的決定',{exact:true}).check();await page.getByRole('button',{name:'提交安排確認',exact:true}).click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();await page.getByRole('button',{name:'返回活動',exact:true}).click();await expect(own.getByRole('link',{name:'確認新安排',exact:true})).toHaveCount(0);expect((await read(context,'/activities/'+id+'/roster')).participants.find((p:{isMe:boolean})=>p.isMe)).toMatchObject({status:'confirmed',confirmationState:'accepted'});
  await own.getByRole('link',{name:'退出報名',exact:true}).click();await page.getByLabel(/^已核對此人的報名，確認/).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByRole('button',{name:'本人報名',exact:true})).toBeVisible();expect((await read(context,'/activities/'+id+'/roster')).participants).toHaveLength(1);
});
test('the participant exits directly from their status without finding the roster management controls',async({page,context})=>{
  const id=await activity(context);await login(context,'bob');await page.goto('/activities/'+id);await page.getByRole('button',{name:'本人報名',exact:true}).click();const own=page.getByRole('region',{name:'我的報名',exact:true});await expect(own.getByRole('link',{name:'管理本人報名',exact:true})).toHaveCount(0);await own.getByRole('link',{name:'退出報名',exact:true}).click();
  await page.getByLabel(/^已核對此人的報名，確認/).check();await page.getByRole('button',{name:'提交報名操作',exact:true}).click();await expect(page.getByRole('button',{name:'本人報名',exact:true})).toBeVisible();expect((await read(context,'/activities/'+id+'/roster')).participants).toHaveLength(1);
});
for(const width of [360,1280])test(`core facts, optional tools and authoring fit ${width}px without writes from opening tools`,async({page,context})=>{
  const id=await activity(context);const writes:string[]=[];page.on('request',r=>{if(r.method()!=='GET'&&r.url().includes('/api/'))writes.push(r.url());});await page.setViewportSize({width,height:900});await page.goto('/activities/'+id);await expect(page.locator('#participants').getByRole('button',{name:'報名操作',exact:true})).toHaveCount(0);await expect(page.locator('#participants').getByRole('link',{name:'管理此人的報名',exact:true})).toBeVisible();await expect(page.locator('#participants').getByRole('link',{name:'退出報名',exact:true})).toBeVisible();await page.getByRole('button',{name:'報名期限與其他安排',exact:true}).click();await expect(page.getByRole('link',{name:'修改報名截止',exact:true})).toBeVisible();await page.getByRole('button',{name:'更多活動操作',exact:true}).click();await expect(page.getByRole('link',{name:'分房',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(writes).toEqual([]);
});
