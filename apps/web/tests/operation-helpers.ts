import { expect, type Locator, type Page } from '@playwright/test';

export function operationFeedback(page: Page, text: string | RegExp, tone: 'error' | 'info' = 'error') {
  return page.locator(`.operation-toast-item[data-tone="${tone}"] .operation-toast`).filter({ hasText: text });
}

export async function checkAdminReceipt(page: Page, inventory: Locator, key: string, committed = true) {
  const receipt = page.waitForResponse(response => response.url().endsWith('/api/v2/admin/operations/' + key));
  await inventory.getByRole('button', { name: '核對結果', exact: true }).click();
  const response = await receipt;
  expect(response.request().method()).toBe('GET');
  expect(response.request().postData()).toBe(null);
  expect(response.request().headers()['x-admin-scope']).toMatch(/^[a-f0-9]{64}$/);
  expect(await response.json()).toEqual({ committed });
  await expect(inventory.getByText(committed
    ? '操作已完成，請回原頁查看結果。'
    : '沒有查到完成紀錄，請回到操作頁重試。', { exact: true })).toBeVisible();
}
