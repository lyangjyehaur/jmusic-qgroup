import { expect, it } from 'vitest';
import { HttpOperations, HttpResponses } from '@qgroup/contracts/http';
import { HttpRoutes, loadHttpBindings } from './http-bindings/index.generated';
import { checkBrowserHttp } from '../../../tools/rebuild/build-browser-http';

it('keeps every deferred request/response bound to the original shared validators', async () => {
  expect(checkBrowserHttp()).toBeGreaterThan(1);
  expect(Object.keys(HttpRoutes).sort()).toEqual(Object.keys(HttpOperations).sort());
  const responses = new Set<string>();
  for (const key of Object.keys(HttpRoutes) as (keyof typeof HttpOperations)[]) {
    const binding = await loadHttpBindings(key), original = HttpOperations[key], operation = binding.operations[key]!;
    expect(operation.path).toBe(original.path); expect(operation.method).toBe(original.method);
    expect(operation.query).toBe(original.query); expect(HttpRoutes[key].query).toBe(!!original.query);
    expect(operation.params).toEqual(original.params);
    if ('body' in original) expect('body' in operation && operation.body).toBe(original.body);
    else expect(operation).not.toHaveProperty('body');
    const response = binding.responses[key]!;
    expect(response).toEqual(HttpResponses[key]);
    if (response.kind !== 'image') expect(response.schema).toBe((HttpResponses[key] as {schema:unknown}).schema);
    responses.add(key);
  }
  expect([...responses].sort()).toEqual(Object.keys(HttpResponses).sort());
});
