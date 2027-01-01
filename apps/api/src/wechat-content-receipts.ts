import type {DB} from '@qgroup/database';
import {CreateBoard,SaveNickname,UpdateGroupNickname,PersonalSongCommand,MusicEntryCommand,SaveProfile,SaveMusicFields,
 CreateActivityDraft,SaveActivityDraft,PublishActivityDraft,PlanningCommand,SubmitRegistration,ChangeRegistration,PlaylistCommand} from '@qgroup/contracts';
import {z} from 'zod';
import {hash} from './security';
import {groupMutationSignature} from './group-security';
import {originalGroupSource} from './group-original-source';

/** Identify an already committed command, never return its result or authorize
 * replay here. The original handler still verifies its receipt and current access. */
export function hasWechatContentReceipt(db:DB,userId:string,key:unknown,method:string,path:string,body:unknown,groupId?:string):boolean {
 if(!z.string().uuid().safeParse(key).success)return false;
 let schema:z.ZodType|undefined,native:((input:unknown)=>string)|undefined,operation:string|undefined;
 if(method==='POST'&&path==='/api/v2/boards'){schema=CreateBoard;native=input=>'board-v1:'+hash(JSON.stringify(['create',input]));}
 if(method==='PUT'&&path==='/api/v2/me/profile'){schema=groupId?UpdateGroupNickname:SaveNickname;operation='PUT me/profile';native=input=>hash('v2:PUT:'+path+':'+JSON.stringify(input));}
 if(method==='POST'&&path==='/api/v2/me/songs'){schema=PersonalSongCommand;native=input=>hash('v2:POST:'+path+':'+JSON.stringify(input));}
 if(method==='POST'&&path==='/api/v2/me/music/entries'){schema=MusicEntryCommand;operation='POST me/music/entries';native=input=>hash('v2:music-entries:'+JSON.stringify(input));}
 if(method==='PUT'&&['/api/v2/me/music','/api/v2/me/music/fields'].includes(path)){schema=path.endsWith('/fields')?SaveMusicFields:SaveProfile;operation='PUT '+path.slice('/api/v2/'.length);native=input=>hash('v2:PUT:'+path+':'+JSON.stringify(input));}
 const draft=/^\/api\/v2\/activities\/([^/]+)\/draft(?:\/(publish))?$/.exec(path);
 if(method==='POST'&&path==='/api/v2/activities/drafts'||draft&&(method==='PUT'&&!draft[2]||method==='POST'&&draft[2]==='publish')){
  schema=!draft?CreateActivityDraft:draft[2]?PublishActivityDraft:SaveActivityDraft;
  operation='activity:'+(!draft?'create':draft[2]?'publish':'draft')+':'+(draft?decodeURIComponent(draft[1]!):'');
  const nativePath=draft?'/api/v2/activities/'+decodeURIComponent(draft[1]!)+'/draft'+(draft[2]?'/publish':''):path;
  native=input=>'activity-draft:'+hash('v2:'+method+':'+nativePath+':'+JSON.stringify(input));
 }
 if(method==='POST'&&path==='/api/v2/activity-plans'){
  schema=PlanningCommand;operation='activity-plans';groupId??=originalGroupSource(db)?.groupId;
 }
 const registration=/^\/api\/v2\/activities\/([^/]+)\/(?:attendees\/([^/]+)\/)?registration$/.exec(path);
 if(method==='POST'&&registration){
  schema=registration[2]?ChangeRegistration:SubmitRegistration;
  const id=decodeURIComponent(registration[1]!),person=registration[2]?decodeURIComponent(registration[2]):'';
  const parsed=schema.safeParse(body);if(!parsed.success)return false;
  const action=person?(parsed.data as z.infer<typeof ChangeRegistration>).action:'signup';
  operation='registration:'+id+':'+person+':'+action;
  native=input=>'activity-registration:'+encodeURIComponent(id)+':'+encodeURIComponent(person)+':'+action+':'+hash(JSON.stringify(input));
 }
 const playlist=/^\/api\/v2\/activities\/([^/]+)\/playlist$/.exec(path);
 if(method==='POST'&&playlist){
  schema=PlaylistCommand;const id=decodeURIComponent(playlist[1]!);operation='playlist:'+id;
  native=input=>'playlist:'+hash(JSON.stringify({id,input}));
 }
 if(!schema)return false;
 const parsed=schema.safeParse(body);if(!parsed.success)return false;
 if(groupId){
  if(!operation)return false;
  const prior=db.prepare('SELECT signature,response_status FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,userId,key) as {signature:string;response_status:number}|undefined;
  return !!prior&&prior.response_status>=200&&prior.response_status<300&&prior.signature===groupMutationSignature(groupId,operation,parsed.data);
 }
 if(!native)return false;
 const prior=db.prepare('SELECT signature,response_status FROM request_results WHERE user_id=? AND request_key=?').get(userId,key) as {signature:string;response_status:number}|undefined;
 return !!prior&&prior.response_status>=200&&prior.response_status<300&&prior.signature===native(parsed.data);
}
