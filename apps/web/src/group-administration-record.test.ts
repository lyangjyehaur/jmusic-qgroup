import {expect,it,vi} from 'vitest';
import {GroupPolicy} from '@qgroup/contracts';
import {createGroupClient} from './group-client';
import {encodePageDraft,PageDraftEnvelope} from './page-draft';
import {readAdministrationDraft,resolvedAdministrationDraft,administrationArchiveResolved} from './group-administration-record';
import {pendingOperations} from './pending-operations';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64),requestId='11111111-1111-4111-8111-111111111111';
function fixture(){
 const client=createGroupClient({groupId:a,account:{scope},authorityScope:authority}),page={client,http:client.http,assertCurrent:()=>{}};
 const key=client.draftKey('qgroup:rebuild:admin-policy:v1:'+scope+':'+authority+':nameRegistrationAllowed'),input={revision:1,policy:GroupPolicy.parse({})};
 const raw=encodePageDraft(' { "key" : "'+requestId+'", "input" : '+JSON.stringify(input)+' } ',page);
 return {key,raw,input,page};
}
it('inventories a retired authority as a read-only recovery route and validates exact input and ownership',()=>{
 const s=fixture(),rows=new Map([[s.key,s.raw]]),storage={length:rows.size,key:()=>s.key,getItem:(key:string)=>rows.get(key)??null};
 expect(pendingOperations(storage,scope,a)).toEqual([{id:s.key,label:'群管理操作',to:'/g/'+a+'/me/operation-results/'+requestId,damaged:false,requestKey:requestId,groupId:a,authorityScope:authority,recoveryOnly:true}]);
 expect(readAdministrationDraft(s.key,s.raw,scope)?.query).toEqual({requestId,operation:'policy',input:s.input});
 expect(pendingOperations(storage,scope,b)).toEqual([]);
 expect(()=>readAdministrationDraft(s.key,s.raw,'c'.repeat(64))).toThrow();
 const envelope=PageDraftEnvelope.parse(JSON.parse(s.raw));rows.set(s.key,JSON.stringify({...envelope,authorityScope:'c'.repeat(64)}));expect(pendingOperations(storage,scope,a)[0]?.damaged).toBe(true);
});
it('marks confirmed records without upgrading their captured authority or losing the saved input',()=>{
 const s=fixture(),resolved=resolvedAdministrationDraft(s.key,s.raw,scope),envelope=PageDraftEnvelope.parse(JSON.parse(resolved)),prior=PageDraftEnvelope.parse(JSON.parse(s.raw));
 expect(envelope.authorityScope).toBe(prior.authorityScope);expect(readAdministrationDraft(s.key,resolved,scope)?.pending).toEqual({key:requestId,input:s.input,resolved:true});
 const storage={length:1,key:()=>s.key,getItem:()=>resolved};expect(pendingOperations(storage,scope,a)).toEqual([]);
 expect(readAdministrationDraft(s.key,encodePageDraft('null',s.page),scope)).toBeNull();
 expect(pendingOperations({...storage,getItem:()=>encodePageDraft('null',s.page)},scope,a)).toEqual([]);
 expect(prior.raw).toContain(' { "key" : ');
});

it('hides only the exact resolved archived input from the unfinished list',()=>{
 const s=fixture(),resolved=resolvedAdministrationDraft(s.key,s.raw,scope);
 expect(administrationArchiveResolved(s.key,s.raw,resolved,scope)).toBe(true);
 const prior=PageDraftEnvelope.parse(JSON.parse(s.raw)),different=JSON.stringify({...prior,raw:JSON.stringify({key:requestId,input:{...s.input,revision:2}})});
 expect(administrationArchiveResolved(s.key,different,resolved,scope)).toBe(false);
 expect(administrationArchiveResolved(s.key,s.raw,undefined,scope)).toBe(false);
});
