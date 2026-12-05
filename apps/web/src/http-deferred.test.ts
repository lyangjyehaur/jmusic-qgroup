import { afterEach, expect, it, vi } from 'vitest';
import { createWebHttpClient } from './http';
import * as bindings from './http-bindings/index.generated';
vi.mock('./analytics', () => ({ analyticsRequest: vi.fn() }));
afterEach(() => vi.restoreAllMocks());
const key = 'PUT /api/v2/me/profile', scope = 'a'.repeat(64), uuid = '11111111-1111-4111-8111-111111111111';
async function delayed() {
  const loaded = await bindings.loadHttpBindings(key);
  let release!: () => void;
  const promise = new Promise<typeof loaded>(resolve => { release = () => resolve(loaded); });
  vi.spyOn(bindings, 'loadHttpBindings').mockReturnValue(promise);
  return release;
}
it('keeps the original UUID and body when the caller changes its objects during a chunk load', async () => {
  const release = await delayed(), fetch = vi.fn(async (_url:unknown, init:RequestInit) => new Response(init.body));
  const input = {body:{nickname:'原稱呼',revision:0},requestId:uuid,requestScope:scope};
  const pending = createWebHttpClient({context:()=>({scope}),fetch:fetch as typeof globalThis.fetch}).requestContract(key,input);
  input.body.nickname = '改過的稱呼'; input.requestId = '22222222-2222-4222-8222-222222222222';
  expect(fetch).not.toHaveBeenCalled(); release();
  expect(await pending).toEqual({nickname:'原稱呼',revision:0});
  expect(new Headers(fetch.mock.calls[0]![1].headers).get('idempotency-key')).toBe(uuid);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it.each(['scope','csrf','adminScope','adminCsrf','receiptScope'] as const)('rejects a %s change during a chunk load before sending', async field => {
  const release = await delayed(), context:Record<string,string> = {scope,[field]:scope}, fetch = vi.fn();
  const pending = createWebHttpClient({context:()=>({...context}),fetch}).requestContract(key,{body:{nickname:'原稱呼',revision:0},requestId:uuid,requestScope:scope});
  context[field] = 'b'.repeat(64); release();
  await expect(pending).rejects.toMatchObject({code:'ACCOUNT_CHANGED'}); expect(fetch).not.toHaveBeenCalled();
});
it('honors an abort while waiting and never starts a request', async () => {
  const release = await delayed(), fetch = vi.fn(), controller = new AbortController();
  const pending = createWebHttpClient({context:()=>({scope}),fetch}).requestContract(key,{body:{nickname:'原稱呼',revision:0},requestId:uuid,requestScope:scope,signal:controller.signal});
  controller.abort(); release(); await expect(pending).rejects.toMatchObject({name:'AbortError'}); expect(fetch).not.toHaveBeenCalled();
});
it('leaves a failed chunk load unsubmitted for an explicit later retry', async () => {
  const error = new Error('isolated chunk failure'), fetch = vi.fn();
  vi.spyOn(bindings,'loadHttpBindings').mockRejectedValue(error);
  await expect(createWebHttpClient({fetch}).requestContract(key,{body:{nickname:'原稱呼',revision:0}})).rejects.toBe(error);
  expect(fetch).not.toHaveBeenCalled();
});
