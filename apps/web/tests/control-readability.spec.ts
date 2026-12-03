import { test, expect } from './fixtures';
import type { Locator } from '@playwright/test';

const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;

// Measure resolved, painted colors rather than the chosen token names. This
// catches weaker component overrides as well as palette regressions.
async function contrast(control: Locator, property: 'borderTopColor' | 'color' | 'outlineColor') {
  return control.evaluate((el, property) => {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    };
    let background = [255, 255, 255];
    const ancestors: Element[] = [];
    // Borders and outward outlines are identified against the surrounding
    // surface; inset outlines and text are painted over the control itself.
    const outside = property === 'borderTopColor' || property === 'outlineColor' && parseFloat(getComputedStyle(el).outlineOffset) >= 0;
    for (let node: Element | null = outside ? el.parentElement : el; node; node = node.parentElement) ancestors.unshift(node);
    for (const node of ancestors) {
      const color = rgba(getComputedStyle(node).backgroundColor), alpha = color[3]! / 255;
      background = background.map((v, i) => color[i]! * alpha + v * (1 - alpha));
    }
    const foreground = rgba(getComputedStyle(el)[property]), alpha = foreground[3]! / 255;
    const painted = background.map((v, i) => foreground[i]! * alpha + v * (1 - alpha));
    const luminance = (color: number[]) => color.reduce((sum, value, i) => {
      const channel = value / 255;
      return sum + (channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i]!;
    }, 0);
    const a = luminance(painted), b = luminance(background);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  }, property);
}

async function keyboardFocus(control: Locator, visible = control, inset = false) {
  await control.focus(); await control.page().keyboard.press('Tab'); await control.page().keyboard.press('Shift+Tab');
  await expect(control).toBeFocused();
  await expect(visible).toHaveCSS('outline-style', 'solid');
  await expect(visible).toHaveCSS('outline-width', '2px');
  await expect(visible).toHaveCSS('outline-offset', inset ? '-3px' : '3px');
  expect(await contrast(visible, 'outlineColor')).toBeGreaterThanOrEqual(3);
  return visible.evaluate(el => getComputedStyle(el).outlineColor);
}

for (const theme of ['light', 'dark']) for (const preset of ['pink', 'gunju', 'blue', 'yellow']) {
  test(`controls and metadata remain distinguishable in ${theme} ${preset}`, async ({ page, context }) => {
    await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
    await page.addInitScript(({ theme, preset }) => localStorage.setItem('qgroup:appearance:v1', JSON.stringify({ theme, preset, density: 'comfortable', wallpapers: false })), { theme, preset });
    await page.setViewportSize({ width: 390, height: 932 });
    await page.goto('/activities');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.locator('html')).toHaveAttribute('data-preset', preset);
    const search = page.locator('.list-toolbar input[type=search]');
    const select = page.locator('.list-toolbar').getByRole('combobox');
    for (const control of [search, select]) {
      await expect(control).toBeEnabled();
      expect(await contrast(control, 'borderTopColor')).toBeGreaterThanOrEqual(3);
    }
    const ring = await keyboardFocus(search);
    expect(await keyboardFocus(select)).toBe(ring);
    const navigation = page.locator('.tab-navigation .tab').first();
    expect(await keyboardFocus(navigation, navigation, true)).toBe(ring);
    const metadata = page.locator('.activity-meta').first();
    await expect(metadata).toHaveCSS('font-size', '14px');
    expect(await contrast(metadata, 'color')).toBeGreaterThanOrEqual(4.5);

    // A trailing clear action makes the wrapper own the search outline.
    await search.fill('listen');
    const wrapper = page.locator('.list-toolbar .yj-search-wrap');
    expect(await keyboardFocus(search, wrapper)).toBe(ring);
    await expect(search).toHaveCSS('outline-style', 'none');
    expect(await keyboardFocus(page.getByRole('button', { name: '清除搜尋', exact: true }))).toBe(ring);

    await page.goto('/me/appearance');
    const options = page.locator('.appearance-option');
    await expect(options.first()).toBeVisible();
    for (const option of await options.all()) {
      expect(await contrast(option, 'borderTopColor')).toBeGreaterThanOrEqual(3);
      expect(await contrast(option, 'color')).toBeGreaterThanOrEqual(4.5);
    }
    const radio = page.locator('.appearance-option input:checked').first();
    expect(await keyboardFocus(radio, radio.locator('..'))).toBe(ring);
    const toggle = page.getByRole('switch').first();
    expect(await contrast(toggle, 'borderTopColor')).toBeGreaterThanOrEqual(3);
    expect(await keyboardFocus(toggle)).toBe(ring);
    await expect(page.locator('.appearance-help')).toHaveCSS('font-size', '14px');
    expect(await contrast(page.locator('.appearance-help'), 'color')).toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 932 });
    const sidebar = page.locator('.sidebar .nav-item:not(.active)').first();
    await expect(sidebar).toBeVisible();
    expect(await contrast(sidebar, 'color')).toBeGreaterThanOrEqual(4.5);
  });
}

test('fields retain validation borders and keyboard focus reaches portals and clipped lists', async ({ page, context }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  const viewer = await (await context.request.get('/api/v2/session')).json();
  const response = await context.request.put('/api/v2/me/music', {
    headers: { Origin: origin, 'X-Account-Scope': viewer.scope, 'X-CSRF-Token': viewer.csrf, 'Idempotency-Key': crypto.randomUUID() },
    data: { profileId: null, musicEpoch: 0, revision: 0, selections: [{ entryId: 'sub-0', level: 4 }] },
  });
  expect(response.ok()).toBe(true);
  await page.goto('/me/music/details');
  const input = page.getByLabel('成分稱呼', { exact: true }), textarea = page.getByLabel('私人留言', { exact: true });
  const select = page.getByRole('combobox', { name: '性別', exact: true });
  await expect(input).toBeEnabled();
  for (const field of [input, textarea, select]) expect(await contrast(field, 'borderTopColor')).toBeGreaterThanOrEqual(3);
  const ring = await keyboardFocus(input);
  expect(await keyboardFocus(textarea)).toBe(ring);
  await select.press('ArrowDown');
  const option = page.getByRole('option').first();
  await option.press('Home'); await expect(option).toBeFocused();
  await expect(option).toHaveCSS('outline-color', ring);
  await expect(option).toHaveCSS('outline-offset', '-3px');
  expect(await contrast(option, 'outlineColor')).toBeGreaterThanOrEqual(3);
  await option.press('Escape'); await expect(select).toBeFocused();
  await select.press('ArrowDown'); await page.getByRole('option', { name: '女', exact: true }).click();
  const checkbox = page.getByRole('checkbox', { name: '在成分卡公開性別', exact: true });
  await expect(checkbox).toBeEnabled();
  expect(await contrast(checkbox, 'borderTopColor')).toBeGreaterThanOrEqual(3);
  expect(await keyboardFocus(checkbox)).toBe(ring);

  // Styling an invalid field must preserve its error border. No write occurs.
  const normal = await input.evaluate(el => getComputedStyle(el).borderTopColor);
  await input.evaluate(el => el.setAttribute('aria-invalid', 'true'));
  expect(await keyboardFocus(input)).toBe(ring);
  expect(await input.evaluate(el => getComputedStyle(el).borderTopColor)).not.toBe(normal);
  expect(await contrast(input, 'borderTopColor')).toBeGreaterThanOrEqual(3);

  await page.goto('/me?tab=settings');
  const tab = page.getByRole('tab', { name: '設定', exact: true });
  expect(await keyboardFocus(tab, tab, true)).toBe(ring);
  await page.goto('/me/privacy');
  const radio = page.getByRole('radio', { name: '只刪除成分', exact: true });
  expect(await contrast(radio, 'borderTopColor')).toBeGreaterThanOrEqual(3);
  expect(await keyboardFocus(radio)).toBe(ring);
  await page.goto('/guide');
  const disclosure = page.locator('.disclosure-trigger').first();
  expect(await keyboardFocus(disclosure, disclosure, true)).toBe(ring);
  await page.emulateMedia({ forcedColors: 'active' });
  await keyboardFocus(disclosure, disclosure, true);
  await expect(disclosure).toHaveCSS('outline-style', 'solid');
});

test.describe('card keyboard focus', () => {
  test.use({ pollExamples: true });
  test('complete activity and poll rows retain one visible keyboard outline', async ({ page, context }) => {
    await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
    await page.goto('/activities');
    const activity = page.locator('.activity-card-link').first();
    const ring = await keyboardFocus(activity, activity.locator('xpath=ancestor::article'));
    await expect(activity).toHaveCSS('outline-style', 'none');
    await page.goto('/time-polls');
    const poll = page.locator('.poll-card-link').first();
    await poll.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
    await expect(poll).toBeFocused(); await expect(poll).toHaveCSS('outline-style', 'none');
    expect(await poll.evaluate(el => getComputedStyle(el, '::after').outlineColor)).toBe(ring);
    expect(await poll.evaluate(el => getComputedStyle(el, '::after').outlineWidth)).toBe('2px');
  });
});
