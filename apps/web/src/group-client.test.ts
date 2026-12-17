import {afterEach,expect,it,vi} from 'vitest';
import {AccountProfile,Profile} from '@qgroup/contracts';
import {HttpGroupScopeChangedError} from '@qgroup/contracts/http-transport';
import {createGroupClient} from './group-client';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
afterEach(()=>vi.restoreAllMocks());
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64),key='11111111-1111-4111-8111-111111111111';

it('captures group, account, body and UUID, keeping parallel pages and keys independent',async()=>{
 const calls:{url:string;init:RequestInit}[]=[];
 const fetch:typeof globalThis.fetch=async(url,init)=>{calls.push({url:String(url),init:init!});return new Response('{"nickname":"保存名稱","revision":2}');};
 const options={groupId:a,account:{scope,csrf:'csrf'},authorityScope:authority,fetch};
 const first=createGroupClient(options),second=createGroupClient({...options,groupId:b});
 options.groupId=b;options.account.scope='c'.repeat(64);options.authorityScope='d'.repeat(64);
 const init={method:'PUT',headers:{'idempotency-key':key},body:JSON.stringify({nickname:'保存名稱',revision:1})};
 expect(await Promise.all([first.api('/me/profile',AccountProfile,init),second.api('/me/profile',AccountProfile,init)])).toEqual([{nickname:'保存名稱',revision:2},{nickname:'保存名稱',revision:2}]);
 expect(calls.map(c=>c.url)).toEqual(['/api/v2/groups/'+a+'/me/profile','/api/v2/groups/'+b+'/me/profile']);
 for(const {init} of calls){const headers=new Headers(init.headers);expect(headers.get('x-account-scope')).toBe(scope);expect(headers.get('x-group-scope')).toBe(authority);expect(headers.get('x-csrf-token')).toBe('csrf');expect(headers.get('idempotency-key')).toBe(key);}
 expect(first.queryKey('music')).toEqual(['group',scope,a,'music']);expect(second.queryKey('music')).toEqual(['group',scope,b,'music']);
 expect(first.pagePath('/activities?period=past')).toBe('/g/'+a+'/activities?period=past');
});

it('allows anonymous reads of the named group and refuses writes until a specific authority is captured',async()=>{
 const fetch=vi.fn(async()=>new Response('null')),client=createGroupClient({groupId:a,fetch});
 expect(await client.api('/me/music',Profile)).toBeNull();
 await expect(client.api('/me/profile',AccountProfile,{method:'PUT',body:'{"nickname":"拒絕","revision":1}'})).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});
 expect(fetch).toHaveBeenCalledOnce();
});

it.each(['scope','group','foreign-operation','global-operation','path'])('rejects %s before submitting a command',async kind=>{
 const fetch=vi.fn(),client=createGroupClient({groupId:a,account:{scope},authorityScope:authority,fetch});
 const init:RequestInit={method:'PUT',body:'{"nickname":"拒絕","revision":1}'};
 let call:()=>Promise<unknown>=()=>client.api('/me/profile',AccountProfile,init);
 if(kind==='scope')init.headers={'x-account-scope':'c'.repeat(64)};
 if(kind==='group')init.headers={'x-group-scope':'c'.repeat(64)};
 if(kind==='path')call=()=>client.api('/../me/profile',AccountProfile,init);
 if(kind==='global-operation')call=()=>client.api('/me/songs',Profile);
 if(kind==='foreign-operation')call=()=>client.http.requestContract('PUT /api/v2/groups/:groupId/me/profile',{params:{groupId:b},groupScope:authority,body:{nickname:'拒絕',revision:1}});
 await expect(call()).rejects.toBeInstanceOf(Error);expect(fetch).not.toHaveBeenCalled();
});

it('retires all derived resource clients without redirecting pending requests into the next group',async()=>{
 let complete!:(response:Response)=>void,started!:()=>void;
 const sent=new Promise<void>(resolve=>{started=resolve;});
 const fetch=vi.fn((_url:RequestInfo|URL)=>{started();return new Promise<Response>(resolve=>{complete=resolve;});});
 const original=createGroupClient({groupId:a,account:{scope},fetch}),token=original.withAuthority(authority);
 const pending=token.api('/me/music',Profile);await sent;original.close();complete(new Response('null'));
 await expect(pending).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});
 await expect(token.api('/me/music',Profile)).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});
 expect(String(fetch.mock.calls[0]?.[0])).toBe('/api/v2/groups/'+a+'/me/music');expect(fetch).toHaveBeenCalledOnce();
});

it('rejects retirement while parsing a response body so late content cannot update a new page',async()=>{
 let complete!:(value:unknown)=>void,started!:()=>void;
 const parsing=new Promise<void>(resolve=>{started=resolve;});
 const client=createGroupClient({groupId:a,account:{scope},authorityScope:authority,fetch:async()=>Object.assign(new Response('null'),{json:()=>{started();return new Promise(resolve=>{complete=resolve;});}})});
 const pending=client.api('/me/music',Profile);await parsing;client.close();complete(null);
 await expect(pending).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});
});

it('honors an external page fence before any chunk or request starts',async()=>{
 const fetch=vi.fn(),client=createGroupClient({groupId:a,fetch,assertCurrent:()=>{throw new HttpGroupScopeChangedError();}});
 await expect(client.api('/me/music',Profile)).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});
 expect(fetch).not.toHaveBeenCalled();
});
