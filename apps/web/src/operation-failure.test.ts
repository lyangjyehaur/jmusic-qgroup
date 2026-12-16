import { expect, it, vi } from 'vitest';
import { ApiError } from './api-errors';
import { createWebHttpClient } from './http';
import { displayError, withErrorText } from './language';
import { operationFailure, reportOperationFailure } from './operation-failure';

vi.mock('./analytics', () => ({ analyticsRequest: vi.fn() }));
const scope = 'a'.repeat(64), requestId = '11111111-1111-4111-8111-111111111111';
const input = { body: { nickname: '新稱呼', revision: 0 }, requestId, requestScope: scope };
const retry = '確認修改結果';

it.each([429, 500, 503])('shows the actual %s failure instead of hiding it behind a retained operation', async status => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ code: 'TEMPORARY_FAILURE', message: '目前服務無法處理此操作。' }), { status }));
  const http = createWebHttpClient({ context: () => ({ scope }), fetch });
  const error = await http.requestContract('PUT /api/v2/me/profile', input).catch(error => error);
  expect(error).toBeInstanceOf(ApiError);
  expect(operationFailure(error, false, retry)).toEqual({ message: '目前服務無法處理此操作。 請按「確認修改結果」重試。', tone: 'error' });
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('keeps a confirmed save successful when the following read fails, without another write', async () => {
  const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => init?.method === 'PUT'
    ? new Response(JSON.stringify({ nickname: '新稱呼', revision: 1 }))
    : new Response(JSON.stringify({ code: 'READ_FAILED', message: '無法讀取目前資料。' }), { status: 503 }));
  const http = createWebHttpClient({ context: () => ({ scope }), fetch });
  await http.requestContract('PUT /api/v2/me/profile', input);
  const error = await http.requestContract('GET /api/v2/me/profile', {}).catch(error => error);
  const message = vi.fn(); reportOperationFailure(message, error, true, retry);
  expect(message).toHaveBeenCalledWith('操作已成功，但未能更新畫面。 請按「確認修改結果」重試。', 'success');
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
});
it('distinguishes failed local acknowledgement from a failed business write', () => {
  expect(operationFailure(new Error('storage'), true, retry)).toMatchObject({ message: '操作已成功，但本機未能記錄結果。 請按「確認修改結果」重試。', tone: 'success' });
});
it.each(['network', 'json', 'schema'])('explains an unreadable %s outcome and makes no automatic second write', async mode => {
  const fetch = vi.fn(async () => {
    if (mode === 'network') throw Error('private network detail');
    return new Response(mode === 'json' ? '{' : '{"nickname":3}');
  });
  const http = createWebHttpClient({ context: () => ({ scope }), fetch });
  const error = await http.requestContract('PUT /api/v2/me/profile', input).catch(error => error);
  const result = operationFailure(error, false, retry);
  expect(result.tone).toBe('error');
  expect(result.message).toContain(mode === 'network' ? '連線中斷，未收到伺服器回覆。' : mode === 'json' ? '伺服器回覆無法讀取' : '伺服器回覆格式有誤');
  expect(result.message).not.toMatch(/原操作已保留|操作已成功|private network detail/);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('preserves the error display boundary and does not expose exception details', () => {
  const error = displayError(new Error('private detail'), '操作元件未能載入。');
  expect(operationFailure(error, false, retry).message).toContain('操作元件未能載入。');
  expect(operationFailure(error, false, retry).message).not.toContain('private detail');
  const server = withErrorText(new ApiError(503, 'FAILED', 'raw'), '服务暂不可用。', '服務暫不可用。');
  expect(operationFailure(server, false, retry).message).toContain('服務暫不可用。');
});
