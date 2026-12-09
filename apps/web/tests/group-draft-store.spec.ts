import {test,expect} from '@playwright/test';
import {build} from 'esbuild';
import {createServer,type Server} from 'node:http';
import {fileURLToPath} from 'node:url';
import type * as Store from '../src/draft-store';
import type {groupDraftKey} from '../src/group-draft-key';
declare global {interface Window {qgroupStore:typeof Store;qgroupKey:typeof groupDraftKey;qgroupPayload:(handle:Store.DraftHandle,raw:string)=>string;qgroupUnwrap:(raw:string)=>string}}
let server:Server,origin:string;
test.beforeAll(async()=>{
 const bundled=await build({stdin:{contents:"import * as store from './apps/web/src/draft-store'; import {groupDraftKey} from './apps/web/src/group-draft-key'; Object.assign(window,{qgroupStore:store,qgroupKey:groupDraftKey,qgroupPayload:(h,raw)=>h.groupId?JSON.stringify({version:'group_page_draft_v1',groupId:h.groupId,accountScope:h.scope,authorityScope:'b'.repeat(64),raw}):raw,qgroupUnwrap:raw=>JSON.parse(raw).version==='group_page_draft_v1'?JSON.parse(raw).raw:raw});",resolveDir:fileURLToPath(new URL('../../..',import.meta.url)),loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
 server=createServer((request,response)=>{
  response.setHeader('Cache-Control','no-store');
  if(request.url==='/store.js'){response.setHeader('Content-Type','text/javascript');response.end(bundled.outputFiles[0]!.text);}
  else{response.setHeader('Content-Type','text/html');response.end('<!doctype html><script type="module" src="/store.js"></script>');}
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=server.address();if(!address||typeof address==='string')throw Error('Missing isolated test address');origin='http://127.0.0.1:'+address.port;
});
test.afterAll(async()=>{if(server)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));});
test.beforeEach(async({page})=>{await page.goto(origin);await page.waitForFunction(()=>!!window.qgroupStore);});

test('separates same-account drafts, versions and legacy session sources across two groups',async({page})=>{
 const result=await page.evaluate(async()=>{
  const store=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),legacy='qgroup:rebuild:music:v1:'+scope;
  sessionStorage.setItem(legacy,'{"legacy":"original"}');
  const ka=window.qgroupKey(legacy,scope,a),kb=window.qgroupKey(legacy,scope,b);
  const first=await store.openDraft(ka,scope),second=await store.openDraft(kb,scope);
  const ha=await store.saveDraft(first.handle,window.qgroupPayload(first.handle,'{"group":"A"}')),hb=await store.saveDraft(second.handle,window.qgroupPayload(second.handle,'{"group":"B"}'));
  await store.saveDraft(ha,window.qgroupPayload(ha,'{"group":"A revised"}'),true);
  let rejected=false;try{await store.retireDraft(hb,window.qgroupPayload(hb,'{"group":"B"}'),{key:ka,raw:window.qgroupPayload(ha,'{"group":"foreign"}')});}catch{rejected=true;}
  return {initial:[first.raw,second.raw],a:(await store.listDurableDrafts(scope,a)).map(r=>window.qgroupUnwrap(r.raw)),b:(await store.listDurableDrafts(scope,b)).map(r=>window.qgroupUnwrap(r.raw)),versionsA:(await store.listDurableVersions(scope,a)).map(r=>window.qgroupUnwrap(r.raw)),versionsB:(await store.listDurableVersions(scope,b)).map(r=>window.qgroupUnwrap(r.raw)),ungrouped:await store.listDurableDrafts(scope),legacy:sessionStorage.getItem(legacy),rejected};
 });
 expect(result).toEqual({initial:[null,null],a:['{"group":"A revised"}'],b:['{"group":"B"}'],versionsA:['{"group":"A"}'],versionsB:[],ungrouped:[],legacy:'{"legacy":"original"}',rejected:true});
});

test('fences delayed group and music writes without deleting another group or private account library',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),music='qgroup:rebuild:music:v1:'+scope,activity='qgroup:rebuild:activity-draft:finance:v1:'+scope+':event';
  const ka=window.qgroupKey(music,scope,a),kb=window.qgroupKey(music,scope,b),activityA=window.qgroupKey(activity,scope,a),privateKey='qgroup:rebuild:personal-songs:v1:'+scope;
  const ha=await s.openDraft(ka,scope),hb=await s.openDraft(kb,scope),empty=await s.openDraft(activityA,scope),privateHandle=await s.openDraft(privateKey,scope);
  await s.saveDraft(ha.handle,window.qgroupPayload(ha.handle,'{"A":true}'));const savedB=await s.saveDraft(hb.handle,window.qgroupPayload(hb.handle,'{"B":true}'));await s.saveDraft(privateHandle.handle,window.qgroupPayload(privateHandle.handle,'{"private":true}'));
  await s.clearDurableDrafts(scope,a);
  let musicExpired=false,groupExpired=false;
  try{await s.saveDraft(ha.handle,window.qgroupPayload(ha.handle,'{"late":"music"}'));}catch(e){musicExpired=e instanceof s.DraftExpired;}
  await s.clearDurableGroupDrafts(scope,a);
  try{await s.saveDraft(empty.handle,window.qgroupPayload(empty.handle,'{"late":"activity"}'));}catch(e){groupExpired=e instanceof s.DraftExpired;}
  await s.saveDraft(savedB,window.qgroupPayload(savedB,'{"B":"still usable"}'));
  return {musicExpired,groupExpired,a:await s.listDurableDrafts(scope,a),b:(await s.listDurableDrafts(scope,b)).map(r=>window.qgroupUnwrap(r.raw)),private:(await s.listDurableDrafts(scope)).map(r=>window.qgroupUnwrap(r.raw))};
 });
 expect(result).toEqual({musicExpired:true,groupExpired:true,a:[],b:['{"B":"still usable"}'],private:['{"private":true}']});
});

test('global account music erasure and logout fence every registered group, including empty drafts',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),music='qgroup:rebuild:music:v1:'+scope;
  const ha=await s.openDraft(window.qgroupKey(music,scope,a),scope),hb=await s.openDraft(window.qgroupKey(music,scope,b),scope);
  await s.clearDurableDrafts(scope);let expired=0;
  for(const h of [ha,hb])try{await s.saveDraft(h.handle,window.qgroupPayload(h.handle,'{"late":true}'));}catch(e){if(e instanceof s.DraftExpired)expired++;}
  const newB=await s.openDraft(window.qgroupKey('qgroup:rebuild:activity-draft:finance:v1:'+scope+':event',scope,b),scope);
  await s.clearDurableDrafts();let logout=false;
  try{await s.saveDraft(newB.handle,window.qgroupPayload(newB.handle,'{"late":"logout"}'));}catch(e){logout=e instanceof s.DraftExpired;}
  return {expired,logout};
 });
 expect(result).toEqual({expired:2,logout:true});
});

test('separates administrator revocation from other groups and member drafts',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),admin='qgroup:rebuild:admin-bot:v1:'+scope+':'+'b'.repeat(64);
  const ha=await s.openDraft(window.qgroupKey(admin,scope,a),scope),hb=await s.openDraft(window.qgroupKey(admin,scope,b),scope);
  const memberKey=window.qgroupKey('qgroup:rebuild:music:v1:'+scope,scope,a),member=await s.openDraft(memberKey,scope);
  await s.clearDurableAdminDrafts(scope,a);let expired=0;
  try{await s.saveDraft(ha.handle,window.qgroupPayload(ha.handle,'{"late":"admin A"}'));}catch(e){if(e instanceof s.DraftExpired)expired++;}
  await s.saveDraft(hb.handle,window.qgroupPayload(hb.handle,'{"admin B":"usable"}'));await s.saveDraft(member.handle,window.qgroupPayload(member.handle,'{"member A":"usable"}'));
  await s.clearDurableAdminDrafts(scope);
  try{await s.saveDraft(hb.handle,window.qgroupPayload(hb.handle,'{"late":"admin B"}'));}catch(e){if(e instanceof s.DraftExpired)expired++;}
  return {expired,a:(await s.listDurableDrafts(scope,a)).map(r=>window.qgroupUnwrap(r.raw)),b:await s.listDurableDrafts(scope,b)};
 });
 expect(result).toEqual({expired:2,a:['{"member A":"usable"}'],b:[]});
});

test('preserves exact group administration originals across revocation and confirmation while expiring old handles',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),group='g_'+'a'.repeat(32),authority='b'.repeat(64),key=window.qgroupKey('qgroup:rebuild:admin-user:v1:'+scope+':'+authority+':members',scope,group),raw=JSON.stringify({version:'group_page_draft_v1',groupId:group,accountScope:scope,authorityScope:authority,raw:' { "key" : "11111111-1111-4111-8111-111111111111", "input" : {"members":[{"userId":"self","revision":1,"role":"member","status":"active"}]} } '});
  const opened=await s.openDraft(key,scope),handle=await s.saveDraft(opened.handle,raw);await s.clearDurableAdminDrafts(scope,group);
  let expired=false;try{await s.saveDraft(handle,raw);}catch(e){expired=e instanceof s.DraftExpired;}
  const current=await s.openDraft(key,scope),envelope=JSON.parse(raw),resolved=JSON.stringify({...envelope,raw:JSON.stringify({...JSON.parse(envelope.raw),resolved:true})});
  await s.saveDraft(current.handle,resolved,true);return {expired,kept:current.raw===raw,versions:(await s.listDurableVersions(scope,group)).map(row=>row.raw),current:(await s.listDurableDrafts(scope,group)).map(row=>row.raw),raw};
 });
 expect(result.expired).toBe(true);expect(result.kept).toBe(true);expect(result.versions).toEqual([result.raw]);expect(JSON.parse(result.current[0]!).authorityScope).toBe('b'.repeat(64));
});

test('adopts exact legacy bytes atomically, preserves conflicts and fences stale original tabs',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),key='qgroup:rebuild:music:v1:'+scope,target=window.qgroupKey(key,scope,a),raw=' { "pending": {"key":"11111111-1111-4111-8111-111111111111","input":{}}, "value":"原稿" } ';
  const opened=await s.openDraft(key,scope),source=await s.saveDraft(opened.handle,raw),wrapped=JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'c'.repeat(64),namespace:'rebuild_v2',raw});
  await s.adoptLegacyDraft(source,raw,target,wrapped,()=>{});
  let stale=false;try{await s.saveDraft(source,'{"late":"old tab"}');}catch(e){stale=e instanceof s.DraftConflict;}
  const current=await s.openDraft(target,scope);await s.retireDraft(current.handle,wrapped,undefined,true);
  return {stale,old:(await s.openDraft(key,scope)).raw,current:(await s.openDraft(target,scope)).raw,originals:(await s.listDurableVersions(scope)).map(r=>r.raw),groupVersions:(await s.listDurableVersions(scope,a)).map(r=>r.raw),raw,wrapped};
 });
 expect(result.stale).toBe(true);expect(result.old).toBeNull();expect(result.current).toBeNull();
 expect(result.originals).toContain(result.raw);expect(result.groupVersions).toEqual([result.wrapped]);
});

test('retains an existing destination and archives the old pending draft with its source proof',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),key='qgroup:rebuild:music:v1:'+scope,target=window.qgroupKey(key,scope,a),raw='{"value":"old"}';
  const opened=await s.openDraft(key,scope),source=await s.saveDraft(opened.handle,raw),destination=await s.openDraft(target,scope),current=window.qgroupPayload(destination.handle,'{"value":"current"}');await s.saveDraft(destination.handle,current);
  const imported=JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'c'.repeat(64),namespace:'rebuild_v2',raw});
  await s.adoptLegacyDraft(source,raw,target,imported,()=>{});
  return {raw:(await s.openDraft(target,scope)).raw,versions:(await s.listDurableVersions(scope,a)).map(r=>r.raw),original:(await s.openDraft(key,scope)).raw,current,imported};
 });
 expect(result.raw).toBe(result.current);expect(result.versions).toEqual([result.imported]);expect(result.original).toBeNull();
});

test('rejects source races, authority changes and erasure during legacy adoption without partial writes',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),key='qgroup:rebuild:music:v1:'+scope,target=window.qgroupKey(key,scope,a),raw='{"value":"original"}';
  const opened=await s.openDraft(key,scope),source=await s.saveDraft(opened.handle,raw),wrapped=JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'c'.repeat(64),namespace:'rebuild_v2',raw});
  let changed=false;try{await s.adoptLegacyDraft(source,raw,target,wrapped,()=>{throw Error('authority changed');});}catch{changed=true;}
  const afterAuthority=(await s.openDraft(key,scope)).raw;
  const newer=await s.saveDraft(source,'{"value":"other tab"}');let conflict=false;try{await s.adoptLegacyDraft(source,raw,target,wrapped,()=>{});}catch(e){conflict=e instanceof s.DraftConflict;}
  await s.clearDurableGroupDrafts(scope,a);let erased=false;try{await s.adoptLegacyDraft(newer,'{"value":"other tab"}',target,wrapped,()=>{});}catch(e){erased=e instanceof s.DraftExpired;}
  return {changed,afterAuthority,conflict,erased,group:await s.listDurableDrafts(scope,a),versions:await s.listDurableVersions(scope,a),original:(await s.openDraft(key,scope)).raw};
 });
 expect(result).toEqual({changed:true,afterAuthority:'{"value":"original"}',conflict:true,erased:true,group:[],versions:[],original:'{"value":"other tab"}'});
});

test('adopts a historical original once while preserving both active inputs and rejecting changed version bytes',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),key='qgroup:rebuild:music:v1:'+scope,target=window.qgroupKey(key,scope,a),raw='{"pending":{"key":"11111111-1111-4111-8111-111111111111","input":{}}}';
  const original=await s.openDraft(key,scope),first=await s.saveDraft(original.handle,raw);await s.saveDraft(first,'{"value":"active original"}',true);const source=(await s.openDraft(key,scope)).handle,version=(await s.listDurableVersions(scope))[0]!;
  const destination=await s.openDraft(target,scope),current=window.qgroupPayload(destination.handle,'{"value":"active group"}');await s.saveDraft(destination.handle,current);
  const wrapped=JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'c'.repeat(64),namespace:'rebuild_v2',raw});
  let changed=false;try{await s.adoptLegacyDraftVersion(source,version.id,raw+' ',target,wrapped,()=>{});}catch{changed=true;}
  await s.adoptLegacyDraftVersion(source,version.id,raw,target,wrapped,()=>{});await s.adoptLegacyDraftVersion(source,version.id,raw,target,wrapped,()=>{});
  return {changed,original:(await s.openDraft(key,scope)).raw,group:(await s.openDraft(target,scope)).raw,versions:(await s.listDurableVersions(scope,a)).map(v=>v.raw),current,wrapped};
 });
 expect(result.changed).toBe(true);expect(result.original).toBe('{"value":"active original"}');expect(result.group).toBe(result.current);expect(result.versions).toEqual([result.wrapped]);
});

test('historical adoption refuses authority loss and group or device erasure without seeding a target',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),key='qgroup:rebuild:music:v1:'+scope,target=window.qgroupKey(key,scope,a),raw='{"pending":{"key":"11111111-1111-4111-8111-111111111111","input":{}}}';
  const original=await s.openDraft(key,scope),first=await s.saveDraft(original.handle,raw);await s.saveDraft(first,'{"value":"active original"}',true);const source=(await s.openDraft(key,scope)).handle,version=(await s.listDurableVersions(scope))[0]!;
  const wrapped=JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'c'.repeat(64),namespace:'rebuild_v2',raw});
  let authority=false,group=false,device=false;try{await s.adoptLegacyDraftVersion(source,version.id,raw,target,wrapped,()=>{throw Error('retired page');});}catch{authority=true;}
  await s.clearDurableGroupDrafts(scope,a);try{await s.adoptLegacyDraftVersion(source,version.id,raw,target,wrapped,()=>{});}catch(e){group=e instanceof s.DraftExpired;}
  await s.clearDurableDrafts();try{await s.adoptLegacyDraftVersion(source,version.id,raw,target,wrapped,()=>{});}catch(e){device=e instanceof s.DraftExpired;}
  return {authority,group,device,targets:await s.listDurableDrafts(scope,a)};
 });
 expect(result).toEqual({authority:true,group:true,device:true,targets:[]});
});

test('confirms a historical original without overwriting another active input and refuses a changed version',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),key='qgroup:rebuild:music:v1:'+scope,target=window.qgroupKey(key,scope,a),raw='{"pending":{"key":"11111111-1111-4111-8111-111111111111","input":{}}}';
  const original=await s.openDraft(key,scope),source=await s.saveDraft(original.handle,raw),opened=await s.openDraft(target,scope),current=window.qgroupPayload(opened.handle,'{"value":"current"}');await s.saveDraft(opened.handle,current);
  const wrapped=JSON.stringify({version:'legacy_group_page_draft_v1',groupId:a,accountScope:scope,sourceId:'original',sourceDigest:'c'.repeat(64),namespace:'rebuild_v2',raw});await s.adoptLegacyDraft(source,raw,target,wrapped,()=>{});
  const version=(await s.listDurableVersions(scope,a))[0]!,handle=(await s.openDraft(target,scope)).handle;
  let mismatch=false;try{await s.confirmLegacyDraftVersion(handle,version.id,JSON.stringify({...JSON.parse(wrapped),raw:'changed'}),()=>{});}catch(e){mismatch=e instanceof s.DraftConflict;}
  await s.confirmLegacyDraftVersion(handle,version.id,wrapped,()=>{});
  return {mismatch,current:(await s.openDraft(target,scope)).raw,expected:current,versions:(await s.listDurableVersions(scope,a)).map(v=>({raw:v.raw,reason:v.reason})),wrapped};
 });
 expect(result.mismatch).toBe(true);expect(result.current).toBe(result.expected);expect(result.versions).toContainEqual({raw:result.wrapped,reason:'原操作結果已確認'});
});
