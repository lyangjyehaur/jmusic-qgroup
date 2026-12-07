import { expect, it, vi } from 'vitest';
import { createHttpClient, HttpGroupScopeChangedError } from './client';
import type { HttpContext } from './transport';

const groupA = 'g_' + 'a'.repeat(32), groupB = 'g_' + 'b'.repeat(32), scope = 'a'.repeat(64);
const body = { nickname: '群內名稱', revision: 1 };
it('requires the page group authority and sends it without changing other account scopes', async () => {
  const send = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    expect(new Headers(init?.headers).get('x-group-scope')).toBe(scope);
    expect(new Headers(init?.headers).get('x-account-scope')).toBe('account');
    return new Response(JSON.stringify({ ...body, revision: 2 }), { headers: { 'Content-Type': 'application/json' } });
  });
  const context: HttpContext = { scope: 'account', group: { id: groupA, scope } }, client = createHttpClient({ fetch: send, context: () => context });
  await expect(client.requestContract('PUT /api/v2/groups/:groupId/me/profile', { params: { groupId: groupB }, groupScope: scope, body })).rejects.toBeInstanceOf(HttpGroupScopeChangedError);
  await expect(client.requestContract('PUT /api/v2/groups/:groupId/me/profile', { params: { groupId: groupA }, groupScope: 'b'.repeat(64), body })).rejects.toBeInstanceOf(HttpGroupScopeChangedError);
  expect(send).not.toHaveBeenCalled();
  expect(await client.requestContract('PUT /api/v2/groups/:groupId/me/profile', { params: { groupId: groupA }, groupScope: scope, body })).toEqual({ ...body, revision: 2 });
  expect(send).toHaveBeenCalledOnce();
});

it('refuses a late response after group navigation or authority change, including a mutable context object', async () => {
  let complete!: (response: Response) => void;
  const context: HttpContext = { scope: 'account', group: { id: groupA, scope } };
  const send = vi.fn(() => new Promise<Response>(resolve => { complete = resolve; }));
  const client = createHttpClient({ fetch: send, context: () => context });
  const result = client.requestContract('GET /api/v2/groups/:groupId/me/music', { params: { groupId: groupA }, groupScope: scope });
  context.group!.scope = 'b'.repeat(64);
  complete(new Response('null', { headers: { 'Content-Type': 'application/json' } }));
  await expect(result).rejects.toBeInstanceOf(HttpGroupScopeChangedError);
});

it('keeps independent clients bound to their original page groups during simultaneous requests', async () => {
  const urls: string[] = [];
  const send = vi.fn(async (url: string | URL | Request) => {
    urls.push(String(url)); return new Response('null', { headers: { 'Content-Type': 'application/json' } });
  });
  const a = createHttpClient({ fetch: send, context: () => ({ scope: 'account', group: { id: groupA, scope } }) });
  const b = createHttpClient({ fetch: send, context: () => ({ scope: 'account', group: { id: groupB, scope } }) });
  expect(await Promise.all([
    a.requestContract('GET /api/v2/groups/:groupId/me/music', { params: { groupId: groupA }, groupScope: scope }),
    b.requestContract('GET /api/v2/groups/:groupId/me/music', { params: { groupId: groupB }, groupScope: scope }),
  ])).toEqual([null, null]);
  expect(urls).toEqual(['/api/v2/groups/' + groupA + '/me/music', '/api/v2/groups/' + groupB + '/me/music']);
});

it.each(['group','account','failure'] as const)('checks %s authority again after asynchronous JSON parsing',async kind=>{
 let complete!:(value:unknown)=>void,started!:()=>void;
 const parsing=new Promise<void>(resolve=>{started=resolve;});
 const context:HttpContext={scope:'account',group:{id:groupA,scope}};
 const result=Object.assign(new Response('null',{status:kind==='failure'?404:200}),{json:()=>{started();return new Promise(resolve=>{complete=resolve;});}});
 const client=createHttpClient({context:()=>context,fetch:async()=>result});
 const pending=client.requestContract('GET /api/v2/groups/:groupId/me/music',{params:{groupId:groupA},groupScope:scope});
 await parsing;
 if(kind==='account')context.scope='new-account';else context.group!.id=groupB;
 complete(kind==='failure'?{code:'NOT_FOUND',message:'找不到資料'}:null);
 await expect(pending).rejects.toMatchObject({code:kind==='account'?'ACCOUNT_CHANGED':'GROUP_AUTHORITY_CHANGED'});
});
it('allows a body-secret owner receipt without expired membership and still rejects a foreign captured group',async()=>{
 const response={groupId:groupA,requestId:'11111111-1111-4111-8111-111111111111',target:'music',command:'delete_profile',status:'completed',profiles:1,entries:0},send=vi.fn(async()=>new Response(JSON.stringify(response))),input={params:{groupId:groupA},body:{requestId:response.requestId,secret:'a'.repeat(64)}};
 const anonymous=createHttpClient({fetch:send});expect(await anonymous.requestContract('POST /api/v2/groups/:groupId/privacy/receipt',input)).toEqual(response);
 const captured=createHttpClient({fetch:send,context:()=>({group:{id:groupB}})});await expect(captured.requestContract('POST /api/v2/groups/:groupId/privacy/receipt',input)).rejects.toBeInstanceOf(HttpGroupScopeChangedError);expect(send).toHaveBeenCalledOnce();
});
