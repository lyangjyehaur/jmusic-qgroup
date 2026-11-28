import { test, expect } from './fixtures';

test.use({ settlementExamples: true });
const origin = `http://127.0.0.1:${process.env.REBUILD_TEST_PORT ?? 5082}`;

for (const width of [320, 390, 560, 561, 1280]) {
  test(`editing forms keep fields and actions reachable at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 });
    const cases = [
      ['/activities/listen/registration', 'alice'],
      ['/activities/listen/conditions', 'alice'],
      ['/activities/listen/arrangements', 'alice'],
      ['/activities/listen/rooms', 'alice'],
      ['/activities/listen/settlement/edit', 'alice'],
      ['/me/music/entries/new', 'alice'],
      ['/me/profile', 'alice'],
      ['/admin/bot', 'registration-admin'],
    ];
    for (const [path, user] of cases) {
      await context.addCookies([{ name: 'kanban_session', value: 'fixture-' + user, url: origin }]);
      await page.goto(path!);
      const layout = page.locator('.form-layout, fieldset.form-fields, .form-grid').filter({ visible: true }).first();
      await expect(layout).toBeVisible();
      if (path!.endsWith('/conditions')) {
        const person = (await page.getByLabel('報名者', { exact: true }).boundingBox())!;
        const decision = (await page.getByLabel('決定', { exact: true }).boundingBox())!;
        if (width > 560) expect(Math.abs(person.y - decision.y)).toBeLessThanOrEqual(1);
        else expect(decision.y).toBeGreaterThanOrEqual(person.y + person.height);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
      for (const select of await page.locator('.select-wrap:has(> .yj-label)').filter({ visible: true }).all()) {
        const label = (await select.locator(':scope > .yj-label').boundingBox())!;
        const trigger = (await select.getByRole('combobox').boundingBox())!;
        expect(trigger.y - label.y - label.height, path).toBeCloseTo(8, 0);
      }
      const violations = await page.evaluate(() => {
        const visible = (el: Element) => !el.closest('[aria-hidden="true"],[inert]') && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
        const problems: string[] = [];
        for (const group of document.querySelectorAll('.form-fields, .form-row, .form-actions')) {
          if (!visible(group)) continue;
          const bounds = group.getBoundingClientRect();
          const fields = Array.from(group.children).filter(el => visible(el) && !el.matches('legend,.sr-only'));
          for (const field of fields) {
            const r = field.getBoundingClientRect();
            if (r.left < bounds.left - 1 || r.right > bounds.right + 1 || field.scrollWidth > field.clientWidth + 1) problems.push(field.textContent?.slice(0, 40) || field.tagName);
          }
          for (let i = 0; i < fields.length; i++) for (let j = i + 1; j < fields.length; j++) {
            const a = fields[i]!.getBoundingClientRect(), b = fields[j]!.getBoundingClientRect();
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) problems.push('overlapping fields');
          }
        }
        return problems;
      });
      expect(violations, path).toEqual([]);
      for (const action of await page.locator('.form-actions > button').all()) {
        await action.scrollIntoViewIfNeeded();
        const box = (await action.boundingBox())!;
        expect(box.height, path).toBeGreaterThanOrEqual(width <= 768 ? 40 : 38);
        expect(box.y + box.height, path).toBeLessThanOrEqual(844);
      }
    }
  });
}
