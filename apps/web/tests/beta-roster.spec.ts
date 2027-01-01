import { test,expect } from './fixtures';
import type { BrowserContext, Page } from '@playwright/test';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);

async function login(context:BrowserContext,user:string){
  await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);
}
async function music(context:BrowserContext,user:string){
  await login(context,user);
  const session=await (await context.request.get('/api/v2/session')).json();
  const headers={Origin:origin,'X-Account-Scope':session.scope,'X-CSRF-Token':session.csrf,'Idempotency-Key':crypto.randomUUID()};
  const selections=user==='alice'?[{entryId:'sub-2',level:4}]:[{entryId:'sub-0',level:3},{entryId:'sub-2',level:1}];
  expect((await context.request.put('/api/v2/me/music',{headers,data:{profileId:null,musicEpoch:0,revision:0,selections}})).ok()).toBe(true);
}

test('signup and editing a note stay on the activity, including clearing it',async({page,context})=>{
  await login(context,'alice');
  await page.setViewportSize({width:360,height:740});
  const action=(name:string)=>page.getByRole('button',{name,exact:true});
  await page.goto('/beta/activities/new');
  await page.getByLabel('活動名稱').fill('日音下午場');
  await page.getByRole('button',{name:'活動日期',exact:true}).click();
  await page.getByLabel('輸入日期').fill('2099-12-12');
  await page.getByRole('button',{name:'完成',exact:true}).click();
  await page.getByLabel('地點').fill('東口');
  await action('進階設定').click();
  await page.getByRole('switch',{name:'發布後同步到 QQ 群'}).click();
  await action('發布活動').click();
  await expect(page.getByRole('heading',{name:'日音下午場'})).toBeVisible();
  await login(context,'bob');
  await page.reload();
  await expect(action('我要報名')).toBeVisible();
  await expect(page.getByText(/提交即接受/)).toHaveCount(0);
  await action('新增備註').click();
  const input=page.getByRole('textbox',{name:/報名備註/});
  await expect(input).toBeFocused();
  await input.fill('晚到十分鐘');
  await action('我要報名').click();
  const roster=page.locator('#participants');
  await expect(roster).toContainText('晚到十分鐘');
  await expect(page.locator('.rsvp .success')).toBeFocused();
  await action('修改備註').click();
  await input.fill('取消的修改');
  await action('取消').click();
  await expect(action('修改備註')).toBeFocused();
  await expect(page.locator('.own-note')).toHaveText('晚到十分鐘');
  await action('修改備註').click();
  await input.fill('會準時到');
  await action('保存備註').click();
  await expect(roster).toContainText('會準時到');
  await expect(action('修改備註')).toBeFocused();
  await expect(page.locator('.beta-toasts [role=status]').filter({hasText:'已更新報名備註'})).toBeVisible();
  await page.reload();
  await action('修改備註').click();
  await expect(input).toHaveValue('會準時到');
  await input.fill('');
  await action('保存備註').click();
  await expect(action('新增備註')).toBeFocused();
  await expect(roster).not.toContainText('會準時到');
  const keys:string[]=[],bodies:unknown[]=[];
  await page.route('**/api/v2/activities/*/attendees/*/registration',async route=>{
    keys.push(route.request().headers()['idempotency-key']!);
    bodies.push(route.request().postDataJSON());
    const response=await route.fetch();
    await route.fulfill(keys.length===1?{response,body:'{'}:{response});
  });
  await action('新增備註').click();
  await input.fill('直接到場');
  await action('保存備註').click();
  const retry=action('重試保存備註');
  await expect(retry).toBeFocused();
  await expect(page.locator('.beta-toasts [role=alert]')).toContainText('重試保存備註');
  await page.locator('.beta-toasts').getByRole('button',{name:'關閉提示'}).click();
  await retry.click();
  await expect(roster).toContainText('直接到場');
  await expect(action('修改備註')).toBeFocused();
  expect(keys[0]).toBeTruthy();
  expect(keys).toEqual([keys[0],keys[0]]);
  expect(bodies[1]).toEqual(bodies[0]);
  await expect(roster.locator('li')).toHaveCount(2);
});

test.describe('music preview',()=>{
  test.use({rosterExamples:true});
  test('keeps access warnings separate from signup status, notes and guest registration',async({page,context})=>{
    await login(context,'alice');
    let state='removed';
    await page.route('**/api/v2/activities/listen/roster*',async route=>{
      const response=await route.fetch(),data=await response.json();
      data.participants=data.participants.map((p:{id:string})=>p.id==='managed-listen'?{...p,accessState:state}:p);
      await route.fulfill({response,json:data});
    });
    for(const [value,label] of [['removed','已退群'],['restricted','無看板權限'],['pending','群資格待確認'],['unavailable','暫時無法核對資格']] as const){
      state=value;
      await page.goto('/beta/activities/listen#participant-managed-listen');await page.reload();
      const roster=page.locator('#participants'),row=roster.locator('li').filter({hasText:'小白'});
      await expect(roster.locator('li')).toHaveCount(3);
      await expect(row).toContainText(label);
      await expect(row).toContainText('候補第 1 位');
      await expect(row.getByRole('button')).toHaveCount(0);
      // Music access is separate from an organizer's roster responsibilities.
      await expect(row.getByRole('link')).toHaveCount(1);
      await expect(row.getByRole('link',{name:'管理 小白 的報名',exact:true})).toHaveAttribute('href','/beta/activities/listen?person=managed-listen&view=roster');
      await expect(row.getByRole('link',{name:'核對 小白 的安排',exact:true})).toHaveCount(0);
      await expect(row.getByRole('link',{name:/成分/})).toHaveCount(0);
      await expect(row.locator('.music-affordance')).toHaveCount(0);
      await expect(page.getByRole('dialog',{name:'音樂成分'})).toHaveCount(0);
      await expect(roster.getByRole('button',{name:'查看 未認領同行 的成分'})).toHaveCount(0);
      await expect(roster.getByRole('link',{name:'管理 未認領同行 的報名'}).locator('svg')).toBeVisible();
      for(const width of [320,390,1440])for(const theme of ['light','dark'] as const){
        await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme});
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      }
    }
    await page.unroute('**/api/v2/activities/listen/roster*');await page.reload();
    await expect(page.getByRole('dialog',{name:'音樂成分'})).toBeVisible();
    await page.getByRole('button',{name:'關閉成分',exact:true}).click();
    await expect(page.getByRole('button',{name:'查看 小白 的成分'})).toBeFocused();
  });

  test('requests original qualification, keeps music and separates the default cache',async({page,context})=>{
    await music(context,'bob');await music(context,'alice');
    let includeAccess=false;
    await page.route('**/api/v2/activities/listen/roster*',async route=>{
      const response=await route.fetch(),data=await response.json();
      if(new URL(route.request().url()).searchParams.get('includeAccess')==='1'){
        includeAccess=true;
        data.participants=data.participants.map((p:{id:string})=>p.id==='managed-listen'?{...p,accessState:'removed',musicAccessBlocked:false}:p).reverse();
      }
      await route.fulfill({response,json:data});
    });
    await page.goto('/beta/activities/listen');
    const roster=page.locator('#participants'),person=roster.getByRole('button',{name:'查看 小白 的成分'});
    await expect(roster.locator('li').filter({hasText:'小白'})).toContainText('已退群');
    expect(includeAccess).toBe(true);
    await expect(roster.locator('li').first()).toContainText('小青');
    await person.click();await expect(page.getByRole('dialog')).toContainText('YOASOBI');
    await page.getByRole('button',{name:'關閉成分',exact:true}).click();await expect(person).toBeFocused();
    await page.goto('/activities/listen');
    await expect(page.locator('body')).not.toContainText('已退群');
  });

  test('removes an open profile when the roster loses access',async({page,context})=>{
    await music(context,'bob');await music(context,'alice');
    await page.clock.install();
    await page.goto('/beta/activities/listen');
    await page.getByRole('button',{name:'查看 小白 的成分'}).click();
    await expect(page.getByRole('dialog')).toContainText('YOASOBI');
    await page.route('**/api/v2/activities/listen/roster*',async route=>{
      const response=await route.fetch(),data=await response.json();
      data.participants=data.participants.map((p:{id:string})=>p.id==='managed-listen'?{...p,accessState:'restricted'}:p);
      await route.fulfill({response,json:data});
    });
    await page.clock.fastForward(60000);
    await expect(page.locator('#participants')).toContainText('無看板權限');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('#participants')).toBeFocused();
    await expect(page.locator('#participants li')).toHaveCount(3);
  });
  test('the name and portrait open music beside an independent roster action',async({page,context})=>{
    await music(context,'bob');await music(context,'alice');
    await page.setViewportSize({width:320,height:660});
    await page.goto('/beta/activities/listen#participants');
    const row=page.locator('#participants .beta-participant-row').filter({hasText:'小白'});
    const profile=row.getByRole('button',{name:'查看 小白 的成分'});
    const manage=row.getByRole('link',{name:'管理 小白 的報名'});
    await expect(manage).toHaveText('');
    await expect(manage.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(manage).toHaveAttribute('title','編輯報名');
    await expect(profile.locator('.music-affordance')).toHaveCount(0);
    const box=await manage.boundingBox(),left=await profile.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(left!.x+left!.width).toBeLessThanOrEqual(box!.x);
    for(const target of ['.participant-name','.avatar']){
      await profile.locator(target).click();
      await expect(page.getByRole('dialog',{name:'音樂成分'})).toContainText('Aimer');
      await expect(page).toHaveURL('/beta/activities/listen#participants');
      await page.keyboard.press('Escape');
      await expect(profile).toBeFocused();
    }
    await manage.click();
    await expect(page.getByRole('dialog',{name:'管理報名'})).toBeVisible();
    await expect(page.getByRole('dialog',{name:'音樂成分'})).toHaveCount(0);
    await page.getByRole('button',{name:'返回參加人員'}).click();
    await expect(page).toHaveURL('/beta/activities/listen#participants');
    await expect(manage).toBeFocused();
  });
  test('shows complete music in the dialog and closes back to the same participant',async({page,context})=>{
    await music(context,'bob');await music(context,'alice');
    await page.setViewportSize({width:320,height:680});
    await page.goto('/beta/activities/listen');
    const person=page.getByRole('button',{name:'查看 小白 的成分'});
    await person.click();
    const dialog=page.getByRole('dialog',{name:'音樂成分'});
    await expect(dialog.locator('.shared-picks')).toContainText('Aimer');
    // Measure both elements in one frame while the dialog slides into view.
    const alignment=await dialog.getByRole('button',{name:'關閉成分'}).evaluate(button=>{
      const close=button.getBoundingClientRect();
      const profile=button.closest('[role="dialog"]')!.querySelector('.music-person')!.getBoundingClientRect();
      return {gap:close.left-profile.right,offset:Math.abs(close.top+close.height/2-profile.top-profile.height/2)};
    });
    expect(alignment.gap).toBeGreaterThanOrEqual(0);
    expect(alignment.offset).toBeLessThan(2);
    for(const [who,degree] of [['me',4],['other',1]] as const){
      const meter=dialog.locator(`.shared-picks [data-who=${who}] .music-degree-meter`);
      await expect(meter.locator('circle')).toHaveCount(4);
      await expect(meter.locator('circle[fill="currentColor"]')).toHaveCount(degree);
    }
    await expect(dialog.locator('.shared-picks')).toContainText('我：本命');
    await expect(dialog.locator('.shared-picks')).toContainText('對方：只聽過幾首');
    await expect(dialog).toContainText('YOASOBI');
    await expect(dialog.locator('.music-picks li').filter({hasText:'YOASOBI'})).toContainText('對方：常聽');
    await expect(dialog.locator('.music-picks li')).toHaveCount(2);
    await expect(dialog.getByRole('link',{name:'查看完整成分'})).toHaveCount(0);
    await expect(page).toHaveURL('/beta/activities/listen');
    expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(person).toBeFocused();
    await person.click();
    await dialog.getByRole('button',{name:'關閉成分',exact:true}).click();
    await expect(person).toBeFocused();
    await expect(page).toHaveURL('/beta/activities/listen');
    await expect(person).toBeInViewport();
    const guest=page.locator('#participants li').filter({hasText:'未認領同行'});
    await expect(guest).toContainText('同行原文');
    await expect(guest.getByRole('link',{name:'邀請本人認領'})).toBeVisible();
    await guest.locator('.participant-name').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  test('does not reveal a linked profile before the viewer has music',async({page,context})=>{
    await music(context,'bob');await login(context,'alice');
    await page.goto('/beta/activities/listen');
    await page.getByRole('button',{name:'查看 小白 的成分'}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByRole('link',{name:'保存成分'})).toHaveAttribute('href','/beta/welcome?returnTo=%2Fbeta%2Factivities%2Flisten%23participant-managed-listen');
    await expect(dialog).not.toContainText('YOASOBI');
  });
  async function enterSetup(page:Page,context:BrowserContext,path='/beta/activities/listen'){
    await music(context,'bob');await login(context,'alice');
    await page.goto(path);
    await page.getByRole('button',{name:'查看 小白 的成分'}).click();
    await page.getByRole('dialog',{name:'音樂成分'}).getByRole('link',{name:'保存成分'}).click();
    await expect(page).toHaveURL(/\/beta\/welcome\?/);
  }
  async function saveBasicMusic(page:Page){
    await page.getByRole('button',{name:'首次填寫成分',exact:true}).click();
    await page.getByRole('button',{name:'保存並選擇領域',exact:true}).click();
    await page.getByRole('button',{name:'略過領域，選擇細分',exact:true}).click();
    await page.getByRole('button',{name:'Aimer',exact:true}).click();
    await page.getByRole('button',{name:'保存基礎成分',exact:true}).click();
  }
  test('saving from the attendee dialog returns directly and keeps the original list history',async({page,context})=>{
    await music(context,'bob');await login(context,'alice');
    await page.setViewportSize({width:320,height:680});
    const list='/beta/activities?q='+encodeURIComponent('週末');
    await page.goto(list);await page.getByRole('link',{name:/週末一起聽日系音樂/}).click();
    await page.getByRole('button',{name:'查看 小白 的成分'}).click();
    await page.getByRole('dialog',{name:'音樂成分'}).getByRole('link',{name:'保存成分'}).click();
    await saveBasicMusic(page);
    await expect(page).toHaveURL('/beta/activities/listen#participant-managed-listen');
    const dialog=page.getByRole('dialog',{name:'音樂成分'});
    await expect(dialog.locator('.shared-picks')).toContainText('我：常聽');
    await expect(dialog.locator('.shared-picks')).toContainText('對方：只聽過幾首');
    await expect(page.locator('.beta-app').getByRole('dialog',{name:'音樂成分'})).toHaveCount(1);
    await page.keyboard.press('Escape');
    const person=page.getByRole('button',{name:'查看 小白 的成分'});
    await expect(person).toBeFocused();await expect(person).toBeInViewport();
    await expect(page).toHaveURL('/beta/activities/listen#participants');
    await page.getByRole('button',{name:'活動列表',exact:true}).click();
    await expect(page).toHaveURL(origin+list);
  });
  test('browser Back and a refreshed setup preserve the participant and complete query',async({page,context})=>{
    await enterSetup(page,context,'/beta/activities/listen?invite=one');
    const destination='/beta/activities/listen?invite=one#participant-managed-listen';
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(destination);
    await page.goBack();
    await expect(page).toHaveURL(origin+destination);
    const dialog=page.getByRole('dialog',{name:'音樂成分'});
    await expect(dialog.getByRole('link',{name:'保存成分'})).toBeVisible();
    await expect(page.locator('.beta-app').getByRole('dialog',{name:'音樂成分'})).toHaveCount(1);
    await dialog.getByRole('link',{name:'保存成分'}).click();await page.reload();
    await saveBasicMusic(page);
    await expect(page).toHaveURL(origin+destination);
    await expect(dialog.locator('.shared-picks')).toContainText('Aimer');
    await dialog.getByRole('button',{name:'關閉成分',exact:true}).click();
    await expect(page.getByRole('button',{name:'查看 小白 的成分'})).toBeFocused();
    await page.reload();await expect(dialog).toHaveCount(0);
  });
  test('an unknown completion stays in setup and retries the same request before returning',async({page,context})=>{
    await enterSetup(page,context);
    const keys:string[]=[];
    await page.route('**/api/v2/me/onboarding',async route=>{
      if(route.request().method()!=='POST')return route.continue();
      const input=route.request().postDataJSON();
      // The existing progress command completes basic music without a second finish request.
      if(input.command!=='progress'||input.step!=='complete')return route.continue();
      keys.push(route.request().headers()['idempotency-key']!);
      const response=await route.fetch();await route.fulfill(keys.length===1?{response,body:'{'}:{response});
    });
    await saveBasicMusic(page);
    await expect(page.getByRole('heading',{name:'選擇細分',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'重試',exact:true})).toBeVisible();
    await expect(page).toHaveURL(/\/beta\/welcome\?/);
    await page.getByRole('button',{name:'重試',exact:true}).click();
    await expect(page).toHaveURL('/beta/activities/listen#participant-managed-listen');
    await expect(page.getByRole('dialog',{name:'音樂成分'}).locator('.shared-picks')).toContainText('Aimer');
    expect(keys).toHaveLength(2);expect(keys[1]).toBe(keys[0]);
  });
  test('an invalid return marker does not open a private invitation or throw on malformed encoding',async({page,context})=>{
    await music(context,'bob');await login(context,'alice');
    const errors:Error[]=[];page.on('pageerror',error=>errors.push(error));
    for(const hash of ['#participant-hidden-invited','#participant-%E0%A4%A']){
      await page.goto('/beta/activities/listen'+hash);
      await expect(page.getByRole('button',{name:'查看 小白 的成分'})).toBeVisible();
      await expect(page.getByRole('dialog',{name:'音樂成分'})).toHaveCount(0);
      await expect(page.locator('#participants')).not.toContainText('私人邀請');
    }
    expect(errors).toEqual([]);
  });
  test('retries my levels without hiding the other person or inventing a level',async({page,context})=>{
    await music(context,'bob');await music(context,'alice');
    await page.goto('/beta/activities/listen');
    const person=page.getByRole('button',{name:'查看 小白 的成分'});
    await expect(person).toBeVisible();
    let reads=0;
    await page.route('**/api/v2/me/music',async route=>{
      if(++reads===1)await route.abort('failed');else await route.continue();
    });
    await person.click();
    const dialog=page.getByRole('dialog',{name:'音樂成分'}),shared=dialog.locator('.shared-picks');
    await expect(shared.getByRole('alert')).toHaveText('無法讀取我的喜好程度。');
    await expect(shared).toContainText('對方：只聽過幾首');
    await expect(shared.locator('.music-pick-levels')).not.toContainText('我：');
    await expect(dialog).toContainText('YOASOBI');
    await shared.getByRole('button',{name:'重新讀取我的程度'}).click();
    await expect(shared).toContainText('我：本命');
    await expect(shared.getByRole('heading')).toBeFocused();
    await expect(shared.getByRole('alert')).toHaveCount(0);
    expect(reads).toBe(2);
    await page.keyboard.press('Escape');
    await expect(person).toBeFocused();
  });
  test('shows only my level for my own music without an extra profile read',async({page,context})=>{
    await music(context,'alice');
    await page.goto('/beta/activities/listen');
    const person=page.locator('#participants .beta-participant-row').filter({has:page.locator('.participant-name small',{hasText:'我'})}).getByRole('button',{name:/^查看 .+ 的成分$/});
    await expect(person).toBeVisible();
    let reads=0;
    await page.route('**/api/v2/me/music',async route=>{reads++;await route.continue();});
    await person.click();
    const dialog=page.getByRole('dialog',{name:'音樂成分'});
    await expect(dialog).toContainText('Aimer');
    await expect(dialog).toContainText('我：本命');
    await expect(dialog).not.toContainText('對方：');
    await expect(dialog.locator('.shared-picks')).toHaveCount(0);
    expect(reads).toBe(0);
  });
});
