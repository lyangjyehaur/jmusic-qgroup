import {test,expect,type Page,type Route} from '@playwright/test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url)),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64);
let code='',styles='';
const fixtureHTML='<link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>';

test('Beta notification links retain their captured group after switching inboxes',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;authority:string|undefined;method:string}[]=[];
 await page.route('https://lifetime.invalid/api/v2/groups/**/me/notifications',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a;
  calls.push({path,authority:request.headers()['x-group-scope'],method:request.method()});
  await route.fulfill({json:{notifications:[{id:'1',eventId:'listen',kind:'settlement_updated',message:group===a?'A 結算通知':'B 結算通知',createdAt:'2026-12-25T00:00:00Z',readAt:null}],unreadCount:1,nextBefore:null}});
 });
 await page.route('https://lifetime.invalid/api/v2/groups/**/me/todos',route=>route.fulfill({json:{todos:[],eventTitle:null,serverTime:'2026-12-25T00:00:00Z'}}));
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a;
  calls.push({path,authority:request.headers()['x-group-scope'],method:request.method()});
  if(path.endsWith('/roster'))return route.fulfill({json:{eventId:'listen',revision:1,participants:[]}});
  if(path.endsWith('/settlement/history'))return route.fulfill({json:{revisions:[],next_before:null}});
  if(path.endsWith('/settlement'))return route.fulfill({json:{id:'listen',title:group===a?'A 活動':'B 活動',revision:1,can_manage:false,bill:null}});
  return route.fulfill({json:{id:'listen',title:group===a?'A 活動':'B 活動',category:'其他',location:'地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'ended',phase:'ended',registrationOpen:false,estimatedOver:true,archived:false,confirmed:0,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public'}});
 });
 for(const group of [a,b]){
  await page.evaluate(group=>(window as any).groupLifetime.router.navigate('/g/'+group+'/beta/inbox?tab=unread'),group);
  const entry=page.getByRole('region',{name:'站內通知',exact:true}).getByRole('link');
  await expect(entry).toHaveAttribute('href','/g/'+group+'/beta/activities/listen?view=settlement');await entry.click();
  await expect(page.getByRole('region',{name:'結算',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'舊版',exact:true})).toHaveAttribute('href','/g/'+group+'/activities/listen/settlement');
  await page.getByRole('button',{name:'收件匣',exact:true}).click();
  await expect(entry).toBeFocused();await expect(page.getByRole('button',{name:'未讀 1',exact:true})).toHaveAttribute('aria-pressed','true');
 }
 expect(calls.every(row=>row.method==='GET'&&row.path.startsWith('/api/v2/groups/')&&row.authority===(row.path.includes(b)?'c':'b').repeat(64))).toBe(true);
});

test('Beta sharing retains canonical A and B URLs and ignores late clipboard completion after switching',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;scope:string|undefined;method:string}[]=[],errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise<void>(resolve=>{(window as any).finishShareCopy=resolve;})}}));
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a;
  calls.push({path,scope:request.headers()['x-group-scope'],method:request.method()});
  if(path.endsWith('/share')){await route.fulfill({json:{id:'listen',path:'/g/'+group+'/activities/listen',invitation:false}});return;}
  await route.fulfill({json:{id:'listen',title:group===a?'A 活動':'B 活動',category:'其他',location:'地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'scheduled',phase:'scheduled',registrationOpen:true,estimatedOver:false,archived:false,confirmed:1,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public'}});
 });
 const target=(group:string)=>'/g/'+group+'/beta/activities/listen/share';
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(a));
 await expect(page.getByLabel('活動連結',{exact:true})).toHaveValue('https://lifetime.invalid/g/'+a+'/activities/listen');await page.getByRole('button',{name:'複製活動摘要',exact:true}).click();
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(b));await expect(page.getByLabel('活動連結',{exact:true})).toHaveValue('https://lifetime.invalid/g/'+b+'/activities/listen');await page.evaluate(()=>(window as any).finishShareCopy());
 await expect(page.getByText('已複製活動摘要。',{exact:true})).toHaveCount(0);expect(calls.filter(call=>call.path.includes(a)).every(call=>call.scope==='b'.repeat(64))).toBe(true);expect(calls.filter(call=>call.path.includes(b)).every(call=>call.scope==='c'.repeat(64))).toBe(true);expect(calls.every(call=>call.method==='GET')).toBe(true);expect(errors).toEqual([]);
});

test('Beta sharing rejects canonical links from a different captured group',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/share')){await route.fulfill({json:{id:'listen',path:'/g/'+b+'/activities/listen',invitation:false}});return;}
  await route.fulfill({json:{id:'listen',title:'A 活動',category:'其他',location:'地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'scheduled',phase:'scheduled',registrationOpen:true,estimatedOver:false,archived:false,confirmed:1,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public'}});
 });
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),'/g/'+a+'/beta/activities/listen/share');await expect(page.getByText('活動分享連結不符，請重新讀取。',{exact:true})).toBeVisible();await expect(page.getByLabel('活動連結',{exact:true})).toHaveCount(0);await expect(page.getByLabel('活動摘要',{exact:true})).toHaveCount(0);
});
async function fixtureAsset(route:Route,path:string){
 if(path==='/fixture.js'){await route.fulfill({contentType:'text/javascript',body:code});return true;}
 if(path==='/fixture.css'){await route.fulfill({contentType:'text/css',body:styles});return true;}
 return false;
}
test.beforeAll(async()=>{const result=await build({absWorkingDir:root,entryPoints:['apps/web/testsupport/group-page-lifetime.tsx'],outdir:'group-page-lifetime-fixture',bundle:true,write:false,format:'iife',platform:'browser',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'layout-probe',setup(build){build.onResolve({filter:/^virtual:qgroup-vendor-pages\.css$/},()=>({path:root+'node_modules/yahha-ui/dist/style.css'}));build.onResolve({filter:/^\.\/layout$/},args=>args.importer.endsWith('/group-entry.tsx')?{path:fileURLToPath(new URL('../testsupport/group-page-lifetime.tsx',import.meta.url))}:undefined);build.onLoad({filter:/\/analytics\.ts$/},()=>({contents:'export const analyticsRequest=()=>{};',loader:'ts'}));}}]});code=result.outputFiles.find(file=>file.path.endsWith('.js'))!.text;styles=result.outputFiles.find(file=>file.path.endsWith('.css'))!.text;});
// Only minimal isolated data is used here to exercise React lifetime, not business acceptance.
async function setup(page:Page,start?:string,admin=false){
 const requests:string[]=[],saves:{path:string;body:unknown;requestId:string|undefined}[]=[],administration:{path:string;scope:string|undefined}[]=[],directoryQueries:string[]=[];let nickname='A member',revision=1;
 await page.route('https://lifetime.invalid/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(await fixtureAsset(route,path))return;
  if(path==='/'){await route.fulfill({contentType:'text/html',body:fixtureHTML});return;}
  requests.push(path);
  if(path==='/api/v2/session'){await route.fulfill({json:{authenticated:true,scope,csrf:'csrf',nickname:'global',administrator:admin,musicEpoch:0,qqEnabled:false,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false,navigationMode:'group_isolated',musicAccess:{enabled:false,ready:false,revision:0},qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}}});return;}
  if(path==='/api/v2/me/groups'){await route.fulfill({json:{groups:[a,b].map(id=>({id,name:id===a?'A':'B',revision:1,status:'active',role:admin?'admin':'member',membershipRevision:1}))}});return;}
  const group=path.includes(b)?b:a;
  if(admin&&path==='/api/v2/admin/session'){await route.fulfill({json:{authenticated:true,authMethod:'account',scope:'d'.repeat(64),adminCsrf:'admin-csrf',currentUserId:'original-admin',rescueEnabled:false}});return;}
  if(admin&&path==='/api/v2/admin/users'){const query=new URL(route.request().url()).searchParams;directoryQueries.push(query.toString());await route.fulfill({json:{users:[],total:0,offset:Number(query.get('offset')),limit:20}});return;}
  if(admin&&path.endsWith('/admin/members')){administration.push({path,scope:route.request().headers()['x-group-scope']});await route.fulfill({json:{members:[{userId:group===a?'a-only':'b-only',nickname:group===a?'A only member':'B only member',role:'member',status:'active',revision:1}],hasMore:false}});return;}
  if(path==='/api/v2/groups/'+a+'/me/profile'&&route.request().method()==='PUT'){const body=route.request().postDataJSON();saves.push({path,body,requestId:route.request().headers()['idempotency-key']});nickname=body.nickname;revision++;await route.fulfill({json:{nickname,revision}});return;}
  if(path.endsWith('/session')){await route.fulfill({json:{group:{id:group,name:group===a?'A':'B',revision:1,status:'active',role:admin?'admin':'member',membershipRevision:1},profile:{nickname:group===a?nickname:'B member',revision:group===a?revision:1},policy:{revision:1,policy:{}},musicEpoch:0,musicAccess:{enabled:false,ready:false,revision:1},scope:(group===a?'b':'c').repeat(64)}});return;}
  if(path.endsWith('/me/music')){await route.fulfill({json:null});return;}
  await route.fulfill({status:404,json:{code:'NOT_FOUND'}});
 });
 await page.goto('https://lifetime.invalid/'+(start?'?start='+encodeURIComponent(start):''));return {requests,saves,administration,directoryQueries,rename:()=>{nickname='A updated';}};
}
test('Beta arrangement replies retain their captured group and original request after switching away',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;method:string;groupScope:string|undefined;accountScope:string|undefined;key:string|undefined;body:unknown}[]=[],errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 const states=new Map([a,b].map(group=>[group,{revision:1,confirmationState:'pending',acceptedVersion:1}]));
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a,label=group===a?'A':'B',state=states.get(group)!;
  calls.push({path,method:request.method(),groupScope:request.headers()['x-group-scope'],accountScope:request.headers()['x-account-scope'],key:request.headers()['idempotency-key'],body:request.method()==='POST'?request.postDataJSON():null});
  const arrangement={category:'其他',starts_at:'2099-12-12T06:00:00Z',duration_hours:3,location:label+' 地點',description:'',withdrawal_deadline:'2099-12-11T06:00:00Z',timezone:'Asia/Shanghai',fee_policy:label+' 費用'};
  if(path.endsWith('/attendees/person/conditions')){
   expect(request.postDataJSON()).toMatchObject({revision:1,conditionsVersion:2,decision:'declined',reason:'A 原回覆'});
   const first=state.revision===1;if(first){state.revision++;state.confirmationState='declined';}
   await route.fulfill(first?{body:'{'}:{json:{id:'listen',revision:state.revision,removed:false}});return;
  }
  if(path.endsWith('/conditions')){const current={version:2,arrangement,summary:label+' 費用變更',createdAt:'2026-12-24T06:00:00Z',actorName:label+' 發起者'};await route.fulfill({json:{id:'listen',revision:state.revision,current,history:[current],page:1,hasMore:false,canRespond:true,people:[{id:'person',name:label+' 同行',status:'confirmed',confirmationState:state.confirmationState,acceptedVersion:1}]}});return;}
  if(path.endsWith('/roster')){await route.fulfill({json:{eventId:'listen',revision:state.revision,participants:[]}});return;}
  const event={id:'listen',title:label+' 活動',category:'其他',location:label+' 地點',startsAt:arrangement.starts_at,deadline:arrangement.withdrawal_deadline,durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'scheduled',phase:'scheduled',registrationOpen:true,estimatedOver:false,archived:false,confirmed:1,waiting:0,tentative:0,feePolicy:arrangement.fee_policy,withdrawalDeadline:null,conditionsVersion:2,changeSummary:'',visibility:'public'};
  await route.fulfill({json:event});
 });
 const target=(group:string)=>'/g/'+group+'/beta/activities/listen?view=roster&mode=conditions&person=person';
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(a));
 await expect(page.getByRole('listitem').filter({hasText:'A 同行'})).toHaveText('A 同行 · 待確認 · 已接受版本 1');await expect(page.getByRole('link',{name:'舊版',exact:true})).toHaveAttribute('href','/g/'+a+'/activities/listen/conditions?person=person');
 await page.getByRole('button',{name:'暫不同意新安排',exact:true}).click();await page.getByLabel('原因（暫不同意時必填）',{exact:true}).fill('A 原回覆');await page.getByRole('button',{name:'送出暫不同意回覆',exact:true}).click();await expect(page.getByRole('button',{name:'重試安排回覆',exact:true})).toBeVisible();
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(b));const leave=page.getByRole('dialog',{name:'等待伺服器回覆',exact:true});await expect(leave).toBeVisible();await leave.getByRole('button',{name:'保留操作並離開',exact:true}).click();
 await expect(page.getByRole('listitem').filter({hasText:'B 同行'})).toHaveText('B 同行 · 待確認 · 已接受版本 1');await expect(page.getByLabel('原因（暫不同意時必填）',{exact:true})).toHaveValue('');await expect(page.getByRole('button',{name:'重試安排回覆',exact:true})).toHaveCount(0);
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(a));await page.getByRole('button',{name:'重試安排回覆',exact:true}).click();await expect(page.getByText('安排確認已保存。',{exact:true})).toBeVisible();
 const retries=calls.filter(call=>call.method==='POST');expect(retries).toHaveLength(2);expect(retries[1]).toEqual(retries[0]);expect(states.get(a)!.revision).toBe(2);expect(states.get(b)!.revision).toBe(1);
 expect(calls.every(call=>call.path.startsWith('/api/v2/groups/')&&call.groupScope===(call.path.includes(b)?'c':'b').repeat(64)&&call.accountScope===scope)).toBe(true);expect(errors).toEqual([]);
});

test('beta activity cards, details, registration and roster music stay with each captured group',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;scope:string|undefined;account:string|undefined}[]=[],errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const path=new URL(route.request().url()).pathname,group=path.includes(b)?b:a,label=group===a?'A':'B';
  calls.push({path,scope:route.request().headers()['x-group-scope'],account:route.request().headers()['x-account-scope']});
  const event={id:'listen',title:label+' 活動',category:'其他',location:label+' 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'scheduled',phase:'scheduled',registrationOpen:true,estimatedOver:false,archived:false,confirmed:1,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public'};
  if(path.endsWith('/roster')){await route.fulfill({json:{eventId:'listen',revision:1,participants:[{id:'person',name:label+' 成員',note:'',status:'confirmed',position:1,waitingPosition:null,isMe:false,isGuest:false,managedByMe:false,managerName:'',payerName:'',withdrawalRequested:false,confirmationState:'accepted',attendance:'unknown',avatarUrl:''}]}});return;}
  if(path.endsWith('/attendees/person/music')){await route.fulfill({json:{state:'unlinked'}});return;}
  if(path.endsWith('/registration')){await route.fulfill({json:{id:'listen',title:event.title,revision:1,nickname:label+' member',conditionsVersion:1,arrangement:{category:'其他',starts_at:event.startsAt,duration_hours:3,location:event.location,description:'',withdrawal_deadline:event.deadline,timezone:event.timezone,fee_policy:''},signupBlocker:'',selfRegistered:false,people:[]}});return;}
  await route.fulfill({json:path.endsWith('/listen')?event:{events:[event],page:1,hasMore:false}});
 });
 for(const [group,label,authority] of [[a,'A','b'],[b,'B','c']]){
  await page.evaluate(group=>(window as any).groupLifetime.router.navigate('/g/'+group+'/beta/activities'),group);
  const card=page.getByRole('link').filter({has:page.getByRole('heading',{name:label+' 活動',exact:true})});
  await expect(card).toHaveAttribute('href','/g/'+group+'/beta/activities/listen');await card.click();
  await expect(page.getByRole('heading',{name:label+' 活動',exact:true})).toBeVisible();
  await expect.poll(()=>calls.some(call=>call.path==='/api/v2/groups/'+group+'/activities/listen/registration')).toBe(true);
  await page.getByRole('button',{name:'查看 '+label+' 成員 的成分',exact:true}).click();
  await expect(page.getByText('這位報名者尚未關聯成分。',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'關閉成分',exact:true}).click();await page.getByRole('button',{name:'活動列表',exact:true}).click();
  await expect(card).toBeVisible();
  const current=calls.filter(call=>call.path.startsWith('/api/v2/groups/'+group+'/'));
  expect(current.some(call=>call.path.endsWith('/roster'))).toBe(true);
  expect(current.some(call=>call.path.endsWith('/attendees/person/music'))).toBe(true);
  expect(current.every(call=>call.scope===authority!.repeat(64)&&call.account===scope)).toBe(true);
 }
 expect(calls.every(call=>call.path.startsWith('/api/v2/groups/'))).toBe(true);expect(errors).toEqual([]);
});

test('beta lifecycle dialogs read and submit within the captured group and keep group links',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;method:string;groupScope:string|undefined;accountScope:string|undefined;requestId:string|undefined;body:unknown}[]=[];
 const states=new Map([a,b].map(group=>[group,{revision:1,registrationOpen:true}]));
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a,label=group===a?'A':'B',state=states.get(group)!;
  calls.push({path,method:request.method(),groupScope:request.headers()['x-group-scope'],accountScope:request.headers()['x-account-scope'],requestId:request.headers()['idempotency-key'],body:request.method()==='POST'?request.postDataJSON():null});
  const lifecycle={id:'listen',title:label+' 活動',...state,lifecycle:'scheduled',formationState:'pending',actualStartedAt:null,actualEndedAt:null,archivedAt:null,cancellationReason:'',removed:false,actions:[{action:state.registrationOpen?'pause':'resume',blockedReason:'',requiresReason:false}]};
  if(path.endsWith('/lifecycle')){
   if(request.method()==='POST'){expect(request.postDataJSON()).toMatchObject({revision:1,action:'pause',confirm:true});const first=state.revision===1;if(first){state.revision++;state.registrationOpen=false;}await route.fulfill(group===a&&first?{body:'{'}:{json:{id:'listen',revision:state.revision,removed:false}});}
   else await route.fulfill({json:lifecycle});return;
  }
  if(path.endsWith('/roster')){await route.fulfill({json:{eventId:'listen',revision:1,participants:[]}});return;}
  if(path.endsWith('/registration')){await route.fulfill({json:{id:'listen',title:lifecycle.title,revision:state.revision,nickname:label+' member',conditionsVersion:1,arrangement:{category:'其他',starts_at:'2099-12-12T06:00:00Z',duration_hours:3,location:label+' 地點',description:'',withdrawal_deadline:'2099-12-11T06:00:00Z',timezone:'Asia/Shanghai',fee_policy:''},signupBlocker:'',selfRegistered:false,people:[]}});return;}
  const event={id:'listen',title:lifecycle.title,category:'其他',location:label+' 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'scheduled',phase:'scheduled',registrationOpen:state.registrationOpen,estimatedOver:false,archived:false,confirmed:0,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public',capabilities:{ownerName:label+' 發起人',settlerName:null,collaborators:[],isOwner:true,myScopes:['owner','schedule'],canEditArrangements:true,canManageSettlement:false,hasSettlement:false,lifecycle,attendance:{canObserve:false,canAdd:false}}};
  await route.fulfill({json:path.endsWith('/listen')?event:{events:[event],page:1,hasMore:false}});
 });
 for(const [group,label,authority] of [[a,'A','b'],[b,'B','c']]){
  await page.evaluate(group=>(window as any).groupLifetime.router.navigate('/g/'+group+'/beta/activities/listen'),group);
  await expect(page.locator('.info h1')).toHaveText(label+' 活動');
  await page.getByRole('button',{name:'更多活動操作',exact:true}).click();
  await expect(page.getByRole('link',{name:'編輯活動',exact:true})).toHaveAttribute('href','/g/'+group+'/beta/activities/listen/edit');
  await page.getByRole('button',{name:'暫停報名',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText(label+' 活動');await page.getByRole('button',{name:'確認暫停報名',exact:true}).click();
  if(group===a){await expect(page.getByRole('dialog').getByRole('button',{name:'重試暫停報名',exact:true})).toBeVisible();await page.getByRole('button',{name:'返回活動',exact:true}).click();}
  await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.locator('.info h1')).toHaveText(label+' 活動');
  await expect(page.getByRole('region',{name:'活動管理',exact:true}).getByRole('button',{name:'重試暫停報名',exact:true})).toHaveCount(group===a?1:0);
  const current=calls.filter(call=>call.path.startsWith('/api/v2/groups/'+group+'/'));
  expect(current.filter(call=>call.method==='POST')).toHaveLength(1);
  expect(current.filter(call=>call.path.endsWith('/lifecycle')&&call.method==='GET').length).toBeGreaterThan(0);
  expect(current.every(call=>call.groupScope===authority!.repeat(64)&&call.accountScope===scope)).toBe(true);
 }
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/beta/activities/listen'),a);
 await page.getByRole('region',{name:'活動管理',exact:true}).getByRole('button',{name:'重試暫停報名',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'重試暫停報名',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 const retries=calls.filter(call=>call.path==='/api/v2/groups/'+a+'/activities/listen/lifecycle'&&call.method==='POST');
 expect(retries).toHaveLength(2);expect(retries[0]!.requestId).toBeTruthy();expect(retries[1]).toEqual(retries[0]);expect(states.get(a)!.revision).toBe(2);
 expect(calls.every(call=>call.path.startsWith('/api/v2/groups/'))).toBe(true);
});
test('Beta finish-and-settle retains each captured group and ignores a late settlement reply',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;method:string;authority:string|undefined;account:string|undefined;key:string|undefined;body:unknown}[]=[],errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 const states=new Map([a,b].map(group=>[group,{revision:1,ended:false}]));
 let release!:()=>void;const delayed=new Promise<void>(resolve=>{release=resolve;});let delayA=true;
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a,label=group===a?'A':'B',state=states.get(group)!;
  calls.push({path,method:request.method(),authority:request.headers()['x-group-scope'],account:request.headers()['x-account-scope'],key:request.headers()['idempotency-key'],body:request.method()==='POST'?request.postDataJSON():null});
  const lifecycle={id:'listen',title:label+' 活動',revision:state.revision,lifecycle:state.ended?'ended':'scheduled',registrationOpen:!state.ended,formationState:'confirmed',actualStartedAt:null,actualEndedAt:state.ended?'2026-12-26T00:00:00Z':null,archivedAt:null,cancellationReason:'',removed:false,actions:state.ended?[]:[{action:'finish',blockedReason:'',requiresReason:false}]};
  if(path.endsWith('/lifecycle')){
   if(request.method()==='POST'){expect(request.postDataJSON()).toMatchObject({action:'finish',revision:1,reason:'',confirm:true});const first=!state.ended;if(first){state.revision++;state.ended=true;}await route.fulfill(group===a&&first?{body:'{'}:{json:{id:'listen',revision:state.revision,removed:false}});}
   else await route.fulfill({json:lifecycle});return;
  }
  if(path.endsWith('/roster'))return route.fulfill({json:{eventId:'listen',revision:state.revision,participants:[]}});
  if(path.endsWith('/settlement/history'))return route.fulfill({json:{revisions:[],next_before:null}});
  if(path.endsWith('/settlement')){if(group===a&&delayA)await delayed;return route.fulfill({json:{id:'listen',title:label+' 活動',revision:state.revision,can_manage:group===a,bill:null}});}
  if(path.endsWith('/settlement/context'))return route.fulfill({json:{id:'listen',title:label+' 活動',revision:state.revision,lifecycle:'ended',is_owner:true,can_manage:group===a,people:[],payers:[],collector:{id:'person',name:label+' 收款人'},has_merchant_records:false,rooms:[],room_record_ids:[],bill:null}});
  const event={id:'listen',title:label+' 活動',category:'其他',location:label+' 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:lifecycle.lifecycle,phase:lifecycle.lifecycle,registrationOpen:!state.ended,estimatedOver:state.ended,archived:false,confirmed:0,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public',capabilities:{ownerName:label+' 發起者',settlerName:null,collaborators:[],isOwner:true,myScopes:['owner','schedule'],canEditArrangements:false,canManageSettlement:group===a,hasSettlement:false,lifecycle,attendance:{canObserve:false,canAdd:false}}};
  return route.fulfill({json:event});
 });
 const target=(group:string)=>'/g/'+group+'/beta/activities/listen';
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(a));
 await page.getByRole('button',{name:'更多活動操作',exact:true}).click();await page.getByRole('button',{name:'結束活動',exact:true}).click();await page.getByRole('button',{name:'確認結束並前往結算',exact:true}).click();
 await expect(page.getByRole('dialog').getByRole('button',{name:'重試結束並前往結算',exact:true})).toBeVisible();await page.getByRole('button',{name:'返回活動',exact:true}).click();
 await page.getByRole('region',{name:'活動管理',exact:true}).getByRole('button',{name:'重試結束並前往結算',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'重試結束並前往結算',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'活動已結束',exact:true})).toBeVisible();await expect.poll(()=>calls.some(row=>row.path==='/api/v2/groups/'+a+'/activities/listen/settlement')).toBe(true);
 await page.getByRole('button',{name:'返回活動',exact:true}).click();await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(b));
 await expect(page.locator('.info h1')).toHaveText('B 活動');release();delayA=false;
 await expect(page.getByRole('button',{name:'重試結束並前往結算',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'繼續前往結算',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'更多活動操作',exact:true}).click();await page.getByRole('button',{name:'結束活動',exact:true}).click();await page.getByRole('button',{name:'確認結束並前往結算',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'活動已結束',exact:true})).toContainText('由發起者或指定結算人');await page.getByRole('link',{name:'查看活動結算',exact:true}).click();
 await expect(page.getByRole('region',{name:'結算',exact:true})).toBeVisible();expect(await page.evaluate(()=>(window as any).groupLifetime.router.state.location.pathname)).toBe(target(b));await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.evaluate(path=>(window as any).groupLifetime.router.navigate(path),target(a));await page.getByRole('button',{name:'繼續前往結算',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'核對逐人結算',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'預覽逐人結算',exact:true})).toBeVisible();expect(await page.evaluate(()=>(window as any).groupLifetime.router.state.location.pathname)).toBe(target(a));
 const retries=calls.filter(row=>row.path==='/api/v2/groups/'+a+'/activities/listen/lifecycle'&&row.method==='POST');expect(retries).toHaveLength(2);expect(retries[1]).toEqual(retries[0]);expect(states.get(a)!.revision).toBe(2);expect(states.get(b)!.revision).toBe(2);
 expect(calls.every(row=>row.path.startsWith('/api/v2/groups/')&&row.authority===(row.path.includes(b)?'c':'b').repeat(64)&&row.account===scope)).toBe(true);expect(calls.filter(row=>row.method==='POST')).toHaveLength(3);expect(errors).toEqual([]);
});
test('Beta finance and settlement reads keep the captured group and its recovery links',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;authority:string|undefined;account:string|undefined}[]=[],errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a,label=group===a?'A':'B';
  calls.push({path,authority:request.headers()['x-group-scope'],account:request.headers()['x-account-scope']});
  const event={id:'listen',title:label+' 活動',category:'其他',location:label+' 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'ended',phase:'ended',registrationOpen:false,estimatedOver:true,archived:false,confirmed:0,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public'};
  if(path.endsWith('/roster')){await route.fulfill({json:{eventId:'listen',revision:1,participants:[]}});return;}
  if(path.endsWith('/finance')){await route.fulfill({json:{id:'listen',title:event.title,revision:1,rooms:[],summary:{state:'unpublished',bill_version:0,detailed:false,has_records:false,total_due_cents:null,cost_cents:0,held_cents:0,deposit_cents:0,outstanding_cents:null,refund_due_cents:null,my_balance_cents:null,my_outstanding_cents:null,my_refund_due_cents:null,pending_count:0,can_manage:false,can_report:false,balances:[],custodians:[],room_balances:[],last_seq:'0'},close_blockers:[],parties:[],reportable_ids:[],default_custodian_id:'',entries:[],next_before:null,reports:[],next_report_before:null,references:[]}});return;}
  if(path.endsWith('/settlement/history')){await route.fulfill({json:{revisions:[],next_before:null}});return;}
  if(path.endsWith('/settlement')){await route.fulfill({json:{id:'listen',title:event.title,revision:1,can_manage:false,bill:null}});return;}
  await route.fulfill({json:event});
 });
 for(const [group,authority] of [[a,'b'],[b,'c']] as const)for(const view of ['finance','settlement']){
  await page.evaluate(({group,view})=>(window as any).groupLifetime.router.navigate('/g/'+group+'/beta/activities/listen?view='+view),{group,view});
  await expect(page.getByRole('region',{name:view==='finance'?'收付款':'結算',exact:true})).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link',{name:'舊版',exact:true})).toHaveAttribute('href','/g/'+group+'/activities/listen/'+view);
  if(view==='finance')await expect(page.getByRole('region',{name:'已確認帳本',exact:true})).toBeVisible();else await expect(page.getByText('尚未發布逐人結算',{exact:true})).toBeVisible();
  const relevant=calls.filter(row=>row.path.startsWith('/api/v2/groups/'+group+'/'));
  expect(relevant.some(row=>row.path.endsWith('/'+view))).toBe(true);expect(relevant.every(row=>row.authority===authority.repeat(64)&&row.account===scope)).toBe(true);
 }
 expect(calls.every(row=>row.path.startsWith('/api/v2/groups/'))).toBe(true);expect(errors).toEqual([]);
});
test('Beta history and roster workspaces keep the captured group and original operation links',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:{path:string;authority:string|undefined;account:string|undefined}[]=[],errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,group=path.includes(b)?b:a,label=group===a?'A':'B';
  calls.push({path,authority:request.headers()['x-group-scope'],account:request.headers()['x-account-scope']});
  const event={id:'listen',title:label+' 活動',category:'其他',location:label+' 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',durationHours:3,timezone:'Asia/Shanghai',description:'',capacity:10,minimumParticipants:0,lifecycle:'ended',phase:'ended',registrationOpen:false,estimatedOver:true,archived:false,confirmed:0,waiting:0,tentative:0,feePolicy:'',withdrawalDeadline:null,conditionsVersion:1,changeSummary:'',visibility:'public'};
  const arrangement={category:event.category,starts_at:event.startsAt,duration_hours:3,location:event.location,description:'',withdrawal_deadline:event.deadline,timezone:event.timezone,fee_policy:''};
  if(path.endsWith('/roster'))return route.fulfill({json:{eventId:'listen',revision:1,participants:[]}});
  if(path.endsWith('/registration'))return route.fulfill({json:{id:'listen',title:event.title,revision:1,nickname:label+' member',conditionsVersion:1,arrangement,signupBlocker:'',selfRegistered:false,people:[]}});
  if(path.endsWith('/attendance'))return route.fulfill({json:{id:'listen',title:event.title,revision:1,conditionsVersion:1,arrangement,phase:'ended',serverTime:'2026-12-24T00:00:00Z',canObserve:false,canAdd:false,observationBlocker:'沒有出席管理權限',onsiteBlocker:'沒有現場補錄權限',reasonRequired:true,nickname:label+' member',selfRegistered:false,capacity:10,confirmed:0,waiting:0,people:[]}});
  if(path.endsWith('/claims'))return route.fulfill({json:{id:'listen',title:event.title,revision:1,people:[],claims:[]}});
  if(path.endsWith('/invitations'))return route.fulfill({json:{id:'listen',title:event.title,revision:1,blocker:'',canIssue:true,people:[{id:'p',name:label+' 同行',token:'x'.repeat(32),note:''}]}});
  if(path.endsWith('/history'))return route.fulfill({json:{id:'listen',title:event.title,entries:[{id:'1',version:1,actorName:label+' member',action:'event_updated',before:{location:'原地點'},after:{location:event.location},reason:'原群核對',createdAt:'2026-12-24T00:00:00Z'}],nextBefore:null}});
  return route.fulfill({json:event});
 });
 for(const [group,authority] of [[a,'b'],[b,'c']] as const){
  for(const [query,controller] of [['view=history','history'],['view=roster','registration'],['view=roster&mode=signup','signup'],['view=roster&mode=attendance','attendance']] as const){
   await page.evaluate(({group,query})=>(window as any).groupLifetime.router.navigate('/g/'+group+'/beta/activities/listen?'+query),{group,query});
   if(controller==='signup')await expect(page.getByRole('dialog',{name:'新增報名'})).toBeVisible();
   else await expect(page.getByRole('region',{name:controller==='history'?'活動歷史':controller==='attendance'?'核對出席':'報名列表',exact:true})).toBeVisible();
   await expect(page.locator('a[title="切換至舊版"]')).toHaveAttribute('href','/g/'+group+'/activities/listen/'+controller);
   if(controller==='history')await expect(page.locator('.history-entry')).toHaveCount(1);
   else if(controller==='registration')await expect(page.getByRole('dialog')).toHaveCount(0);
   else if(controller==='signup')await expect(page.locator('.signup-form')).toBeVisible();
   else await expect(page.getByText('沒有出席管理權限',{exact:true})).toBeVisible();
  }
  for(const [path,name] of [['claims','代報認領'],['invitations','補報名邀請']] as const){
   const base='/g/'+group+'/beta/activities/listen';
   await page.evaluate(to=>(window as any).groupLifetime.router.navigate(to),base+'/'+path);
   const sheet=page.getByRole('dialog',{name,exact:true});
   await expect(sheet.locator('.invite-event')).toHaveText((group===a?'A':'B')+' 活動');
   if(path==='invitations')await expect(sheet.getByRole('link',{name:/受邀者連結/})).toHaveAttribute('href',base+'/invitations/'+'x'.repeat(32));
   await sheet.getByRole('button',{name:'關閉',exact:true}).click();
   await expect(page.getByRole('region',{name:'報名列表'})).toBeVisible();
  }
  const relevant=calls.filter(row=>row.path.startsWith('/api/v2/groups/'+group+'/'));
  expect(['history','registration','attendance','claims','invitations'].every(kind=>relevant.some(row=>row.path.endsWith('/'+kind)))).toBe(true);
  expect(relevant.every(row=>row.authority===authority.repeat(64)&&row.account===scope)).toBe(true);
 }
 expect(calls.every(row=>row.path.startsWith('/api/v2/groups/'))).toBe(true);expect(errors).toEqual([]);
});

test('group access administration uses each captured group member contract and retires a delayed former-group response',async({page})=>{
 const s=await setup(page,undefined,true);await expect(page.getByTestId('music')).toHaveText('loaded');
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/admin/access'),a);
 await expect(page.getByRole('heading',{name:'成員／權限',exact:true})).toBeVisible();await expect(page.getByText('A only member',{exact:false})).toBeVisible();
 await expect(page.getByRole('tab',{name:'已放行',exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'受限訪問紀錄',exact:true})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'管理後台',exact:true})).toHaveAttribute('href','/g/'+a+'/admin');
 let release!:()=>void,observed!:()=>void,finished!:()=>void;const delayed=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{observed=resolve;}),settled=new Promise<void>(resolve=>{finished=resolve;});
 await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/admin/members**',async route=>{observed();await delayed;await route.fulfill({json:{members:[{userId:'late-a',nickname:'Late A member',role:'member',status:'active',revision:1}],hasMore:false}});finished();});
 await page.getByLabel('搜尋成員',{exact:true}).fill('delayed');await started;
 await page.evaluate(b=>(window as any).groupLifetime.router.navigate('/g/'+b+'/admin/access'),b);await expect(page.getByText('B only member',{exact:false})).toBeVisible();release();await settled;
 await expect(page.getByText('A only member',{exact:false})).toHaveCount(0);await expect(page.getByText('Late A member',{exact:false})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'管理後台',exact:true})).toHaveAttribute('href','/g/'+b+'/admin');
 expect(s.administration).toEqual([{path:'/api/v2/groups/'+a+'/admin/members',scope:'b'.repeat(64)},{path:'/api/v2/groups/'+b+'/admin/members',scope:'c'.repeat(64)}]);
 expect(s.requests.some(path=>path.includes('/admin/users'))).toBe(false);expect(s.requests).not.toContain('/api/v2/admin/session');
});
test('original access administration keeps admission tabs, legacy directory reads and query parameters',async({page})=>{
 const s=await setup(page,'/admin/access?marker=kept&offset=20',true);
 await expect(page.getByRole('heading',{name:'准入名單',exact:true})).toBeVisible();await expect(page.getByRole('tab',{name:'已放行',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('link',{name:'使用者管理',exact:true})).toHaveAttribute('href','/admin/users');await expect(page.getByRole('link',{name:'受限訪問紀錄',exact:true})).toHaveAttribute('href','/admin/blocked-visits');
 await expect.poll(()=>s.directoryQueries.length).toBe(1);expect(Object.fromEntries(new URLSearchParams(s.directoryQueries[0]))).toEqual({search:'',unionid:'all',offset:'20',access:'allowed'});
 await page.getByRole('tab',{name:'已拉黑',exact:true}).click();await expect(page.getByRole('tab',{name:'已拉黑',exact:true})).toHaveAttribute('aria-selected','true');await expect.poll(()=>s.directoryQueries.length).toBe(2);
 expect(Object.fromEntries(new URLSearchParams(s.directoryQueries[1]))).toEqual({search:'',unionid:'all',offset:'0',access:'blocked'});
 expect(await page.evaluate(()=>(window as any).groupLifetime.router.state.location.search)).toContain('marker=kept');
 expect(s.requests).toContain('/api/v2/admin/session');expect(s.administration).toEqual([]);expect(s.requests.some(path=>path.startsWith('/api/v2/groups/'))).toBe(false);
});
test('group nickname editing reads the membership profile and writes only the captured group contract',async({page})=>{
 const s=await setup(page,'/g/'+a+'/me/profile');await expect(page.getByRole('heading',{name:'本群稱呼',exact:true})).toBeVisible();
 await expect(page.getByLabel('本群稱呼',{exact:true})).toHaveValue('A member');
 await page.getByLabel('本群稱呼',{exact:true}).fill('本群新稱呼');await page.getByRole('button',{name:'保存稱呼',exact:true}).click();await expect(page.getByText('已保存稱呼。',{exact:true})).toBeVisible();
 expect(s.saves).toEqual([{path:'/api/v2/groups/'+a+'/me/profile',body:{nickname:'本群新稱呼',revision:1},requestId:expect.stringMatching(/^[a-f0-9-]{36}$/)}]);
 expect(s.requests).not.toContain('/api/v2/me/profile');
 await page.evaluate(b=>(window as any).groupLifetime.router.navigate('/g/'+b+'/me/profile'),b);await expect(page.getByLabel('本群稱呼',{exact:true})).toHaveValue('B member');expect(s.saves).toHaveLength(1);
});
test('StrictMode retires captured clients permanently and switches to a separate cache',async({page})=>{
 const s=await setup(page);await expect(page.getByTestId('group')).toHaveText(a);await expect(page.getByTestId('music')).toHaveText('loaded');
 s.rename();await page.getByRole('button',{name:'刷新'}).click();await expect(page.getByTestId('name')).toHaveText('A updated');
 expect(await page.evaluate(()=>{const s=(window as any).groupLifetime;return s.bindings.filter(Boolean);})).not.toContain(b);
 await page.getByRole('link',{name:'切群'}).click();await expect(page.getByTestId('group')).toHaveText(b);await expect(page.getByTestId('music')).toHaveText('loaded');await expect(page.getByTestId('name')).toHaveText('B member');
 expect(await page.evaluate(async()=>{const old=(window as any).groupLifetime.pages.filter((p:any)=>p.client.id==='g_'+'a'.repeat(32));return Promise.all(old.map(async(p:any)=>{try{await p.http.requestContract('GET /api/v2/me/music',{});return 'resumed';}catch{return p.isActive()?'active':'retired';}}));})).not.toContain('resumed');
 const current=await page.evaluate(()=>{const s=(window as any).groupLifetime;s.beforeNavigation=s.pages.filter((p:any)=>p.isActive()).at(-1);return s.beforeNavigation.client.id;});expect(current).toBe(b);
 await page.getByRole('link',{name:'音樂'}).click();await expect(page.getByTestId('local')).toHaveText('/music');
 expect(await page.evaluate(()=>{const s=(window as any).groupLifetime;return s.beforeNavigation===s.pages.filter((p:any)=>p.isActive()).at(-1);})).toBe(true);
 expect(s.requests.filter(path=>path.includes('/me/music')).every(path=>path.startsWith('/api/v2/groups/'))).toBe(true);
 await page.getByRole('link',{name:'帳號'}).click();await expect(page.getByText('共用帳號',{exact:true})).toBeVisible();
});
test('personal participation summary keeps its captured viewer and separates group results',async({page})=>{
 const s=await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const summaries:string[]=[];
 await page.route('https://lifetime.invalid/api/v2/**/me/participation',async route=>{
  const path=new URL(route.request().url()).pathname;summaries.push(path);
  await route.fulfill({json:{name:'member',count:path.includes(b)?2:1,records:[],page:1,hasMore:false,lastParticipatedAt:null,timezone:null,periods:[],categories:[]}});
 });
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/summary'),a);
 const summary=page.getByRole('region',{name:'我的參與統計',exact:true});
 await expect(summary.locator('dd')).toHaveText('1');
 await expect(summary.getByRole('link',{name:'參加紀錄',exact:true})).toHaveAttribute('href','/g/'+a+'/me/participation');
 await page.getByRole('link',{name:'切群',exact:true}).click();await expect(summary.locator('dd')).toHaveText('2');
 expect(summaries).toEqual(['/api/v2/groups/'+a+'/me/participation','/api/v2/groups/'+b+'/me/participation']);
 expect(s.requests).not.toContain('/api/v2/me/participation');
});
test('durable onboarding drafts validate envelopes and a single-group erasure leaves the other group unchanged',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const result=await page.evaluate(async()=>{const s=(window as any).groupLifetime,p=s.pages.filter((p:any)=>p.isActive()).at(-1),scope=p.viewer.scope;
  const raw=JSON.stringify({musicEpoch:0,profileId:null,fieldsRevision:0,contactRevision:0,name:'A',gender:'',genderPublic:false,contactQQ:'',confirmed:false});
  // Ordinary music draft needs no onboarding business schema; envelope is still mandatory.
  const ordinaryA=p.client.draftKey('qgroup:rebuild:music:v1:'+scope),ordinaryB=ordinaryA.replace('g_'+'a'.repeat(32),'g_'+'b'.repeat(32)),first=await s.openDraft(ordinaryA,scope),second=await s.openDraft(ordinaryB,scope),wrapped=s.encodePageDraft(raw,p),other=JSON.stringify({...JSON.parse(wrapped),groupId:'g_'+'b'.repeat(32)});
  await s.saveDraft(first.handle,wrapped);await s.saveDraft(second.handle,other);let mismatch=false;try{await s.saveDraft(first.handle,other);}catch{mismatch=true;}
  await s.clearDurableDrafts(scope,p.client.id);return {mismatch,a:(await s.listDurableDrafts(scope,p.client.id)).length,b:(await s.listDurableDrafts(scope,'g_'+'b'.repeat(32))).map((r:any)=>r.raw)};});
 expect(result.mismatch).toBe(true);expect(result.a).toBe(0);expect(result.b).toHaveLength(1);
});
test('keeps the actual switcher open through its authority refetch and follows the selected canonical group',async({page})=>{
 const s=await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 await page.getByRole('button',{name:'切換群空間',exact:true}).click();
 const link=page.getByRole('link',{name:'B',exact:true});await expect(link).toBeVisible();
 await expect.poll(()=>s.requests.filter(path=>path==='/api/v2/me/groups').length).toBeGreaterThan(1);
 await expect(link).toBeVisible();await link.click();await expect(page.getByTestId('group')).toHaveText(b);
 expect(s.requests.filter(path=>path.endsWith('/session')).at(-1)).toBe('/api/v2/groups/'+b+'/session');
});
test('anonymous invitation pages mount without a group-membership session and preserve their login destination',async({page})=>{
 const token='t'.repeat(32),destination='/g/'+a+'/activities/listen/access/'+token,requests:string[]=[];
  await page.route('https://lifetime.invalid/**',async route=>{const path=new URL(route.request().url()).pathname;if(await fixtureAsset(route,path))return;requests.push(path);
  if(path==='/'){await route.fulfill({contentType:'text/html',body:fixtureHTML});return;}
  if(path==='/api/v2/session'){await route.fulfill({json:{authenticated:false,scope,csrf:'csrf',qqEnabled:true,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false,navigationMode:'group_isolated',musicAccess:{enabled:false,ready:false,revision:0}}});return;}
  if(path.endsWith('/access/'+token)){await route.fulfill({json:{id:'listen',title:'公開邀請',revision:1,scope:null}});return;}
  await route.fulfill({status:404,json:{code:'GROUP_NOT_FOUND',message:'沒有本群資格'}});
 });
 await page.goto('https://lifetime.invalid/?start='+encodeURIComponent(destination));await expect(page.getByTestId('group')).toHaveText(a);await expect(page.getByTestId('name')).toHaveText('guest');
 expect(requests).not.toContain('/api/v2/groups/'+a+'/session');expect(await page.evaluate(()=>{const s=(window as any).groupLifetime;return s.pages.filter((p:any)=>p.isActive()).at(-1).mode;})).toBe('invitation');
});
test('anonymous catalog deep links mount through the public catalog without granting membership',async({page})=>{
 const destination='/g/'+a+'/music/entries/entry',requests:string[]=[];
  await page.route('https://lifetime.invalid/**',async route=>{const path=new URL(route.request().url()).pathname;if(await fixtureAsset(route,path))return;requests.push(path);
  if(path==='/'){await route.fulfill({contentType:'text/html',body:fixtureHTML});return;}
  if(path==='/api/v2/session'){await route.fulfill({json:{authenticated:false,scope,csrf:'csrf',qqEnabled:false,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false,navigationMode:'group_isolated',musicAccess:{enabled:false,ready:false,revision:0}}});return;}
  if(path==='/api/v2/groups/'+a+'/music/catalog'){await route.fulfill({json:{entries:[],categories:[],stats:{members:0,entries:0,recentMembers24h:0,recentEntries24h:0,asOf:0}}});return;}
  await route.fulfill({status:404,json:{code:'GROUP_NOT_FOUND',message:'沒有本群資格'}});
 });
 await page.goto('https://lifetime.invalid/?start='+encodeURIComponent(destination));await expect(page.getByTestId('group')).toHaveText(a);await expect(page.getByTestId('local')).toHaveText('/music/entries/entry');
 expect(requests).not.toContain('/api/v2/groups/'+a+'/session');expect(requests.some(path=>path.endsWith('/members'))).toBe(false);
 expect(await page.evaluate(()=>{const s=(window as any).groupLifetime,p=s.pages.filter((p:any)=>p.isActive()).at(-1);return {mode:p.mode,authority:p.client.authorityScope,member:!!p.session};})).toEqual({mode:'public',authority:undefined,member:false});
});

async function seedOriginal(page:Page,raw:string){
 await page.evaluate(async({raw,scope})=>{const s=(window as any).groupLifetime,key='qgroup:rebuild:music:v1:'+scope,opened=await s.openDraft(key,scope);await s.saveDraft(opened.handle,raw);},{raw,scope});
}
async function legacySource(page:Page){
 const queries:string[]=[];
 await page.route('https://lifetime.invalid/api/v2/me/legacy-browser/source?**',async route=>{
  const group=new URL(route.request().url()).searchParams.get('groupId');queries.push(group??'');
  await route.fulfill({json:group===a?{namespace:'rebuild_v2',sourceId:'original',sourceDigest:'d'.repeat(64),groupId:a,scope:'b'.repeat(64)}:null});
 });return queries;
}

test('original inventory recovers an expired invitation without opening or replaying the token page',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');const sources=await legacySource(page),token='t'.repeat(32),requestKey='11111111-1111-4111-8111-111111111111',originalKey='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+token,raw=' { "key":"'+requestKey+'", "input":{"revision":7,"confirm":true} } ';
 await page.evaluate(({originalKey,raw})=>sessionStorage.setItem(originalKey,raw),{originalKey,raw});
 const invitationRequests:string[]=[],checks:unknown[]=[];
 await page.route('https://lifetime.invalid/api/v2/**/access/'+token+'**',async route=>{invitationRequests.push(route.request().url());await route.fulfill({status:404,json:{code:'NOT_FOUND',message:'邀請已失效'}});});
 await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/me/legacy-requests/check',async route=>{checks.push(route.request().postDataJSON());await route.fulfill({json:{groupId:a,committed:true,target:{kind:'activity',id:'listen'}}});});
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/me/legacy-operation-results'),a);
 await expect(page.getByRole('heading',{name:'尚未分群的舊操作原稿',exact:true})).toBeVisible();expect(checks).toEqual([]);
 expect(await page.evaluate(originalKey=>sessionStorage.getItem(originalKey),originalKey)).toBe(raw);
 await page.getByRole('button',{name:'保全至本群',exact:true}).click();await expect(page.getByRole('button',{name:'唯讀核對原結果',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'尚未分群的舊操作原稿',exact:true})).toHaveCount(0);
 expect(await page.evaluate(async({scope,a})=>JSON.parse((await (window as any).groupLifetime.listDurableDrafts(scope,a))[0].raw).raw,{scope,a})).toBe(raw);
 expect(checks).toEqual([]);await page.getByRole('button',{name:'唯讀核對原結果',exact:true}).click();await expect(page.getByRole('link',{name:'開啟原結果',exact:true})).toHaveAttribute('href','/g/'+a+'/activities/listen');
 expect(checks).toEqual([{namespace:'rebuild_v2',sourceId:'original',sourceDigest:'d'.repeat(64),requestKey,method:'POST',path:'/api/v2/activities/listen/access/'+token+'/accept',data:{revision:7,confirm:true}}]);
 await page.getByRole('button',{name:'保全原稿並結束此操作',exact:true}).click();await expect(page.getByText('結果已確認',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'保全至本群',exact:true})).toHaveCount(0);expect(invitationRequests).toEqual([]);expect(sources).toContain(a);
});

test('inventory preserves historical originals and keeps competing active group input unchanged',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');await legacySource(page);
 const token='t'.repeat(32),key='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+token,raw=JSON.stringify({key:'11111111-1111-4111-8111-111111111111',input:{revision:7,confirm:true}});
 const current=await page.evaluate(async({scope,key,raw})=>{
  const s=(window as any).groupLifetime,p=s.pages.filter((p:any)=>p.isActive()).at(-1),opened=await s.openDraft(key,scope),h=await s.saveDraft(opened.handle,raw);await s.saveDraft(h,'null',true);await s.discardDraft((await s.openDraft(key,scope)).handle);
  const target=p.client.draftKey(key),other=await s.openDraft(target,scope),current=s.encodePageDraft(JSON.stringify({key:'22222222-2222-4222-8222-222222222222',input:{revision:8,confirm:true}}),p);await s.saveDraft(other.handle,current);return current;
 },{scope,key,raw});
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/me/legacy-operation-results'),a);
 await expect(page.getByRole('button',{name:'保全至本群',exact:true})).toBeVisible();await page.getByRole('button',{name:'保全至本群',exact:true}).click();
 await expect(page.getByRole('button',{name:'唯讀核對原結果',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'保全至本群',exact:true})).toHaveCount(0);
 const stored=await page.evaluate(async({scope,a})=>{const s=(window as any).groupLifetime;return {active:(await s.listDurableDrafts(scope,a))[0].raw,versions:(await s.listDurableVersions(scope,a)).map((r:any)=>r.raw),originals:(await s.listDurableVersions(scope)).map((r:any)=>r.raw)};},{scope,a});
 expect(stored.active).toBe(current);expect(stored.versions.some((v:string)=>JSON.parse(v).raw===raw)).toBe(true);expect(stored.originals).toContain(raw);
});

test('wrong-group inventory does not expose an unscoped original or consume its session bytes',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');await legacySource(page);const originalKey='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+'t'.repeat(32),raw=JSON.stringify({key:'11111111-1111-4111-8111-111111111111',input:{revision:7,confirm:true}});
 await page.evaluate(({originalKey,raw})=>sessionStorage.setItem(originalKey,raw),{originalKey,raw});
 await page.evaluate(b=>(window as any).groupLifetime.router.navigate('/g/'+b+'/me/legacy-operation-results'),b);
 await expect(page.getByText('本瀏覽器沒有此操作的可核對原稿。',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'下載原稿',exact:true})).toHaveCount(0);
 expect(await page.evaluate(originalKey=>sessionStorage.getItem(originalKey),originalKey)).toBe(raw);
});

test('damaged originals remain downloadable without entering an editor or group store',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');await legacySource(page);const key='qgroup:rebuild:music:v1:'+scope,raw='{broken';
 await page.evaluate(({key,raw})=>sessionStorage.setItem(key,raw),{key,raw});await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/me/legacy-operation-results'),a);
 await expect(page.getByRole('button',{name:'下載原稿',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'保全至本群',exact:true})).toHaveCount(0);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'下載原稿',exact:true}).click();expect((await download).suggestedFilename()).toBe('qgroup-original-draft.json');
 expect(await page.evaluate(({key})=>sessionStorage.getItem(key),{key})).toBe(raw);expect(await page.evaluate(async({scope,a})=>(await (window as any).groupLifetime.listDurableDrafts(scope,a)).length,{scope,a})).toBe(0);
});

test('an unavailable source blocks unscoped import while retained group originals remain downloadable and can retry source lookup',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');const token='t'.repeat(32),originalKey='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+token,raw=JSON.stringify({key:'11111111-1111-4111-8111-111111111111',input:{revision:7,confirm:true}}),other=JSON.stringify({key:'22222222-2222-4222-8222-222222222222',input:{revision:8,confirm:true}});
 await page.evaluate(async({scope,a,originalKey,raw,other})=>{const s=(window as any).groupLifetime,p=s.pages.filter((p:any)=>p.isActive()).at(-1),target=p.client.draftKey(originalKey),opened=await s.openDraft(target,scope),wrapped=JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'d'.repeat(64),namespace:'rebuild_v2',raw});await s.saveDraft(opened.handle,wrapped);sessionStorage.setItem(originalKey,other);},{scope,a,originalKey,raw,other});
 let unavailable=true;
 await page.route('https://lifetime.invalid/api/v2/me/legacy-browser/source?**',route=>unavailable?route.fulfill({status:503,json:{code:'UNAVAILABLE',message:'來源暫時不可用'}}):route.fulfill({json:{namespace:'rebuild_v2',sourceId:'original',sourceDigest:'d'.repeat(64),groupId:a,scope:'b'.repeat(64)}}));
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/me/legacy-operation-results'),a);
 await expect(page.getByText('無法核對未分群原稿來源；原稿保留。',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'下載原稿',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'保全至本群',exact:true})).toHaveCount(0);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'下載原稿',exact:true}).click();expect((await download).suggestedFilename()).toBe('qgroup-original-draft.json');
 expect(await page.evaluate(originalKey=>sessionStorage.getItem(originalKey),originalKey)).toBe(other);
 unavailable=false;await page.getByRole('button',{name:'重新核對原稿來源',exact:true}).click();await expect(page.getByRole('button',{name:'保全至本群',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'重新核對原稿來源',exact:true})).toHaveCount(0);
});

test('source outage handling cannot return retained draft bytes after local logout erasure',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');const originalKey='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+'t'.repeat(32),raw=JSON.stringify({key:'11111111-1111-4111-8111-111111111111',input:{revision:7,confirm:true}});
 await page.evaluate(async({scope,a,originalKey,raw})=>{const s=(window as any).groupLifetime,p=s.pages.filter((p:any)=>p.isActive()).at(-1),target=p.client.draftKey(originalKey),opened=await s.openDraft(target,scope);await s.saveDraft(opened.handle,JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'d'.repeat(64),namespace:'rebuild_v2',raw}));},{scope,a,originalKey,raw});
 let release=()=>{},requested=false,ended=false;const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('https://lifetime.invalid/api/v2/me/legacy-browser/source?**',async route=>{requested=true;await gate;ended=true;await route.fulfill({status:503,json:{code:'UNAVAILABLE',message:'來源暫時不可用'}});});
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/me/legacy-operation-results'),a);await expect.poll(()=>requested).toBe(true);
 await page.evaluate(async()=>(window as any).groupLifetime.clearDurableDrafts());release();await expect.poll(()=>ended).toBe(true);
 await expect(page.getByRole('button',{name:'下載原稿',exact:true})).toHaveCount(0);await expect(page.getByText('本機原稿已因登出清除；請重新讀取',{exact:true})).toBeVisible({timeout:10000});
});

test('a checked receipt cannot confirm different bytes loaded into the same draft key by another tab',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');await legacySource(page);const originalKey='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+'t'.repeat(32),raw=JSON.stringify({key:'11111111-1111-4111-8111-111111111111',input:{revision:7,confirm:true}}),other=JSON.stringify({key:'22222222-2222-4222-8222-222222222222',input:{revision:8,confirm:true}});
 const target=await page.evaluate(async({scope,a,originalKey,raw})=>{const s=(window as any).groupLifetime,p=s.pages.filter((p:any)=>p.isActive()).at(-1),target=p.client.draftKey(originalKey),opened=await s.openDraft(target,scope);await s.saveDraft(opened.handle,JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'d'.repeat(64),namespace:'rebuild_v2',raw}));return target;},{scope,a,originalKey,raw});
 const checks:unknown[]=[];await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/me/legacy-requests/check',async route=>{checks.push(route.request().postDataJSON());await route.fulfill({json:{groupId:a,committed:true}});});
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/me/legacy-operation-results'),a);await page.getByRole('button',{name:'唯讀核對原結果',exact:true}).click();await expect(page.getByRole('button',{name:'保全原稿並結束此操作',exact:true})).toBeVisible();
 await page.evaluate(async({scope,target,other})=>{const s=(window as any).groupLifetime,current=await s.openDraft(target,scope),wrapped=JSON.parse(current.raw);await s.saveDraft(current.handle,JSON.stringify({...wrapped,raw:other}));await s.queryClients.at(-1).invalidateQueries({queryKey:['legacy-group-recovery']});},{scope,target,other});
 await expect(page.getByRole('button',{name:'保全原稿並結束此操作',exact:true})).toHaveCount(0);await expect(page.getByText('原編號與內容已有提交回執。',{exact:true})).toHaveCount(0);expect(checks).toHaveLength(1);
 expect(await page.evaluate(async({scope,target})=>JSON.parse((await (window as any).groupLifetime.openDraft(target,scope)).raw).raw,{scope,target})).toBe(other);
 await page.getByRole('button',{name:'唯讀核對原結果',exact:true}).click();await expect(page.getByRole('button',{name:'保全原稿並結束此操作',exact:true})).toBeVisible();expect(checks).toHaveLength(2);expect(checks[1]).toMatchObject({requestKey:'22222222-2222-4222-8222-222222222222',data:{revision:8,confirm:true}});
});

test('original access recovery uses captured membership for source adoption while keeping token authority and never replays acceptance',async({page})=>{
 const s=await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');const sources=await legacySource(page),token='t'.repeat(32),requestKey='11111111-1111-4111-8111-111111111111',originalKey='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+token,raw=' { "key":"'+requestKey+'", "input":{"revision":7,"confirm":true} } ';
 await page.evaluate(async({originalKey,raw,scope})=>{const s=(window as any).groupLifetime,opened=await s.openDraft(originalKey,scope);await s.saveDraft(opened.handle,raw);},{originalKey,raw,scope});
 const acceptances:string[]=[],checks:unknown[]=[];
 await page.route('https://lifetime.invalid/api/v2/**/access/'+token+'**',async route=>{
  if(route.request().method()==='POST')acceptances.push(route.request().url());
  await route.fulfill({json:{id:'listen',title:'原查看邀請',revision:7,scope:'e'.repeat(64)}});
 });
 await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/me/legacy-requests/check',async route=>{checks.push(route.request().postDataJSON());await route.fulfill({json:{groupId:a,committed:true,target:{kind:'activity',id:'listen'}}});});
 await page.evaluate(({a,token})=>(window as any).groupLifetime.router.navigate('/g/'+a+'/activities/listen/access/'+token),{a,token});
 const recovery=page.getByRole('link',{name:'唯讀核對舊操作結果',exact:true});await expect(recovery).toHaveAttribute('href','/g/'+a+'/me/legacy-operation-results/'+requestKey);await expect(page.getByRole('button',{name:'接受查看邀請',exact:true})).toBeDisabled();
 const captured=await page.evaluate(async({scope,a,originalKey})=>{const s=(window as any).groupLifetime,p=s.pages.filter((p:any)=>p.isActive()).at(-1);return {mode:p.mode,member:p.session.scope,token:p.client.authorityScope,raw:(await s.listDurableDrafts(scope,a))[0].raw,original:(await s.openDraft(originalKey,scope)).raw};},{scope,a,originalKey});
 expect(captured).toEqual({mode:'invitation',member:'b'.repeat(64),token:'e'.repeat(64),raw:expect.any(String),original:null});expect(JSON.parse(captured.raw).raw).toBe(raw);expect(sources).toContain(a);expect(checks).toHaveLength(0);
 await recovery.click();await page.getByRole('button',{name:'唯讀核對原結果',exact:true}).click();
 await expect(page.getByRole('link',{name:'開啟原結果',exact:true})).toHaveAttribute('href','/g/'+a+'/activities/listen');
 expect(checks).toEqual([{namespace:'rebuild_v2',sourceId:'original',sourceDigest:'d'.repeat(64),requestKey,method:'POST',path:'/api/v2/activities/listen/access/'+token+'/accept',data:{revision:7,confirm:true}}]);
 await page.getByRole('button',{name:'保全原稿並結束此操作',exact:true}).click();await expect.poll(()=>page.evaluate(async({scope,a})=>(await (window as any).groupLifetime.listDurableDrafts(scope,a)).length,{scope,a})).toBe(0);
 expect(acceptances).toEqual([]);expect(s.requests).not.toContain('/api/v2/activities/listen/access/'+token+'/accept');
});

for(const mismatch of ['changed-member','no-member'] as const)test('access token cannot adopt an original with '+mismatch+' source authority',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');const token='t'.repeat(32),originalKey='qgroup:rebuild:activity-draft:access:v1:'+scope+':listen:'+token,raw=JSON.stringify({key:'11111111-1111-4111-8111-111111111111',input:{revision:7,confirm:true}}),sources:string[]=[];
 await page.evaluate(async({originalKey,raw,scope})=>{const s=(window as any).groupLifetime,opened=await s.openDraft(originalKey,scope);await s.saveDraft(opened.handle,raw);},{originalKey,raw,scope});
 if(mismatch==='no-member')await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/session',route=>route.fulfill({status:404,json:{code:'GROUP_NOT_FOUND',message:'沒有本群資格'}}));
 await page.route('https://lifetime.invalid/api/v2/**/access/'+token,route=>route.fulfill({json:{id:'listen',title:'原查看邀請',revision:7,scope:'e'.repeat(64)}}));
 await page.route('https://lifetime.invalid/api/v2/me/legacy-browser/source?**',async route=>{sources.push(route.request().url());await route.fulfill({json:{namespace:'rebuild_v2',sourceId:'original',sourceDigest:'d'.repeat(64),groupId:a,scope:'e'.repeat(64)}});});
 if(mismatch==='no-member')await page.goto('https://lifetime.invalid/?start='+encodeURIComponent('/g/'+a+'/activities/listen/access/'+token));
 else await page.evaluate(({a,token})=>(window as any).groupLifetime.router.navigate('/g/'+a+'/activities/listen/access/'+token),{a,token});
 await expect(page.getByRole('heading',{name:'接受活動可見邀請',exact:true})).toBeVisible();
 if(mismatch==='changed-member'){await expect(page.getByText('無法讀取原稿，請先保全原稿再繼續。',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'接受查看邀請',exact:true})).toBeDisabled();}
 else {await expect(page.getByRole('button',{name:'接受查看邀請',exact:true})).toBeDisabled();expect(sources).toEqual([]);}
 expect(await page.evaluate(async({scope,originalKey})=>(await (window as any).groupLifetime.openDraft(originalKey,scope)).raw,{scope,originalKey})).toBe(raw);
 expect(await page.evaluate(async({scope,a})=>(await (window as any).groupLifetime.listDurableDrafts(scope,a)).length,{scope,a})).toBe(0);
});

test('restores unsent original input only in its source group and keeps group B usable',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');const sources=await legacySource(page);
 const raw=' { "value":"舊群原輸入", "dirty":true } ';await seedOriginal(page,raw);
 await page.evaluate(b=>(window as any).groupLifetime.router.navigate('/g/'+b+'/legacy-probe'),b);
 await expect(page.getByLabel('原輸入')).toBeEnabled();await expect(page.getByLabel('原輸入')).toHaveValue('');
 expect(await page.evaluate(async scope=>(await (window as any).groupLifetime.openDraft('qgroup:rebuild:music:v1:'+scope,scope)).raw,scope)).toBe(raw);
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/legacy-probe'),a);
 await expect(page.getByRole('button',{name:'恢復本機原稿',exact:true})).toBeVisible();await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();
 await expect(page.getByLabel('原輸入')).toHaveValue('舊群原輸入');await expect(page.getByLabel('原輸入')).toBeEnabled();
 expect(sources).toContain(b);expect(sources).toContain(a);expect(await page.evaluate(()=>(window as any).groupLifetime.sent)).toBe(0);
});

for(const kind of ['durable','reviewed'] as const)test(kind+' hook routes original uncertain work to read-only recovery and never sends it',async({page})=>{
 const s=await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');await legacySource(page);
 const requestKey='11111111-1111-4111-8111-111111111111',raw=kind==='durable'?JSON.stringify({value:'原輸入',dirty:true,pending:{key:requestKey,input:{label:'原輸入'}}}):JSON.stringify({dirty:true,pending:{key:requestKey,input:{label:'原輸入'}}});
 await seedOriginal(page,raw);await page.evaluate(({a,kind})=>(window as any).groupLifetime.router.navigate('/g/'+a+'/'+(kind==='durable'?'legacy-probe':'reviewed-legacy-probe')),{a,kind});
 await expect(page.getByRole('link',{name:'唯讀核對舊操作結果',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'送出探針',exact:true})).toBeDisabled();
 await expect(page.getByRole('button',{name:'保全原稿後繼續',exact:true})).toHaveCount(0);
 const before=await page.evaluate(async({scope,a})=>(await (window as any).groupLifetime.listDurableDrafts(scope,a))[0].raw,{scope,a});expect(JSON.parse(before).raw).toBe(raw);
 const checks:unknown[]=[];await page.route('https://lifetime.invalid/api/v2/groups/'+a+'/me/legacy-requests/check',async route=>{checks.push(route.request().postDataJSON());await route.fulfill({json:{groupId:a,committed:true}});});
 await page.getByRole('link',{name:'唯讀核對舊操作結果',exact:true}).click();await page.getByRole('button',{name:'保留操作並離開',exact:true}).click();
 await expect(page.getByRole('heading',{name:'舊操作結果',exact:true})).toBeVisible();expect(checks).toHaveLength(0);
 await page.getByRole('button',{name:'唯讀核對原結果',exact:true}).click();await expect(page.getByText('原編號與內容已有提交回執。',{exact:true})).toBeVisible();expect(checks).toEqual([expect.objectContaining({requestKey,path:'/api/v2/me/music',data:{label:'原輸入'}})]);
 await page.getByRole('button',{name:'保全原稿並結束此操作',exact:true}).click();
 await expect.poll(()=>page.evaluate(async({scope,a})=>(await (window as any).groupLifetime.listDurableDrafts(scope,a)).length,{scope,a})).toBe(0);
 expect(await page.evaluate(()=>(window as any).groupLifetime.sent)).toBe(0);expect(s.requests.some(path=>path==='/api/v2/me/music')).toBe(false);
});

test('a delayed source lookup cannot adopt originals after switching the captured group',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 let release:()=>void=()=>{},requested=false;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('https://lifetime.invalid/api/v2/me/legacy-browser/source?**',async route=>{
  const group=new URL(route.request().url()).searchParams.get('groupId');
  if(group===a){requested=true;await gate;await route.fulfill({json:{namespace:'rebuild_v2',sourceId:'original',sourceDigest:'d'.repeat(64),groupId:a,scope:'b'.repeat(64)}});}
  else await route.fulfill({json:null});
 });
 const raw='{"value":"原群未送原稿","dirty":true}';await seedOriginal(page,raw);
 await page.evaluate(a=>(window as any).groupLifetime.router.navigate('/g/'+a+'/legacy-probe'),a);await expect.poll(()=>requested).toBe(true);
 await page.evaluate(b=>(window as any).groupLifetime.router.navigate('/g/'+b+'/activities'),b);await expect(page.getByTestId('group')).toHaveText(b);release();
 await expect.poll(()=>page.evaluate(async({scope,a})=>(await (window as any).groupLifetime.listDurableDrafts(scope,a)).length,{scope,a})).toBe(0);
 expect(await page.evaluate(async scope=>(await (window as any).groupLifetime.openDraft('qgroup:rebuild:music:v1:'+scope,scope)).raw,scope)).toBe(raw);
});

// The latest main adds this entry to the legacy homepage. Exercise the real
// anchor and destination through the captured group router and shared route.
test('legacy homepage Beta entry preserves original and A B group destinations',async({page})=>{
 await setup(page);await expect(page.getByTestId('music')).toHaveText('loaded');
 const calls:string[]=[];
 await page.route('https://lifetime.invalid/api/v2/**activities**',async route=>{
  calls.push(new URL(route.request().url()).pathname);
  await route.fulfill({json:{events:[],page:1,hasMore:false}});
 });
 for(const group of [a,b,null]){
  const prefix=group?'/g/'+group:'';
  const before=calls.length;
  await page.goto('https://lifetime.invalid/?homeProbe=1&start='+encodeURIComponent(prefix+'/activities'));
  const entry=page.getByRole('link',{name:'體驗新版',exact:true});
  await expect(entry).toHaveAttribute('href',prefix+'/beta/activities');
  await entry.click();
  await expect.poll(()=>page.evaluate(()=>(window as any).groupLifetime.router.state.location.pathname)).toBe(prefix+'/beta/activities');
  await expect.poll(()=>calls.slice(before).length).toBeGreaterThan(0);
  expect(calls.slice(before).every(path=>path===('/api/v2'+(group?'/groups/'+group:'')+'/activities'))).toBe(true);
 }
});
