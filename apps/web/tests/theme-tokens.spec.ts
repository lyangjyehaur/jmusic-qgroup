import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
const palettes = [
  ['light', 'pink', '#faf4f6', '#8c4766', '#ffc3d9'], ['light', 'gunju', '#f3f5f0', '#355441', '#cfe1cd'],
  ['light', 'blue', '#f2f6fa', '#41657d', '#d7eaf5'], ['light', 'yellow', '#faf7ef', '#806329', '#f8e5a7'],
  ['dark', 'pink', '#272126', '#efb4d0', '#614452'], ['dark', 'gunju', '#212723', '#b4d5b0', '#415944'],
  ['dark', 'blue', '#20262c', '#b1d5ef', '#3d5568'], ['dark', 'yellow', '#29251f', '#ead391', '#605537'],
] as const;
for (const width of [320, 1440]) test(`palette changes reach nested pages, native fields and retained dialogs at ${width}px`, async ({ page, context }) => {
  await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin }]);
  await page.setViewportSize({ width, height: 932 });
  await page.goto('/activities/listen');
  await page.getByRole('link', { name: '分享活動', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '分享活動', exact: true }); await expect(dialog).toBeVisible();
  const field = dialog.getByRole('textbox').first(); await expect(field).toBeVisible();
  const text = await field.inputValue(), writes: string[] = [], errors: string[] = [];
  page.on('request', request => { if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  for (const [theme, preset, background, accent, button] of palettes) {
    // Exercise the existing cross-tab preference handler while a dialog stays mounted.
    await page.evaluate(({ theme, preset }) => {
      const key = 'qgroup:appearance:v1', value = JSON.stringify({ theme, preset, density: 'comfortable', wallpapers: false });
      localStorage.setItem(key, value); window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
    }, { theme, preset });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme); await expect(page.locator('html')).toHaveAttribute('data-preset', preset);
    const resolved = await page.evaluate(() => {
      const root = document.documentElement, style = getComputedStyle(root);
      function color(element: Element, name: string) { const probe = document.createElement('i'); probe.style.color = 'var(' + name + ')'; element.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; }
      const aliases = { '--bg': '--app-bg', '--paper': '--app-surface', '--ink': '--app-ink', '--muted': '--app-muted', '--moss': '--app-accent', '--moss-soft': '--app-soft', '--line-soft': '--app-line-soft', '--red': '--app-error', '--blue': '--app-blue' };
      return {
        background: style.getPropertyValue('--app-bg').trim(), accent: style.getPropertyValue('--app-accent').trim(), button: style.getPropertyValue('--app-button').trim(), error: style.getPropertyValue('--app-error').trim(), colorScheme: style.colorScheme,
        ink: color(root, '--app-ink'), surface: color(root, '--app-surface'), readonlyField: color(root, '--app-bg'),
        aliasesAgree: [...document.querySelectorAll('.kimi, .kimi-shell')].every(el => Object.entries(aliases).every(([alias, token]) => color(el, alias) === color(root, token))),
      };
    });
    expect(resolved).toMatchObject({ background, accent, button, error: theme === 'dark' ? '#ffb0bd' : '#a33e4f', colorScheme: theme, aliasesAgree: true });
    // Yahha's readonly textarea uses neutral-surface, mapped to app-bg;
    // editable fields use app-field and are checked separately on the contact page.
    await expect(dialog).toHaveCSS('background-color', resolved.surface); await expect(field).toHaveCSS('color', resolved.ink); await expect(field).toHaveCSS('background-color', resolved.readonlyField);
    await expect(field).toHaveValue(text); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await dialog.getByRole('button', { name: '返回活動', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('週末一起聽日系音樂');
  await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); await expect(page.locator('html')).toHaveAttribute('data-preset', 'yellow');
  expect(writes).toEqual([]); expect(errors).toEqual([]);
});
