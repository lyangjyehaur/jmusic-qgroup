import {expect,it,vi} from 'vitest';
import {createGroupClient} from './group-client';
import {encodePageDraft,decodePageDraft,inspectPageDraft,pageDraftRaw,LegacyPageDraftEnvelope,isLegacyPageDraft,LegacyDraftRecoveryRequired} from './page-draft';
import {legacyDraftRecoveryPath,legacyDraftRequest,legacyArchiveResolved} from './group-legacy-drafts';
import {pendingOperations} from './pending-operations';
import type {PageBinding} from './page-binding';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64),key='qgroup:rebuild:music:v1:'+scope;
const page=(id=a,authorityScope=authority):PageBinding=>{const client=createGroupClient({groupId:id,account:{scope},authorityScope});return {client,http:client.http,assertCurrent:()=>{}};};
const parse=(raw:string)=>JSON.parse(raw) as {pending?:{key:string;input:object};value:string};
const pending=(value:ReturnType<typeof parse>)=>!!value.pending;
const uuid='11111111-1111-4111-8111-111111111111';
const legacy=(raw:string)=>JSON.stringify(LegacyPageDraftEnvelope.parse({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'c'.repeat(64),namespace:'rebuild_v2',raw}));
it('inventories original pending bytes without assigning current write authority',()=>{
 const p=page(),raw=' { "value" : "原稿", "pending": {"key":"'+uuid+'","input":{}} } ',wrapped=legacy(raw);
 expect(pageDraftRaw(wrapped,p)).toBe(raw);
 expect(inspectPageDraft(wrapped,p.client.draftKey(key),scope)).toEqual({raw,groupId:a,recoveryOnly:true});
 expect(()=>decodePageDraft(wrapped,p,parse,pending)).toThrow(LegacyDraftRecoveryRequired);
 expect(legacyDraftRecoveryPath(wrapped,a)).toBe('/g/'+a+'/me/legacy-operation-results/'+uuid);
});
it('keeps damaged recovery markers blocked even when the request UUID or envelope cannot be decoded',()=>{
 const damaged=[legacy('{"pending":{"key":"broken"}}'),JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,raw:'{broken'}),'{"version":"legacy_group_page_draft_v1",'];
 for(const raw of damaged){expect(isLegacyPageDraft(raw)).toBe(true);expect(()=>decodePageDraft(raw,page(),parse,pending)).toThrow(LegacyDraftRecoveryRequired);expect(legacyDraftRecoveryPath(raw,a)).toBe('/g/'+a+'/me/legacy-operation-results');}
 expect(isLegacyPageDraft('{"value":"ordinary"}')).toBe(false);
 const damagedKey=page().client.draftKey(key);expect(pendingOperations({length:1,key:()=>damagedKey,getItem:()=>damaged[1]!},scope,a)[0]).toMatchObject({damaged:true,recoveryOnly:true,to:'/g/'+a+'/me/legacy-operation-results'});
});
it('hides only exact confirmed archived bytes and leaves different inputs or source proofs unresolved',()=>{
 const k=page().client.draftKey(key),raw=legacy(JSON.stringify({pending:{key:uuid,input:{label:'original'}}})),versions=[{id:'version',key:k,raw,scope,at:1,reason:'原操作結果已確認'}];
 expect(legacyArchiveResolved(k,raw,versions)).toBe(true);
 expect(legacyArchiveResolved(k,legacy(JSON.stringify({pending:{key:uuid,input:{label:'other'}}})),versions)).toBe(false);
 expect(legacyArchiveResolved(k,JSON.stringify({...JSON.parse(raw),sourceId:'foreign'}),versions)).toBe(false);
 expect(legacyArchiveResolved(k,raw,versions.map(v=>({...v,reason:'舊群原稿'})))).toBe(false);
});
it('derives original activity, poll, music and onboarding paths from reviewed keys only',()=>{
 const cases=[
  ['activity-draft:v1:'+scope+':new','create','POST','/api/v2/activities/drafts'],
  ['activity-draft:arrangements:v1:'+scope+':event','save','PUT','/api/v2/activities/event/arrangements'],
  ['activity-draft:poll-vote:v1:'+scope+':poll',undefined,'POST','/api/v2/time-polls/poll/votes'],
  ['music:fields:v1:'+scope+':0:profile',undefined,'PUT','/api/v2/me/music/fields'],
  ['music:welcome:v1:'+scope+':0','onboarding','POST','/api/v2/me/onboarding'],
  ['music:welcome:v1:'+scope+':0','selections','PUT','/api/v2/me/music'],
  ['music:entries:v1:'+scope+':new',undefined,'POST','/api/v2/me/music/entries'],
  ['music:welcome:v1:'+scope+':0','entry','POST','/api/v2/me/music/entries'],
  ['music:welcome:v1:'+scope+':0','anime','POST','/api/v2/me/anime'],
  ['activity-draft:finance:v1:'+scope+':event',undefined,'POST','/api/v2/activities/event/finance'],
  ['activity-draft:lifecycle:v1:'+scope+':event',undefined,'POST','/api/v2/activities/event/lifecycle'],
 ] as const;
 for(const [suffix,kind,method,path] of cases){
  const k=page().client.draftKey('qgroup:rebuild:'+suffix),raw=legacy(JSON.stringify({pending:{key:uuid,kind,input:{},path:'/untrusted'}}));
  expect(legacyDraftRequest(k,raw,scope,a)).toMatchObject({namespace:'rebuild_v2',sourceId:'original',requestKey:uuid,method,path,data:{}});
  expect(()=>legacyDraftRequest(k,raw,scope,b)).toThrow('不符');
 }
 expect(()=>legacyDraftRequest(page().client.draftKey('qgroup:rebuild:music:claim:v1:'+scope),legacy(JSON.stringify({pending:{key:uuid,input:{}}})),scope,a)).toThrow('尚無');
});
it('binds person and anime result recovery to the original reviewed key and pending target',()=>{
 const cases=[
  ['activity-draft:registration:v1:'+scope+':event:manage',{kind:'person',personId:'person'},'/api/v2/activities/event/attendees/person/registration'],
  ['activity-draft:consent:v1:'+scope+':event',{personId:'person'},'/api/v2/activities/event/attendees/person/conditions'],
  ['activity-draft:attendance:v1:'+scope+':event',{kind:'observe',personId:'person'},'/api/v2/activities/event/attendance/person'],
  ['activity-draft:attendance:v1:'+scope+':event',{kind:'onsite'},'/api/v2/activities/event/onsite'],
  ['anime-draft:v1:'+scope+':new',{path:'create'},'/api/v2/anime'],
  ['anime-draft:v1:'+scope+':entry',{path:'entry',id:'entry'},'/api/v2/anime/entry'],
  ['anime-draft:v1:'+scope+':home',{path:'mine'},'/api/v2/me/anime'],
 ] as const;
 for(const [suffix,patch,path] of cases){const k=page().client.draftKey('qgroup:rebuild:'+suffix),raw=legacy(JSON.stringify({pending:{key:uuid,input:{},...patch}}));expect(legacyDraftRequest(k,raw,scope,a).path).toBe(path);}
 expect(()=>legacyDraftRequest(page().client.draftKey('qgroup:rebuild:anime-draft:v1:'+scope+':entry'),legacy(JSON.stringify({pending:{key:uuid,path:'entry',id:'foreign',input:{}}})),scope,a)).toThrow('尚無');
 expect(()=>legacyDraftRequest(page().client.draftKey('qgroup:rebuild:activity-draft:registration:v1:'+scope+':event:signup'),legacy(JSON.stringify({pending:{key:uuid,kind:'person',personId:'person',input:{}}})),scope,a)).toThrow('目標不符');
});
it('recovers top-level original activity access records from their reviewed key and keeps the exact UUID and input',()=>{
 const token='t'.repeat(32),id='event_1-2',k=page().client.draftKey('qgroup:rebuild:activity-draft:access:v1:'+scope+':'+id+':'+token),input={revision:7,confirm:true},raw=legacy(JSON.stringify({key:uuid,input}));
 expect(legacyDraftRequest(k,raw,scope,a)).toEqual({namespace:'rebuild_v2',sourceId:'original',sourceDigest:'c'.repeat(64),requestKey:uuid,method:'POST',path:'/api/v2/activities/'+encodeURIComponent(id)+'/access/'+token+'/accept',data:input});
 expect(legacyDraftRecoveryPath(raw,a)).toBe('/g/'+a+'/me/legacy-operation-results/'+uuid);
 expect(()=>legacyDraftRequest(k,raw,scope,b)).toThrow('不符');
 expect(()=>legacyDraftRequest(k,raw,'f'.repeat(64),a)).toThrow('不符');
 for(const payload of [{pending:{key:uuid,input}},{key:'broken',input},{key:uuid,input:{revision:7,confirm:false}},{key:uuid,input,path:'/untrusted'},{key:uuid,input:{...input,token:'untrusted'}}])expect(()=>legacyDraftRequest(k,legacy(JSON.stringify(payload)),scope,a)).toThrow();
 for(const target of ['event:broken','.:'+token,'..:'+token,'x'.repeat(81)+':'+token,'活動/原結果:'+token])expect(()=>legacyDraftRequest(page().client.draftKey('qgroup:rebuild:activity-draft:access:v1:'+scope+':'+target),raw,scope,a)).toThrow();
 expect(legacyDraftRecoveryPath(legacy(JSON.stringify({key:'broken',input})),a)).toBe('/g/'+a+'/me/legacy-operation-results');
 const storage={length:1,key:()=>k,getItem:()=>raw};
 expect(pendingOperations(storage,scope,a)).toEqual([expect.objectContaining({requestKey:uuid,recoveryOnly:true,to:'/g/'+a+'/me/legacy-operation-results/'+uuid})]);
});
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
