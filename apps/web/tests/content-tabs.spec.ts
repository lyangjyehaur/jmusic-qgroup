import { test, expect } from './fixtures';
import type { Locator } from '@playwright/test';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;

async function expectPanel(list: Locator) {
  for (const tab of await list.getByRole('tab').all()) {
    const target = await tab.getAttribute('aria-controls');
    expect(target).toBeTruthy();
    const panel = list.page().locator(`[id=${JSON.stringify(target)}]`);
    await expect(panel).toHaveCount(1);
    await expect(panel).toHaveAttribute('role', 'tabpanel');
    await expect(panel).toHaveAttribute('aria-labelledby', (await tab.getAttribute('id'))!);
    if (await tab.getAttribute('aria-selected') === 'true') {
      await expect(panel).toBeVisible();
      await expect(panel).not.toBeEmpty();
    } else await expect(panel).toBeHidden();
  }
}

test('content tabs associate real panels and support manual keyboard activation', async ({ page, context }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  await page.goto('/me?tab=settings');
  const list = page.getByRole('tablist', { name: '我的功能', exact: true });
  await expect(list.getByRole('tab', { name: '設定', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expectPanel(list);
  const settings = list.getByRole('tab', { name: '設定', exact: true });
  await settings.focus(); await settings.press('Home');
  const overview = list.getByRole('tab', { name: '總覽', exact: true });
  await expect(overview).toBeFocused();
  await expect(settings).toHaveAttribute('aria-selected', 'true');
  await overview.press('Space');
  await expect(overview).toHaveAttribute('aria-selected', 'true');
  await expectPanel(list);
  await overview.press('ArrowRight');
  const drafts = list.getByRole('tab', { name: '活動草稿', exact: true });
  await expect(drafts).toBeFocused(); await drafts.press('Enter');
  await expectPanel(list); await expect(page).toHaveURL(/tab=drafts/);
  await drafts.press('End'); await expect(settings).toBeFocused();
  await settings.press('ArrowLeft'); await expect(drafts).toBeFocused();
});

test('page navigation exposes real links and keeps filters and browser history', async ({ page, context }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  const activityGeometry = () => page.locator('.activities-page').evaluate(el => {
    const header = el.querySelector('.app-page-header')!, title = header.querySelector('.page-heading')!.getBoundingClientRect(), actions = header.querySelector('.page-header-actions')!.getBoundingClientRect();
    return { padding: getComputedStyle(el).padding, header: header.getBoundingClientRect().toJSON(), title: title.toJSON(), actions: actions.toJSON() };
  });
  await page.goto('/'); await expect(page.getByRole('button', { name: '發起活動', exact: true })).toBeVisible();
  const home = await activityGeometry();
  expect(home.actions.x).toBeGreaterThanOrEqual(home.title.right); expect(home.actions.y).toBeLessThan(home.title.bottom);
  await page.getByRole('navigation', { name: '手機主要導覽', exact: true }).getByRole('link', { name: '活動', exact: true }).click();
  await expect(page).toHaveURL(origin + '/activities'); await expect(page.getByRole('button', { name: '發起活動', exact: true })).toBeVisible();
  expect(await activityGeometry()).toEqual(home);
  await page.goto('/activities'); await expect(page.getByRole('button', { name: '發起活動', exact: true })).toBeVisible();
  expect(await activityGeometry()).toEqual(home);
  await page.goto('/activities?q=fixture&status=open&page=2');
  const navigation = page.getByRole('navigation', { name: '活動篩選', exact: true });
  await expect(navigation.getByRole('tab')).toHaveCount(0);
  const mine = navigation.getByRole('link', { name: '我的活動', exact: true });
  await expect(mine).toHaveAttribute('href', '/me/activities?q=fixture');
  const newPage = context.waitForEvent('page');
  await mine.click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
  const opened = await newPage;
  await expect(opened).toHaveURL(origin + '/me/activities?q=fixture');
  await expect(page).toHaveURL(origin + '/activities?q=fixture&status=open&page=2');
  await opened.close();
  await mine.click(); await expect(mine).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(origin + '/me/activities?q=fixture');
  await page.goBack(); await expect(page).toHaveURL(origin + '/activities?q=fixture&status=open&page=2');
  await expect(navigation.getByRole('link', { name: '近期活動', exact: true })).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/activities/participation?period=all&category=all');
  const recent = navigation.getByRole('link', { name: '近期活動', exact: true });
  await expect(recent).toHaveAttribute('href', '/activities');
  await recent.click(); await expect(page).toHaveURL(origin + '/activities');
  await page.goto('/time-polls?page=2');
  await expect(navigation.getByRole('link', { name: '我的活動', exact: true })).toHaveAttribute('href', '/me/activities');
});
