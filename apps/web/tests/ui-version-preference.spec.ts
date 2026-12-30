import { test, expect } from './fixtures';
const key = 'qgroup:ui-version:v1';

test('explicit opt-in survives fresh visits and new tabs; manual legacy cancels', async ({page,context}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/beta\/activities$/);
  await page.getByRole('link',{name:'舊版',exact:true}).click();
  await expect(page).toHaveURL('/activities');
  await page.getByRole('link', {name:'體驗新版',exact:true}).click();
  await expect(page).toHaveURL(/\/beta\/activities$/);
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe('beta');
  const next = await context.newPage();
  await next.goto('/');
  await expect(next).toHaveURL(/\/beta\/activities$/);
  await expect(next.locator('.beta-header')).toBeVisible();
  await next.getByRole('link', {name:'舊版',exact:true}).click();
  await expect(next).toHaveURL(/\/activities$/);
  expect(await next.evaluate(key=>localStorage.getItem(key),key)).toBe('legacy');
  await page.goto('/');
  await expect(page.getByRole('link',{name:'體驗新版',exact:true})).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('opening Beta directly leaves the default choice unchanged', async ({page}) => {
  await page.goto('/beta/activities');
  await expect(page.locator('.beta-header')).toBeVisible();
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
  await page.goto('/activities');
  await expect(page).toHaveURL('/beta/activities');
});

test('remembered choice preserves filters and leaves legacy operations usable', async ({page}) => {
  await page.addInitScript(key=>localStorage.setItem(key,'beta'),key);
  await page.goto('/activities?period=history&q=hello&status=ended');
  await expect(page).toHaveURL(/\/beta\/activities\?q=hello&status=ended&tab=past$/);
  await expect(page.locator('.beta-header')).toBeVisible();
  await page.goto('/activities?task=rooms');
  await expect(page.getByRole('heading',{name:'選擇活動分析成分',exact:true})).toBeVisible();
  await expect(page).toHaveURL(/\/activities\?task=rooms$/);
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe('beta');
});

test('storage denied still allows switching and returning', async ({page}) => {
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('denied','SecurityError');}}));
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/activities');
  await expect(page).toHaveURL('/beta/activities');
  await expect(page.locator('.beta-header')).toBeVisible();
  await page.getByRole('link',{name:'舊版',exact:true}).click();
  await expect(page.getByRole('link',{name:'體驗新版',exact:true})).toBeVisible();
  expect(errors).toEqual([]);
});

test('replacement redirect does not trap browser Back', async ({page}) => {
  await page.addInitScript(key=>localStorage.setItem(key,'beta'),key);
  await page.goto('/guide');
  await expect(page.getByRole('heading',{name:'使用說明',exact:true})).toBeVisible();
  await page.goto('/activities');
  await expect(page.locator('.beta-header')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/guide$/);
});
