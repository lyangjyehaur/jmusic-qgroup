import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
test.use({ pollExamples: true });

for (const width of [320, 639, 640, 641, 767, 768, 769, 1099, 1100, 1101, 1440]) {
  test(`shared boundaries retain forms, settings and polling controls at ${width}px`, async ({ page, context }) => {
    await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
    await page.setViewportSize({ width, height: 932 });
    await page.route('**/api/v2/anime/search?*', route => route.fulfill({ json: { available: true, entries: [], message: '' } }));
    let writes = 0;
    page.on('request', r => { if (!['GET', 'HEAD', 'OPTIONS'].includes(r.method())) writes++; });
    for (const [path, selector] of [['/me?tab=settings', '.me-section'], ['/time-polls/new', '.poll-create-form'], ['/anime/new', '.anime-form-grid'], ['/activities/new', '.form-grid']] as const) {
      await page.goto(path); if (path === '/anime/new') { await page.getByRole('searchbox', { name: '番劇名稱', exact: true }).fill('邊界測試'); await page.getByRole('button', { name: '搜尋', exact: true }).click(); await page.getByRole('button', { name: '手動新增', exact: true }).click(); } await expect(page.locator(selector).first()).toBeVisible();
      const fonts: string[] = [], padding: number[] = [];
      for (const density of ['comfortable', 'default', 'compact'] as const) {
        await page.evaluate(value => {
          const key = 'qgroup:appearance:v1', newValue = JSON.stringify(value);
          localStorage.setItem(key, newValue); window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
        }, { theme: width % 2 ? 'dark' : 'light', density, preset: 'pink', wallpapers: false });
        await expect(page.locator('html')).toHaveAttribute('data-density', density);
        fonts.push(await page.getByRole('heading', { level: 1 }).first().evaluate(el => getComputedStyle(el).fontSize));
        padding.push(await page.locator(selector).first().evaluate(el => parseFloat(getComputedStyle(el).paddingTop)));
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + ':' + density).toBe(true);
        for (const field of await page.locator('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([aria-hidden=true]),textarea:not([aria-hidden=true])').filter({ visible: true }).all()) {
          const box = (await field.boundingBox())!;
          expect(box.x, path).toBeGreaterThanOrEqual(0); expect(box.x + box.width, path).toBeLessThanOrEqual(width + 1);
          if (width <= 768) expect(await field.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
        }
      }
      expect(new Set(fonts).size).toBe(1); expect(padding[2]!).toBeLessThanOrEqual(padding[0]!);
    }
    expect(writes).toBe(0);
  });
}
