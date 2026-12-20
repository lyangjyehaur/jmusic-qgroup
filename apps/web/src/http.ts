import type { z } from 'zod';
import type { HttpContext, HttpInput, HttpJsonKey, HttpResult } from '@qgroup/contracts/http';
import { createBoundHttpClient, HttpApiError, HttpProtocolError, HttpScopeChangedError, HttpGroupScopeChangedError } from '@qgroup/contracts/http-transport';
import { HttpRoutes, loadHttpBindings } from './http-bindings/index.generated';
import { ApiError, apiFailureError } from './api-errors';
import { analyticsRequest } from './analytics';
import { displayError } from './language';
import { isModuleLoadError, markModuleLoadError } from './module-load-error';
import type {Viewer} from '@qgroup/contracts';
import {pageBinding} from './page-binding';

type Key = keyof typeof HttpRoutes;
type Client = ReturnType<typeof createBoundHttpClient>;

export const scopedHttp = (identity: string|Viewer) => typeof identity==='string'?createWebHttpClient({context:()=>({scope:identity})}):pageBinding(identity)?.http??createWebHttpClient({context:()=>({scope:identity.scope})});

/** Keep the UI's error and analytics boundaries around the shared transport.
 * Drafts, request identity, permission checks and recovery stay with the caller. */
export function createWebHttpClient(options: { fetch?: typeof fetch; context?: () => HttpContext; assertCurrent?: () => void } = {}) {
  async function run<K extends Key,T>(key: K, input:HttpInput<K>, job: (client: Client, input:HttpInput<K>) => Promise<T>): Promise<T> {
    // Each request owns its observation, including concurrent list/review reads.
    let started = false, response: Response | undefined, requestScope: string | undefined;
    const operation = HttpRoutes[key];
    try {
      options.assertCurrent?.();
      const loading = loadHttpBindings(key);
      let values = input;
      let bindings;
      if (loading instanceof Promise) {
        // A chunk load must not change the original command or authority. Keep
        // AbortSignal by reference; body/query/params are caller-owned snapshots.
        values = {...input, ...('body' in input ? {body:structuredClone(input.body)} : {}),
          ...('params' in input ? {params:structuredClone(input.params)} : {}),
          ...('query' in input ? {query:structuredClone(input.query)} : {})} as HttpInput<K>;
        const observed = options.context?.() ?? {};
        const before = {...observed, group:observed.group && {...observed.group}};
        bindings = await loading.catch(error=>{throw markModuleLoadError(error);});
        values.signal?.throwIfAborted();
        const after = options.context?.() ?? {};
        if (before.scope !== after.scope || before.receiptScope !== after.receiptScope || before.csrf !== after.csrf || before.adminScope !== after.adminScope || before.adminCsrf !== after.adminCsrf) throw new HttpScopeChangedError();
        if (operation.path.startsWith('/api/v2/groups/') && (before.group?.id !== after.group?.id || before.group?.scope !== after.group?.scope)) throw new HttpGroupScopeChangedError();
      } else bindings = loading;
      options.assertCurrent?.();
      const client = createBoundHttpClient(bindings, { context: options.context, fetch: async (url, init) => {
        options.assertCurrent?.();
        requestScope = options.context?.().scope;
        started = true;
        response = await (options.fetch ?? globalThis.fetch)(url, init);
        return response;
      } });
      const value = await job(client, values);
      options.assertCurrent?.();
      analyticsRequest(operation.path, operation.method, response!.status, 'success');
      return value;
    } catch (error) {
      if (started) analyticsRequest(operation.path, operation.method, response?.status ?? 0,
        error instanceof HttpApiError ? 'rejected' : response ? 'parse_error' : 'network_error');
      if (error instanceof HttpApiError) {
        if (['ACCOUNT_BLOCKED','GROUP_ACCESS_REQUIRED'].includes(error.code) && typeof window !== 'undefined' && !input.signal?.aborted && requestScope === options.context?.().scope) {
          window.dispatchEvent(new CustomEvent('qgroup:panel-blocked', { detail: { code: error.code, status: error.status, scope: requestScope } }));
        }
        throw apiFailureError(error.status, error, error.diagnosticId);
      }
      if (error instanceof HttpGroupScopeChangedError) throw displayError(new ApiError(409, error.code, error.message), '群資格或設定已變更，請核對原操作結果再繼續。');
      if (error instanceof HttpScopeChangedError) throw displayError(new ApiError(409, error.code, error.message), '操作身分已變更，請重新載入頁面後再試。');
      if (error instanceof Error) {
        if (isModuleLoadError(error)) throw displayError(error, '操作元件載入失敗，請連線後重新載入頁面。');
        if (!started) throw displayError(error, '操作資料格式有誤，請重新載入頁面後再試。');
        if (!response) throw displayError(error, '連線中斷，未收到伺服器回覆。');
        if (error instanceof HttpProtocolError && error.reason === 'unreadable-json') {
          const original = 'cause' in error ? error.cause : error;
          throw original instanceof Error ? displayError(original, '伺服器回覆無法讀取，無法顯示操作結果。') : original;
        }
        if (error.name === 'ZodError' && 'issues' in error && Array.isArray(error.issues)) throw displayError(error, '伺服器回覆格式有誤，無法顯示操作結果。');
        throw displayError(error, '伺服器回覆有誤，無法顯示操作結果。');
      }
      throw error;
    }
  }
  return {
    requestContract<K extends HttpJsonKey>(key: K, input: HttpInput<K>): Promise<HttpResult<K>> {
      return run(key, input, (client, values) => client.requestContract(key, values));
    },
    requestNarrowed<K extends HttpJsonKey,T extends HttpResult<K>>(key: K, input: HttpInput<K>, schema: z.ZodType<T>): Promise<T> {
      return run(key, input, (client, values) => client.requestNarrowed(key, values, schema));
    },
    request<K extends Key, T>(key: K, input: HttpInput<K>, schema: z.ZodType<T>): Promise<T> {
      return run(key, input, (client, values) => client.request(key, values, schema));
    },
    requestRaw<K extends Key>(key: K, input: HttpInput<K>): Promise<Response> {
      return run(key, input, (client, values) => client.requestRaw(key, values));
    },
  };
}
