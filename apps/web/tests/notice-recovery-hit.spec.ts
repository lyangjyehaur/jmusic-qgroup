import { test, expect } from './fixtures';
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;
for (const width of [320, 390, 1440]) for (const tone of ['info', 'error']) {
  test(`persistent ${tone} text passes clicks to recovery controls at ${width}px`, async ({ page, context }) => {
    await context.addCookies([{ name: 'kanban_session', value: 'fixture-alice', url: origin, httpOnly: true, sameSite: 'Lax' }]);
    await page.setViewportSize({ width, height: 900 }); await page.goto('/me/profile'); await page.clock.install();
    if (tone === 'error') await page.route('**/api/v2/me/profile', route => route.request().method() === 'PUT'
      ? route.fulfill({ status: 409, json: { code: 'SYNTHETIC', message: '稱呼暫時無法保存' } }) : route.continue());
    await page.getByLabel('站內稱呼', { exact: true }).fill('保留輸入');
    await page.getByRole('button', { name: tone === 'info' ? '核對目前稱呼，保留輸入' : '保存稱呼', exact: true }).click();
    const toast = page.locator('.operation-toast-item[data-tone="' + tone + '"]');
    await expect(toast).toBeVisible(); await page.clock.fastForward(10000); await expect(toast).toBeVisible();
    const box = (await toast.locator('p').first().boundingBox())!;
    // Reproduce an arbitrary underlying recovery action directly below the message text.
    await page.evaluate(({ x, y, width, height }) => {
      const button = document.createElement('button'); button.textContent = '下方恢復操作'; button.type = 'button';
      Object.assign(button.style, { position: 'fixed', left: x + width / 2 - 40 + 'px', top: y + height / 2 - 22 + 'px', width: '80px', height: '44px', zIndex: '1' });
      button.onclick = () => button.setAttribute('data-activated', 'true'); document.body.append(button);
    }, box);
    const underlying = page.getByRole('button', { name: '下方恢復操作', exact: true });
    await underlying.click(); await expect(underlying).toHaveAttribute('data-activated', 'true');
    await expect(toast).toBeVisible();
    const close = toast.getByRole('button', { name: '關閉提示', exact: true });
    await close.focus(); await expect(close).toBeFocused(); await close.press('Enter'); await expect(toast).toHaveCount(0);
  });
}
