import {test,expect} from '@playwright/test';
import {build} from 'esbuild';
import {createServer,type Server} from 'node:http';
import {fileURLToPath} from 'node:url';
import type * as Store from '../src/draft-store';
import type {groupDraftKey} from '../src/group-draft-key';
declare global {interface Window {qgroupStore:typeof Store;qgroupKey:typeof groupDraftKey}}
let server:Server,origin:string;
test.beforeAll(async()=>{
 const bundled=await build({stdin:{contents:"import * as store from './apps/web/src/draft-store'; import {groupDraftKey} from './apps/web/src/group-draft-key'; Object.assign(window,{qgroupStore:store,qgroupKey:groupDraftKey});",resolveDir:fileURLToPath(new URL('../../..',import.meta.url)),loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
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
  const ha=await store.saveDraft(first.handle,'{"group":"A"}'),hb=await store.saveDraft(second.handle,'{"group":"B"}');
  await store.saveDraft(ha,'{"group":"A revised"}',true);
  let rejected=false;try{await store.retireDraft(hb,'{"group":"B"}',{key:ka,raw:'{"group":"foreign"}'});}catch{rejected=true;}
  return {initial:[first.raw,second.raw],a:(await store.listDurableDrafts(scope,a)).map(r=>r.raw),b:(await store.listDurableDrafts(scope,b)).map(r=>r.raw),versionsA:(await store.listDurableVersions(scope,a)).map(r=>r.raw),versionsB:(await store.listDurableVersions(scope,b)).map(r=>r.raw),ungrouped:await store.listDurableDrafts(scope),legacy:sessionStorage.getItem(legacy),rejected};
 });
 expect(result).toEqual({initial:[null,null],a:['{"group":"A revised"}'],b:['{"group":"B"}'],versionsA:['{"group":"A"}'],versionsB:[],ungrouped:[],legacy:'{"legacy":"original"}',rejected:true});
});

test('fences delayed group and music writes without deleting another group or private account library',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),music='qgroup:rebuild:music:v1:'+scope,activity='qgroup:rebuild:activity-draft:finance:v1:'+scope+':event';
  const ka=window.qgroupKey(music,scope,a),kb=window.qgroupKey(music,scope,b),activityA=window.qgroupKey(activity,scope,a),privateKey='qgroup:rebuild:personal-songs:v1:'+scope;
  const ha=await s.openDraft(ka,scope),hb=await s.openDraft(kb,scope),empty=await s.openDraft(activityA,scope),privateHandle=await s.openDraft(privateKey,scope);
  await s.saveDraft(ha.handle,'{"A":true}');const savedB=await s.saveDraft(hb.handle,'{"B":true}');await s.saveDraft(privateHandle.handle,'{"private":true}');
  await s.clearDurableDrafts(scope,a);
  let musicExpired=false,groupExpired=false;
  try{await s.saveDraft(ha.handle,'{"late":"music"}');}catch(e){musicExpired=e instanceof s.DraftExpired;}
  await s.clearDurableGroupDrafts(scope,a);
  try{await s.saveDraft(empty.handle,'{"late":"activity"}');}catch(e){groupExpired=e instanceof s.DraftExpired;}
  await s.saveDraft(savedB,'{"B":"still usable"}');
  return {musicExpired,groupExpired,a:await s.listDurableDrafts(scope,a),b:(await s.listDurableDrafts(scope,b)).map(r=>r.raw),private:(await s.listDurableDrafts(scope)).map(r=>r.raw)};
 });
 expect(result).toEqual({musicExpired:true,groupExpired:true,a:[],b:['{"B":"still usable"}'],private:['{"private":true}']});
});

test('global account music erasure and logout fence every registered group, including empty drafts',async({page})=>{
 const result=await page.evaluate(async()=>{
  const s=window.qgroupStore,scope='a'.repeat(64),a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),music='qgroup:rebuild:music:v1:'+scope;
  const ha=await s.openDraft(window.qgroupKey(music,scope,a),scope),hb=await s.openDraft(window.qgroupKey(music,scope,b),scope);
  await s.clearDurableDrafts(scope);let expired=0;
  for(const h of [ha,hb])try{await s.saveDraft(h.handle,'{"late":true}');}catch(e){if(e instanceof s.DraftExpired)expired++;}
  const newB=await s.openDraft(window.qgroupKey('qgroup:rebuild:activity-draft:finance:v1:'+scope+':event',scope,b),scope);
  await s.clearDurableDrafts();let logout=false;
  try{await s.saveDraft(newB.handle,'{"late":"logout"}');}catch(e){logout=e instanceof s.DraftExpired;}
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
  try{await s.saveDraft(ha.handle,'{"late":"admin A"}');}catch(e){if(e instanceof s.DraftExpired)expired++;}
  await s.saveDraft(hb.handle,'{"admin B":"usable"}');await s.saveDraft(member.handle,'{"member A":"usable"}');
  await s.clearDurableAdminDrafts(scope);
  try{await s.saveDraft(hb.handle,'{"late":"admin B"}');}catch(e){if(e instanceof s.DraftExpired)expired++;}
  return {expired,a:(await s.listDurableDrafts(scope,a)).map(r=>r.raw),b:await s.listDurableDrafts(scope,b)};
 });
 expect(result).toEqual({expired:2,a:['{"member A":"usable"}'],b:[]});
});
