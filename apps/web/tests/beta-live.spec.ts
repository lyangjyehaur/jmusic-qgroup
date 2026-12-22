import { test, expect } from './fixtures';
import type { BrowserContext } from '@playwright/test';
const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
async function login(context:BrowserContext,account:string){await context.addCookies([{name:'kanban_session',value:'fixture-'+account,url:origin}]);}
test.use({liveRooms:true});

test('members see current live covers and links, with a secondary entry and mobile layout',async({page,context})=>{
  await login(context,'alice');await page.setViewportSize({width:360,height:760});await page.goto('/beta/live');
  await expect(page.getByRole('heading',{name:'直播',exact:true})).toBeVisible();const card=page.locator('.live-card');await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute('href','https://live.bilibili.com/5440');await expect(card.getByRole('heading',{name:'週末音樂直播'})).toBeVisible();await expect(card.locator('img')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(page.getByRole('link',{name:'管理直播間'})).toHaveCount(0);
  await expect(page.getByRole('navigation',{name:'主導航'})).toHaveCount(0);
  await page.getByRole('button',{name:'活動列表',exact:true}).click();await expect(page).toHaveURL(/\/beta\/activities$/);
  await expect(page.getByRole('navigation',{name:'主導航'})).toHaveCount(0);
  const entry=page.getByRole('link',{name:'直播',exact:true});await expect(entry).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await entry.click();await expect(page).toHaveURL(/\/beta\/live$/);
});

test('administrators add canonical rooms and safely retry a lost response, then disable and remove them',async({page,context})=>{
  await login(context,'registration-admin');await page.setViewportSize({width:390,height:844});await page.goto('/beta/admin/live-rooms');await expect(page.getByRole('heading',{name:'直播間監控'})).toBeVisible();
  let dropped=false;await page.route('**/api/v2/admin/live-rooms',async route=>{if(route.request().method()==='POST'&&!dropped){dropped=true;await route.fetch();await route.abort('failed');}else await route.continue();});
  await page.getByLabel('直播間 ID 或網址').fill('200');await page.getByRole('button',{name:'加入監控'}).click();await expect(page.getByRole('button',{name:'重試原操作'})).toBeVisible();
  await page.reload();await expect(page.getByRole('button',{name:'重試原操作'})).toBeVisible();await page.getByRole('button',{name:'重試原操作'}).click();await expect(page.getByRole('button',{name:'重試原操作'})).toHaveCount(0);
  await expect(page.locator('.live-admin-room')).toHaveCount(2);const room=page.locator('.live-admin-room').filter({has:page.locator('a[href="https://live.bilibili.com/200"]')});
  await expect(room.getByRole('switch',{name:'啟用監控'})).toHaveCount(0);
  await room.getByRole('button',{name:'設定 200'}).click();
  await room.getByRole('switch',{name:'啟用監控'}).click();await room.getByLabel('排序 200',{exact:true}).fill('1');await room.getByRole('button',{name:'儲存',exact:true}).click();await expect(room.getByText('狀態未知 · 已停用',{exact:true})).toBeVisible();
  let deleteDropped=false;await page.route('**/api/v2/admin/live-rooms/200/delete',async route=>{if(!deleteDropped){deleteDropped=true;await route.fetch();await route.abort('failed');}else await route.continue();});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await room.getByRole('button',{name:'移除',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('button',{name:'確認移除'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('button',{name:'重試原操作'})).toBeVisible();await page.getByRole('button',{name:'重試原操作'}).click();await expect(page.getByRole('button',{name:'重試原操作'})).toHaveCount(0);await expect(page.locator('.live-admin-room')).toHaveCount(1);
});

test('administrators enable live notifications with safe recovery after a lost response',async({page,context})=>{
  await login(context,'registration-admin');await page.setViewportSize({width:390,height:844});await page.goto('/beta/admin/live-rooms');
  const toggle=page.getByLabel('開播時通知群組');await expect(toggle).not.toBeChecked();
  let dropped=false;await page.route('**/api/v2/admin/live-notifications',async route=>{if(route.request().method()==='POST'&&!dropped){dropped=true;await route.fetch();await route.abort('failed');}else await route.continue();});
  await toggle.click();await expect(page.getByRole('button',{name:'重試原操作'})).toBeVisible();await page.reload();
  await expect(page.getByRole('button',{name:'重試原操作'})).toBeVisible();await page.getByRole('button',{name:'重試原操作'}).click();
  await expect(page.getByRole('button',{name:'重試原操作'})).toHaveCount(0);await expect(toggle).toBeChecked();
  await toggle.click();await expect(toggle).not.toBeChecked();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('failed covers keep usable links and unknown rooms are omitted with a clear status',async({page,context})=>{
  await login(context,'alice');await page.route('**/api/v2/live/*/cover',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'LIVE_COVER_UNAVAILABLE',message:'直播封面暫時無法取得'})}));await page.goto('/beta/live');
  await expect(page.locator('.live-card')).toHaveCount(1);await expect(page.locator('.live-card img')).toHaveCount(0);await expect(page.locator('.live-card')).toHaveAttribute('href','https://live.bilibili.com/5440');
  await page.route('**/api/v2/live',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({items:[],unavailable:1,monitoring:true})}));await page.getByRole('button',{name:'更新直播列表'}).click();await expect(page.locator('.live-card')).toHaveCount(0);await expect(page.getByText('1 個直播間狀態暫時無法確認。')).toBeVisible();
});

test('live returns to the filtered list and management restores the originating view',async({page,context})=>{
  await login(context,'registration-admin');await page.setViewportSize({width:320,height:640});
  await page.goto('/beta/activities?tab=hosted');
  const entry=page.getByRole('link',{name:'直播',exact:true});await entry.click();
  await page.getByRole('link',{name:'管理直播間'}).click();
  await page.getByRole('button',{name:'設定 5440'}).click();
  const toggle=page.getByRole('switch',{name:'啟用監控'});
  await toggle.click();await page.getByRole('button',{name:'設定 5440'}).click();
  await page.getByRole('button',{name:'設定 5440'}).click();await expect(toggle).not.toBeChecked();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'查看直播'}).click();await expect(page).toHaveURL('/beta/live');
  await page.getByRole('button',{name:'活動列表'}).click();await expect(page).toHaveURL('/beta/activities?tab=hosted');
  await expect(entry).toBeFocused();
});

test('four visible rooms share the two available cover slots',async({page,context})=>{
  await login(context,'alice');
  await page.setViewportSize({width:1280,height:1100});
  await page.route('**/api/v2/live',async route=>{
    const response=await route.fetch(),data=await response.json();
    const room=data.items[0];
    await route.fulfill({response,json:{...data,items:[1,2,3,4].map(roomId=>({...room,roomId}))}});
  });
  let active=0,peak=0;
  await page.route('**/api/v2/live/*/cover',async route=>{
    peak=Math.max(peak,++active);
    try{
      const response=await route.fetch({url:origin+'/api/v2/live/5440/cover'});
      await route.fulfill({response});
    }finally{active--;}
  });
  await page.goto('/beta/live');
  await expect(page.locator('.live-card img')).toHaveCount(4);
  expect(peak).toBeLessThanOrEqual(2);
});
