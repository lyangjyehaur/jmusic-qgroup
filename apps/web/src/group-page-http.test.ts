import {afterEach,expect,it,vi} from 'vitest';
import {GroupSession,type Viewer} from '@qgroup/contracts';
import {authHttp} from './auth-session';
import {scopedHttp} from './http';
import {createGroupPageServices,groupPageOperation,assertPageContract} from './group-page-http';
import {pageBinding,pageDraftKey} from './page-binding';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
afterEach(()=>vi.restoreAllMocks());
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64);
const account:Viewer={authenticated:true,nickname:'global',administrator:true,musicEpoch:99,scope,csrf:'csrf',qqEnabled:false,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:true,musicAccess:{enabled:false,ready:true,revision:0},qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}};
function group(id=a,role:'admin'|'member'='member'){return GroupSession.parse({group:{id,name:id===a?'A':'B',revision:1,status:'active',role,membershipRevision:1},profile:{nickname:id===a?'A member':'B member',revision:1},policy:{revision:1,policy:{musicAccessRequired:true}},musicEpoch:2,musicAccess:{enabled:true,ready:false,revision:1},scope:authority});}
function services(id=a,fetch:typeof globalThis.fetch=async()=>new Response('null')){const session=group(id);return createGroupPageServices({account,session,fetch,refresh:async()=>({account,session})});}
it('projects only the captured group role, nickname and music state, keeping global account identity',()=>{
 const page=services();expect(page.viewer).toMatchObject({scope,nickname:'A member',administrator:false,musicEpoch:2,musicAccess:{enabled:true,ready:false},nameRegistrationEnabled:false});expect(account).toMatchObject({nickname:'global',administrator:true,musicEpoch:99});expect(pageBinding(page.viewer)?.client.id).toBe(a);expect(Object.keys(page.viewer)).not.toContain('group');expect(pageBinding({...page.viewer})).toBeUndefined();
 const key='qgroup:rebuild:music:v1:'+scope;expect(pageDraftKey(page.viewer,key)).toBe('qgroup:rebuild:group:'+a+':music:v1:'+scope);expect(pageDraftKey(services(b).viewer,key)).not.toBe(pageDraftKey(page.viewer,key));
});
it('projects qualification from the captured group session across refreshes',async()=>{
 const denied={mode:'enforce' as const,state:'removed' as const,allowed:false};
 const global={...account,groupAccess:denied};
 for(const qualification of [undefined,{mode:'enforce' as const,state:'allowed' as const,allowed:true}]){
  const session={...group(b),groupAccess:qualification};
  const page=createGroupPageServices({account:global,session,refresh:async()=>({account:global,session})});
  try{
   expect(page.viewer.groupAccess).toEqual(qualification);
   const refreshed=await page.http.requestContract('GET /api/v2/session',{});
   expect(refreshed.groupAccess).toEqual(qualification);expect(global.groupAccess).toEqual(denied);
  }finally{page.close();}
 }
});
it('makes all existing scoped and authenticated callers send only to their captured group',async()=>{
 const calls:{url:string;headers:Headers}[]=[],fetch:typeof globalThis.fetch=async(url,init)=>{calls.push({url:String(url),headers:new Headers(init?.headers)});return new Response('null');},first=services(a,fetch),second=services(b,fetch);
 expect(await Promise.all([scopedHttp(first.viewer).requestContract('GET /api/v2/me/music',{}),authHttp(second.viewer).requestContract('GET /api/v2/me/music',{})])).toEqual([null,null]);expect(calls.map(r=>r.url)).toEqual(['/api/v2/groups/'+a+'/me/music','/api/v2/groups/'+b+'/me/music']);for(const call of calls){expect(call.headers.get('x-account-scope')).toBe(scope);expect(call.headers.get('x-group-scope')).toBe(authority);}
});
it('keeps explicitly shared account data on the account client and rejects missing or incompatible group operations',async()=>{
 const fetch=vi.fn(async()=>new Response('{"devices":[],"pendingLinks":[]}')),page=services(a,fetch);
 await expect(page.http.requestContract('GET /api/v2/admin/session',{})).rejects.toThrow('沒有對應操作');
 for(const key of ['GET /api/v2/admin/bot','GET /api/v2/me/privacy'] as const)await expect(page.http.requestContract(key,{})).rejects.toThrow('群回應契約');
 expect(fetch).not.toHaveBeenCalled();expect(groupPageOperation('GET /api/v2/me/accounts')).toBe('GET /api/v2/me/accounts');await assertPageContract('GET /api/v2/me/accounts','GET /api/v2/me/accounts');
});
it('preserves request UUID and body on mapped mutations and reauthorizes result reads',async()=>{
 let captured:RequestInit|undefined;const page=services(a,async(_url,init)=>{captured=init;return new Response('{"revision":1,"profileId":"m_'+'a'.repeat(24)+'","contactQQ":"1234567","source":"self_reported"}');});
 const input={profileId:'m_'+'a'.repeat(24),musicEpoch:2,revision:0,contactQQ:'1234567'},key='11111111-1111-4111-8111-111111111111';await page.http.requestContract('PUT /api/v2/me/music/contact',{body:input,requestId:key,requestScope:scope});expect(JSON.parse(captured!.body as string)).toEqual(input);expect(new Headers(captured!.headers).get('idempotency-key')).toBe(key);
});
it('rejects foreign group parameters and prevents retirement during body parsing from returning late data',async()=>{
 let parsed!:()=>void,finish!:(value:unknown)=>void;const parsing=new Promise<void>(r=>{parsed=r;}),fetch=vi.fn(async()=>Object.assign(new Response('null'),{json:()=>{parsed();return new Promise(r=>{finish=r;});}})),page=services(a,fetch);
 await expect(page.http.requestContract('GET /api/v2/groups/:groupId/me/music',{params:{groupId:b}})).rejects.toBeInstanceOf(Error);expect(fetch).not.toHaveBeenCalled();
 const pending=page.http.requestContract('GET /api/v2/me/music',{});await parsing;page.close();finish(null);await expect(pending).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});await expect(authHttp(page.viewer).requestContract('GET /api/v2/me/accounts',{})).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});expect(fetch).toHaveBeenCalledOnce();
});
it.each(['account','authority','epoch'])('cannot silently refresh a page to new %s authority',async kind=>{
 const session=group(),next=structuredClone(session);if(kind==='authority')next.scope='c'.repeat(64);if(kind==='epoch')next.musicEpoch++;const page=createGroupPageServices({account,session,refresh:async()=>({account:kind==='account'?{...account,scope:'c'.repeat(64)}:account,session:next})});await expect(page.http.requestContract('GET /api/v2/session',{})).rejects.toBeInstanceOf(Error);
});
it('retains the captured viewer binding across real query observer refreshes',async()=>{
 const {QueryClient,QueryObserver}=await import('@tanstack/react-query'),{accountSessionQuery}=await import('./page-session');
 const current=group(),client=new QueryClient(),page=createGroupPageServices({account,session:current,fetch:async()=>new Response('null'),refresh:async()=>({account,session:{...current,profile:{...current.profile,nickname:'更新名稱'},musicAccess:{...current.musicAccess,ready:true}}})});
 const query={...accountSessionQuery,queryFn:()=>page.http.requestContract('GET /api/v2/session',{})};client.setQueryData(query.queryKey,page.viewer);
 const observer=new QueryObserver(client,query),unsubscribe=observer.subscribe(()=>{});await observer.refetch();
 const refreshed=observer.getCurrentResult().data!;expect(refreshed.authenticated).toBe(true);if(!refreshed.authenticated)throw Error('member expected');expect(refreshed.nickname).toBe('更新名稱');expect(refreshed.musicAccess?.ready).toBe(true);expect(pageBinding(refreshed)?.client.id).toBe(a);await expect(scopedHttp(refreshed).requestContract('GET /api/v2/me/music',{})).resolves.toBeNull();
 unsubscribe();page.close();client.clear();
});
it('derives local administration from a fresh group session without using global rescue authority',async()=>{
 const {readAdminAccess}=await import('./admin-access');
 for(const role of ['member','admin'] as const){const session=group(a,role),fetch=vi.fn(async(_url:RequestInfo|URL)=>new Response(JSON.stringify(session))),page=createGroupPageServices({account,session,fetch,refresh:async()=>({account,session})});
  if(role==='member')await expect(readAdminAccess(page.viewer)).rejects.toMatchObject({code:'GROUP_ADMIN_REQUIRED'});else expect(await readAdminAccess(page.viewer)).toMatchObject({authMethod:'group',scope:authority,groupId:a,rescueEnabled:false});
  expect(fetch.mock.calls.map(call=>call[0])).toEqual(['/api/v2/groups/'+a+'/session']);page.close();
 }
});
it('captures mutation bytes before asynchronous contract loading and never adopts later caller edits',async()=>{
 const sent:string[]=[],fetch:typeof globalThis.fetch=async(_url,init)=>{sent.push(String(init?.body));return new Response(JSON.stringify({id:'m_test',revision:1,updatedAt:'2026-12-07',selections:[{entryId:'first',level:3}]}));},page=services(a,fetch);
 const body={profileId:null,musicEpoch:2,revision:0,selections:[{entryId:'first',level:3}]},pending=page.http.requestContract('PUT /api/v2/me/music',{body,requestId:'11111111-1111-4111-8111-111111111111',requestScope:scope});
 body.selections[0]!.entryId='later';body.revision=99;await pending;expect(JSON.parse(sent[0]!)).toEqual({profileId:null,musicEpoch:2,revision:0,selections:[{entryId:'first',level:3}]});page.close();
});
