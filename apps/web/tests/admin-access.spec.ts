import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test('queries blocked accounts after management changes and never presents disabled admission as a grant', async ({ page, context }) => {
  await context.addCookies([{name:'kanban_session',value:'fixture-registration-admin',url:origin}]);
  await page.goto('/admin');await page.getByRole('link',{name:'准入名單',exact:true}).click();
  await expect(page.getByRole('tab',{name:'已放行',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.getByText('群組准入尚未啟用，無法查詢已放行名單。',{exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'已拉黑',exact:true}).click();await expect(page.getByText('沒有符合條件的帳號。',{exact:true})).toBeVisible();
  await page.goto('/admin/users/bob');await page.getByRole('checkbox',{name:'確認拉黑此帳號',exact:true}).check();await page.getByRole('button',{name:'拉黑帳號',exact:true}).click();
  await expect(page.getByRole('button',{name:'解除拉黑',exact:true})).toBeVisible();
  await page.goto('/admin/access?access=blocked&marker=kept');await expect(page.getByRole('link',{name:'小白',exact:true})).toBeVisible();
  await expect(page.getByRole('columnheader',{name:'拉黑時間',exact:true})).toBeVisible();
  await page.getByLabel('搜尋使用者',{exact:true}).fill('無符合帳號');await page.getByRole('button',{name:'搜尋',exact:true}).click();
  await expect(page.getByText('沒有符合條件的帳號。',{exact:true})).toBeVisible();expect(new URL(page.url()).searchParams.get('marker')).toBe('kept');
  await page.getByLabel('搜尋使用者',{exact:true}).fill('小白');await page.getByRole('button',{name:'搜尋',exact:true}).click();await expect(page.getByRole('link',{name:'小白',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'管理',exact:true}).click();await page.getByRole('checkbox',{name:'確認解除拉黑此帳號',exact:true}).check();await page.getByRole('button',{name:'解除拉黑',exact:true}).click();
  await expect(page.getByRole('button',{name:'拉黑帳號',exact:true})).toBeVisible();
  await page.goto('/admin/access?access=blocked');await page.getByRole('button',{name:'重新整理名單',exact:true}).click();await expect(page.getByText('沒有符合條件的帳號。',{exact:true})).toBeVisible();
});
