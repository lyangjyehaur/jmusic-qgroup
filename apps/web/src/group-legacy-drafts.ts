import type {PageBinding} from './page-binding';
import {openDraft,listDurableDrafts,adoptLegacyDraft,type DraftVersion} from './draft-store';
import {draftKeyIdentity} from './group-draft-key';
import {encodePageDraft,LegacyPageDraftEnvelope,isLegacyPageDraft} from './page-draft';
import {z} from 'zod';
import {GroupLegacyRequestCheck} from '@qgroup/contracts';
import {groupPagePath} from '@qgroup/domain/group-navigation';
import {activityAccessDraftRoute,PendingActivityAccess} from './activity-access-record';
export function legacyArchiveResolved(key:string,raw:string,versions:DraftVersion[]){
 if(!isLegacyPageDraft(raw))return false;
 return versions.some(v=>v.key===key&&v.raw===raw&&v.reason==='原操作結果已確認');
}
export function legacyDraftRecoveryPath(raw:string|null,groupId:string|undefined){
 if(!groupId||!isLegacyPageDraft(raw))return undefined;
 try{const value=LegacyPageDraftEnvelope.parse(JSON.parse(raw!));if(value.groupId!==groupId)return groupPagePath(groupId,'/me/legacy-operation-results');const original=JSON.parse(value.raw),pending=original?.pending===undefined?PendingActivityAccess.parse(original):z.object({key:z.string().uuid()}).passthrough().parse(original.pending);return groupPagePath(value.groupId,'/me/legacy-operation-results/'+pending.key);}catch{return groupPagePath(groupId,'/me/legacy-operation-results');}
}
/** Original paths come from the reviewed local key; no stored URL is trusted. */
export function legacyDraftRequest(key:string,raw:string,scope:string,groupId:string){
 const envelope=LegacyPageDraftEnvelope.parse(JSON.parse(raw)),identity=draftKeyIdentity(key);
 if(envelope.accountScope!==scope||envelope.groupId!==groupId||identity.groupId!==groupId)throw Error('舊原稿帳號或群組不符');
 const access=activityAccessDraftRoute(identity.key,scope);
 if(access){
  const pending=PendingActivityAccess.parse(JSON.parse(envelope.raw));
  return GroupLegacyRequestCheck.parse({namespace:envelope.namespace,sourceId:envelope.sourceId,sourceDigest:envelope.sourceDigest,requestKey:pending.key,method:'POST',path:'/api/v2'+access.path+'/accept',data:pending.input});
 }
 const pending=z.object({key:z.string().uuid(),input:z.record(z.string(),z.unknown()),kind:z.string().optional(),path:z.string().optional(),id:z.string().optional(),personId:z.string().optional(),claimId:z.string().optional(),target:z.string().optional(),itemId:z.string().optional()}).passthrough().parse(JSON.parse(envelope.raw).pending);
 let method:'POST'|'PUT'='POST',path:string;
 const activity=new RegExp('^qgroup:rebuild:activity-draft:(arrangements:)?v1:'+scope+':(.+)$').exec(identity.key),poll=new RegExp('^qgroup:rebuild:activity-draft:poll-(create|vote|manage):v1:'+scope+':([^:]+)$').exec(identity.key);
 const operation=new RegExp('^qgroup:rebuild:activity-draft:(registration|consent|lifecycle|attendance|finance|settlement|rooms|playlist):v1:'+scope+':([^:]+)(?::(manage|signup))?$').exec(identity.key);
 const authority=new RegExp('^qgroup:rebuild:activity-draft:(invitations|claims|delegation):v1:'+scope+':([^:]+):(manage|issue|accept:[A-Za-z0-9_-]{32}|request:[A-Za-z0-9_-]{32})$').exec(identity.key);
 if(activity){
  const id=activity[2]!;
  if(pending.kind==='create')path='/api/v2/activities/drafts';
  else if(pending.kind==='save'){method='PUT';path='/api/v2/activities/'+encodeURIComponent(id)+(activity[1]?'/arrangements':'/draft');}
  else if(['publish','remove'].includes(pending.kind??''))path='/api/v2/activities/'+encodeURIComponent(id)+'/draft/'+pending.kind;
  else throw Error('此舊操作尚無可核對的協議；原稿保留');
 }else if(authority){
  const base='/api/v2/activities/'+encodeURIComponent(authority[2]!),mode=authority[3]!,token=mode.split(':')[1];
  if(authority[1]==='invitations'&&pending.kind==='issue'&&mode==='issue')path=base+'/invitations';
  else if(authority[1]==='invitations'&&pending.kind==='accept'&&mode.startsWith('accept:'))path=base+'/invitations/'+token+'/accept';
  else if(authority[1]==='claims'&&pending.kind==='issue'&&mode==='manage')path=base+'/claims';
  else if(authority[1]==='claims'&&pending.kind==='decide'&&pending.claimId&&mode==='manage')path=base+'/claims/'+encodeURIComponent(pending.claimId);
  else if(authority[1]==='claims'&&pending.kind==='request'&&mode.startsWith('request:'))path=base+'/claims/preview/'+token+'/request';
  else if(authority[1]==='delegation'&&pending.kind==='invite'&&mode==='manage')path=base+'/delegation/invitations';
  else if(authority[1]==='delegation'&&pending.kind==='accept'&&mode.startsWith('accept:'))path=base+'/delegation/preview/'+token+'/accept';
  else if(authority[1]==='delegation'&&pending.kind==='revoke'&&pending.itemId&&['invitations','roles'].includes(pending.target??'')&&mode==='manage')path=base+'/delegation/'+pending.target+'/'+encodeURIComponent(pending.itemId)+'/revoke';
  else throw Error('舊邀請操作目標不符；原稿保留');
 }else if(operation){
  const base='/api/v2/activities/'+encodeURIComponent(operation[2]!);
  if(operation[1]==='registration'){
   if(pending.kind==='signup'&&operation[3]==='signup')path=base+'/registration';
   else if(pending.kind==='person'&&pending.personId&&operation[3]==='manage')path=base+'/attendees/'+encodeURIComponent(pending.personId)+'/registration';
   else throw Error('舊報名操作目標不符；原稿保留');
  }else if(operation[1]==='consent'&&pending.personId)path=base+'/attendees/'+encodeURIComponent(pending.personId)+'/conditions';
  else if(operation[1]==='attendance'){
   if(pending.kind==='onsite')path=base+'/onsite';
   else if(pending.kind==='observe'&&pending.personId)path=base+'/attendance/'+encodeURIComponent(pending.personId);
   else throw Error('舊出席操作目標不符；原稿保留');
  }else if(['lifecycle','finance','settlement','rooms','playlist'].includes(operation[1]!))path=base+'/'+operation[1];
  else throw Error('此舊操作尚無可核對的協議；原稿保留');
 }else if(poll){path=poll[1]==='create'?'/api/v2/time-polls':'/api/v2/time-polls/'+encodeURIComponent(poll[2]!)+(poll[1]==='vote'?'/votes':'/manage');}
 else if(identity.key==='qgroup:rebuild:music:v1:'+scope){method='PUT';path='/api/v2/me/music';}
 else if(identity.key.startsWith('qgroup:rebuild:music:fields:v1:'+scope+':')){method='PUT';path='/api/v2/me/music/fields';}
 else if(identity.key.startsWith('qgroup:rebuild:music:contact:v1:'+scope+':')){method='PUT';path='/api/v2/me/music/contact';}
 else if(new RegExp('^qgroup:rebuild:music:entries:v1:'+scope+':(?:new|[^:]+:(?:update|delete))$').test(identity.key))path='/api/v2/me/music/entries';
 else if(identity.key.startsWith('qgroup:rebuild:anime-draft:v1:'+scope+':')){
  const id=identity.key.slice(('qgroup:rebuild:anime-draft:v1:'+scope+':').length);
  if(pending.path==='create'&&id==='new')path='/api/v2/anime';
  else if(pending.path==='entry'&&pending.id===id)path='/api/v2/anime/'+encodeURIComponent(id);
  else if(pending.path==='mine')path='/api/v2/me/anime';
  else throw Error('此舊操作尚無可核對的協議；原稿保留');
 }
 else if(identity.key.startsWith('qgroup:rebuild:music:welcome:v1:'+scope+':')){
  if(pending.kind==='onboarding')path='/api/v2/me/onboarding';
  else if(pending.kind==='selections'){method='PUT';path='/api/v2/me/music';}
  else if(pending.kind==='entry')path='/api/v2/me/music/entries';
  else if(pending.kind==='anime')path='/api/v2/me/anime';
  else throw Error('此舊操作尚無可核對的協議；原稿保留');
 }
 else throw Error('此舊操作尚無可核對的協議；原稿保留');
 return GroupLegacyRequestCheck.parse({namespace:envelope.namespace,sourceId:envelope.sourceId,sourceDigest:envelope.sourceDigest,requestKey:pending.key,method,path,data:pending.input});
}
/** Shared-account and old administrator records retain their own protocols.
 * No unscoped record is assigned using a navigation preference. The source read
 * uses captured membership authority even when the page owns a token scope. */
export async function openPageDraft<T>(key:string,scope:string,page:PageBinding|undefined,parse:(raw:string)=>T,pending:(value:T)=>boolean,memberScope:string|null=page?.client.authorityScope??null){
 if(!page)return openDraft(key,scope);page.assertCurrent();
 const identity=draftKeyIdentity(key),originalKey=identity.key;
 if(identity.groupId!==page.client.id||scope!==page.client.accountScope)throw Error('原稿群組或帳號不符');
 if(!/^qgroup:rebuild:(?:activity-draft:|anime-draft:v1:|music:(?:v1:|fields:|contact:|entries:|welcome:))/.test(originalKey))return openDraft(key,scope);
 if(!memberScope)return openDraft(key,scope);
 const rows=await listDurableDrafts(scope),stored=rows.find(row=>row.key===originalKey)?.raw,session=sessionStorage.getItem(originalKey);
 page.assertCurrent();if(stored===undefined&&session===null)return openDraft(key,scope);
 const source=await page.http.requestContract('GET /api/v2/me/legacy-browser/source',{query:{namespace:'rebuild_v2',groupId:page.client.id},cache:'no-store'});
 page.assertCurrent();if(!source)return openDraft(key,scope);
 if(source.groupId!==page.client.id)throw Error('舊原稿來源群組不符');
 if(source.scope!==memberScope)throw Error('群資格已變更；舊原稿仍保留');
 const old=await openDraft(originalKey,scope);page.assertCurrent();if(old.raw===null)return openDraft(key,scope);
 const value=parse(old.raw),raw=pending(value)?JSON.stringify(LegacyPageDraftEnvelope.parse({version:'legacy_group_page_draft_v1',groupId:source.groupId,accountScope:scope,sourceId:source.sourceId,sourceDigest:source.sourceDigest,namespace:'rebuild_v2',raw:old.raw})):encodePageDraft(old.raw,page);
 await adoptLegacyDraft(old.handle,old.raw,key,raw,page.assertCurrent);page.assertCurrent();return openDraft(key,scope);
}
