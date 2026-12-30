import { test,expect } from './fixtures';
import type { BrowserContext,Page } from '@playwright/test';

async function member(context:BrowserContext){
  const url='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082);
  await context.addCookies([{url,name:'kanban_session',value:'fixture-alice',httpOnly:true,sameSite:'Lax'}]);
}
async function fits(page:Page){
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
}
test.beforeEach(async({page})=>{await page.setViewportSize({width:320,height:680});});

test.describe('Music discovery',()=>{
  test.use({musicTrend:true});
  test('rank is public and the live page returns to the selected section',async({page,context})=>{
    await page.goto('/beta/interests/music');
    await page.getByRole('navigation',{name:'音樂功能'}).getByText('排行').click();
    await page.getByRole('button',{name:'近期漲幅'}).click();
    await expect(page.getByRole('heading',{name:'選用漲幅'})).toBeVisible();
    await expect(page.locator('.community .discovery-row').first()).toHaveAttribute('href',/^\/beta\/interests\/music\//);
    await fits(page);
    await member(context);
    await page.reload();
    await page.getByRole('navigation',{name:'音樂功能'}).getByText('直播').click();
    await page.getByRole('button',{name:'返回',exact:true}).click();
    await expect(page).toHaveURL('/beta/interests/music?section=rank&rank=growth');
  });
});

test.describe('Community posts',()=>{
  test.use({musicShouts:true});
  test('member can compose, revisit the draft and post from Beta',async({page,context})=>{
    await member(context);
    await page.goto('/beta/interests/music?section=community');
    const editor=page.locator('.shout-editor');
    await editor.locator('summary').click();
    await editor.getByRole('textbox').fill('同場找人合唱');
    await expect(editor).toContainText('6 / 140');
    await fits(page);
    await page.getByRole('button',{name:'歷史',exact:true}).click();
    await page.getByRole('button',{name:'保留原稿並離開'}).click();
    await expect(page.getByRole('region',{name:'歷史找搭子名單'})).toBeVisible();
    await page.getByRole('button',{name:'找搭子',exact:true}).click();
    await editor.locator('summary').click();
    await expect(editor.getByRole('textbox')).toHaveValue('同場找人合唱');
    await page.getByRole('button',{name:'恢復本機原稿',exact:true}).click();
    await editor.getByRole('button',{name:'發布找搭子'}).click();
    await expect(page.getByRole('region',{name:'目前找搭子名單'})).toContainText('同場找人合唱');
  });
});

test.describe('Music circles',()=>{
  test.use({musicCircles:true});
  test('open a circle, adjust its threshold and inspect a member',async({page,context})=>{
    await member(context);
    await page.goto('/beta/interests/music?section=community&tab=circles');
    await page.getByRole('combobox',{name:'圈子連結門檻'}).click();
    await page.getByRole('option',{name:'重合 20%'}).click();
    await expect(page).toHaveURL(/minLink=20/);
    await expect(page.locator('.circle-members a').first()).toHaveAttribute('href',/^\/beta\/people\//);
    await fits(page);
  });
});
