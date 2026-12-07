import {expect,it,vi} from 'vitest';
import {createGroupClient} from './group-client';
import {encodePageDraft,decodePageDraft,inspectPageDraft,pageDraftRaw} from './page-draft';
import {pendingOperations} from './pending-operations';
import type {PageBinding} from './page-binding';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64),key='qgroup:rebuild:music:v1:'+scope;
const page=(id=a,authorityScope=authority):PageBinding=>{const client=createGroupClient({groupId:id,account:{scope},authorityScope});return {client,http:client.http,assertCurrent:()=>{}};};
const parse=(raw:string)=>JSON.parse(raw) as {pending?:{key:string;input:object};value:string};
const pending=(value:ReturnType<typeof parse>)=>!!value.pending;
it('preserves raw bytes in a group envelope and verifies account and group before reading',()=>{
 const p=page(),raw=' { "value" : "原稿" } ',wrapped=encodePageDraft(raw,p);
 expect(pageDraftRaw(wrapped,p)).toBe(raw);expect(decodePageDraft(wrapped,p,parse,pending).value).toBe('原稿');
 expect(()=>decodePageDraft(wrapped,page(b),parse,pending)).toThrow('不符');
 expect(()=>decodePageDraft(raw,p,parse,pending)).toThrow();
 expect(decodePageDraft(raw,undefined,parse,pending).value).toBe('原稿');
 const foreign=JSON.stringify({...JSON.parse(wrapped),accountScope:'c'.repeat(64)});expect(()=>inspectPageDraft(foreign,p.client.draftKey(key),scope)).toThrow('不符');
});
it('retains old pending authority while allowing nonpending input to be reviewed under a new authority',()=>{
 const p=page(),next=page(a,'c'.repeat(64)),raw=JSON.stringify({value:'原稿',pending:{key:'11111111-1111-4111-8111-111111111111',input:{}}}),wrapped=encodePageDraft(raw,p);
 expect(()=>decodePageDraft(wrapped,next,parse,pending)).toThrow('原操作');
 expect(inspectPageDraft(wrapped,p.client.draftKey(key),scope).authorityScope).toBe(authority);
 expect(decodePageDraft(encodePageDraft('{"value":"原稿"}',p),next,parse,pending).value).toBe('原稿');
});
it('inventories only the captured group plus explicit account drafts and keeps canonical destinations',()=>{
 const first=page(),second=page(b),uuid='11111111-1111-4111-8111-111111111111',raw=JSON.stringify({pending:{key:uuid,input:{}}}),rows=new Map([
 [first.client.draftKey(key),encodePageDraft(raw,first)],[second.client.draftKey(key),encodePageDraft(raw,second)],[key,raw],
 ['qgroup:rebuild:payment-codes:v1:'+scope,raw]
 ]),storage={length:rows.size,key:(i:number)=>[...rows.keys()][i]!,getItem:(key:string)=>rows.get(key)??null};
 const selected=pendingOperations(storage,scope,a);expect(selected).toHaveLength(2);expect(selected[0]).toMatchObject({groupId:a,authorityScope:authority,to:'/g/'+a+'/me/music',requestKey:uuid});expect(selected[1]!.to).toBe('/me/payment-codes');
 expect(pendingOperations(storage,scope).filter(row=>row.groupId)).toHaveLength(2);
 rows.set(first.client.draftKey(key),encodePageDraft(raw,second));expect(pendingOperations(storage,scope,a)[0]).toMatchObject({damaged:true,groupId:a});
});
