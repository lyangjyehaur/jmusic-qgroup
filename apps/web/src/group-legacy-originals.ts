import type {PageBinding} from './page-binding';
import {draftKeyIdentity} from './group-draft-key';
import {LegacyPageDraftEnvelope} from './page-draft';
import {legacyDraftRequest} from './group-legacy-drafts';
import {pendingOperations} from './pending-operations';
import {activityAccessDraftRoute} from './activity-access-record';
import {animeDraftRoute} from './anime-record';
import {listDurableDrafts,listDurableVersions,deviceDraftEpoch,openDraft,adoptLegacyDraft,adoptLegacyDraftVersion,type DraftVersion} from './draft-store';
import type {GroupLegacyBrowserSource} from '@qgroup/contracts';
import type {z} from 'zod';

type Source=NonNullable<z.infer<typeof GroupLegacyBrowserSource>>;
type Original={id:string;key:string;raw:string;versionId?:string};
export type GroupLegacyOriginal=Original&{label:string;wrapped:string;input:ReturnType<typeof legacyDraftRequest>|undefined;problem:string};
/** Only reviewed group forms are read. Account forms, PINs and recovery secrets
 * remain owned by their original protocols. Navigation preference is unused. */
export function isLegacyGroupOriginalKey(key:string,scope:string){
 if(!/^[a-f0-9]{64}$/.test(scope)||key.startsWith('qgroup:rebuild:group:'))return false;
 if(activityAccessDraftRoute(key,scope)||animeDraftRoute(key,scope))return true;
 return key==='qgroup:rebuild:music:v1:'+scope||
  new RegExp('^qgroup:rebuild:music:(fields|contact):v1:'+scope+':[0-9]+:[^:]{1,80}$').test(key)||
  new RegExp('^qgroup:rebuild:music:entries:v1:'+scope+':(?:new|[^:]{1,80}:(?:update|delete))$').test(key)||
  new RegExp('^qgroup:rebuild:music:welcome:v1:'+scope+':[0-9]+$').test(key)||
  new RegExp('^qgroup:rebuild:activity-draft:(?:(?:arrangements|registration|consent|lifecycle|invitations|claims|delegation|attendance|finance|settlement|rooms|playlist|poll-create|poll-vote|poll-manage):)?v1:'+scope+':.+$').test(key);
}
export function originalGroupDrafts(source:Source,scope:string,originals:Original[],groupRecords:Pick<DraftVersion,'key'|'raw'>[],requestKey?:string):GroupLegacyOriginal[]{
 const imported=new Set<string>();
 for(const row of groupRecords){
  try{
   const value=LegacyPageDraftEnvelope.parse(JSON.parse(row.raw)),key=draftKeyIdentity(row.key);
   if(key.groupId===source.groupId&&value.groupId===source.groupId&&value.accountScope===scope&&value.namespace===source.namespace&&value.sourceId===source.sourceId&&value.sourceDigest===source.sourceDigest)imported.add(JSON.stringify([key.key,value.raw]));
  }catch{/* Other or damaged group drafts cannot hide an original. */}
 }
 const seen=new Set<string>();
 return originals.flatMap<GroupLegacyOriginal>(row=>{
  if(!isLegacyGroupOriginalKey(row.key,scope))return [];
  const identity=JSON.stringify([row.key,row.raw]);if(seen.has(identity)||imported.has(identity))return [];
  const operation=pendingOperations({length:1,key:()=>row.key,getItem:()=>row.raw},scope)[0];
  if(!operation||requestKey&&operation.requestKey!==requestKey)return [];
  seen.add(identity);
  const wrapped=JSON.stringify(LegacyPageDraftEnvelope.parse({version:'legacy_group_page_draft_v1',groupId:source.groupId,accountScope:scope,sourceId:source.sourceId,sourceDigest:source.sourceDigest,namespace:'rebuild_v2',raw:row.raw}));
  try{return [{...row,label:operation.label,wrapped,input:legacyDraftRequest('qgroup:rebuild:group:'+source.groupId+':'+row.key.slice('qgroup:rebuild:'.length),wrapped,scope,source.groupId),problem:''}];}
  catch(e){return [{...row,label:operation.label,wrapped,input:undefined,problem:e instanceof Error?e.message:'無法讀取舊操作；請下載原稿保全'}];}
 });
}
async function memberSource(page:PageBinding,memberScope:string|null){
 page.assertCurrent();if(!memberScope||memberScope!==page.client.authorityScope)return null;
 const source=await page.http.requestContract('GET /api/v2/me/legacy-browser/source',{query:{namespace:'rebuild_v2',groupId:page.client.id},cache:'no-store'});
 page.assertCurrent();if(!source)return null;
 if(source.groupId!==page.client.id||source.scope!==memberScope)throw Error('群資格或舊原稿來源已變更；原稿仍保留');
 return source;
}
/** A missing source or wrong group returns before reading any unscoped payload. */
export async function readOriginalGroupDrafts(page:PageBinding,memberScope:string|null,groupRecords:Pick<DraftVersion,'key'|'raw'>[],requestKey?:string){
 const epoch=await deviceDraftEpoch(),source=await memberSource(page,memberScope);if(!source)return [];
 const scope=page.client.accountScope;if(!scope)throw Error('無法核對原稿帳號；原稿仍保留');
 const [saved,versions]=await Promise.all([listDurableDrafts(scope),listDurableVersions(scope)]);
 page.assertCurrent();const originals:Original[]=[...saved.map(row=>({...row,id:'original-active:'+row.key})),...versions.map(row=>({...row,id:'original-version:'+row.id,versionId:row.id}))];
 for(let i=0;i<sessionStorage.length;i++){
  const key=sessionStorage.key(i);if(!key||!isLegacyGroupOriginalKey(key,scope))continue;
  const raw=sessionStorage.getItem(key);if(raw!==null)originals.push({id:'original-session:'+key,key,raw});
 }
 if(await deviceDraftEpoch()!==epoch)throw Error('本機原稿已因登出清除；請重新讀取');page.assertCurrent();
 return originalGroupDrafts(source,scope,originals,groupRecords,requestKey);
}
/** Explicit local adoption never accepts an invitation or replays a command. */
export async function preserveOriginalGroupDraft(row:GroupLegacyOriginal,page:PageBinding,memberScope:string|null){
 if(!row.input)throw Error('此舊操作尚無可核對的協議；請下載原稿保全');
 const source=await memberSource(page,memberScope),envelope=LegacyPageDraftEnvelope.parse(JSON.parse(row.wrapped));
 if(!source||source.sourceId!==envelope.sourceId||source.sourceDigest!==envelope.sourceDigest||source.groupId!==envelope.groupId)throw Error('舊原稿來源已變更；原稿仍保留');
 const scope=page.client.accountScope;if(!scope)throw Error('無法核對原稿帳號；原稿仍保留');
 const target=page.client.draftKey(row.key);legacyDraftRequest(target,row.wrapped,scope,page.client.id);
 const current=await openDraft(row.key,scope);page.assertCurrent();
 if(row.versionId)await adoptLegacyDraftVersion(current.handle,row.versionId,row.raw,target,row.wrapped,page.assertCurrent);
 else{
  if(current.raw!==row.raw)throw Error('其他分頁已更新原稿；請重新讀取後核對');
  await adoptLegacyDraft(current.handle,row.raw,target,row.wrapped,page.assertCurrent);
 }
 page.assertCurrent();
}
