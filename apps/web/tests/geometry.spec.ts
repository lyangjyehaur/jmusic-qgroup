import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test.use({ rosterExamples: true, musicMatches: true });

for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) test(`shared row, form and portal geometry in ${theme} at ${width}px`, async ({ page, context }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  const viewer = await (await context.request.get('/api/v2/session')).json();
  const seeded = await context.request.post('/api/v2/me/songs', { headers: { origin, 'x-account-scope': viewer.scope, 'x-csrf-token': viewer.csrf, 'idempotency-key': crypto.randomUUID() }, data: { command: 'add', revision: 0, song: { title: '幾何測試歌曲', artist: '歌手' }, level: 'yes' } });
  expect(seeded.ok()).toBe(true);
  let writes = 0; page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes++; });
  await page.setViewportSize({ width, height: 932 });
  async function density(value: 'comfortable' | 'default' | 'compact') {
    await page.evaluate(value => { const key = 'qgroup:appearance:v1', newValue = JSON.stringify(value); localStorage.setItem(key, newValue); window.dispatchEvent(new StorageEvent('storage', { key, newValue })); }, { theme, density: value, preset: 'pink', wallpapers: false });
    await expect(page.locator('html')).toHaveAttribute('data-density', value); await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  }
  for (const [path, selector] of [['/activities', '.activity-row'], ['/music', '.term-row'], ['/people', '.person-card.match-card'], ['/activities/listen?view=members', '#participants .participant-row'], ['/me/songs', '.personal-song-list > li']]) {
    await page.goto(path!); const row = page.locator(selector!).first(); await expect(row).toBeVisible();
    const heights = [], fonts = [], controls = [];
    for (const value of ['comfortable', 'default', 'compact'] as const) {
      await density(value);
      const padding = path === '/activities' ? value === 'compact' ? '12px' : width <= 768 ? '16px' : value === 'default' ? '16px' : '20px' : path === '/people' ? value === 'compact' ? width <= 768 ? '12px' : '16px' : width <= 768 ? '16px' : value === 'default' ? '16px' : '20px' : value === 'compact' ? '8px' : '12px';
      await expect(row).toHaveCSS('padding-top', padding); await expect(row).toHaveCSS('padding-bottom', padding);
      heights.push((await row.boundingBox())!.height); fonts.push(await row.evaluate(el => getComputedStyle(el).fontSize));
      controls.push(await row.locator('button').evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().height)));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (path === '/activities' || path === '/people') await expect(row).toHaveCSS('border-radius', '14px 18px 15px 12px');
      if (path === '/music') for (const button of await row.locator(':scope > .button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(heights[1]!).toBeLessThanOrEqual(heights[0]!); expect(heights[2]!).toBeLessThan(heights[0]!); expect(fonts[1]).toBe(fonts[0]); expect(fonts[2]).toBe(fonts[0]); expect(controls[1]).toEqual(controls[0]); expect(controls[2]).toEqual(controls[0]);
  }
  await page.goto('/activities/new'); const form = page.locator('.form-grid').first();
  for (const value of ['comfortable', 'default', 'compact'] as const) {
    await density(value); await expect(form).toHaveCSS('row-gap', value === 'compact' ? '12px' : '16px');
    const field = form.locator('input:not([type=hidden])').first(); await expect(field).toHaveCSS('border-radius', '8px 11px 9px 7px');
    if (width <= 600) expect(await field.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  }
  const select = page.getByRole('combobox', { name: '活動類型', exact: true }); await select.click(); const popup = page.locator('.yj-select-popup'); await expect(popup).toBeVisible(); await expect(popup).toHaveCSS('border-radius', '14px 18px 15px 12px');
  await page.keyboard.press('Escape'); await expect(select).toBeFocused();
  await page.goto('/me/songs'); await page.getByRole('button', { name: '新增歌曲', exact: true }).click(); const dialog = page.getByRole('dialog'); await expect(dialog).toHaveCSS('border-radius', width <= 768 ? '0px' : '18px 22px 19px 15px');
  await expect(dialog.locator('input').first()).toHaveCSS('border-radius', '8px 11px 9px 7px');
  await page.getByRole('button', { name: '關閉歌曲編輯', exact: true }).click(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(writes).toBe(0);
});
