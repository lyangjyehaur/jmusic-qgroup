import {afterEach,expect,it,vi} from 'vitest';
import type {Viewer} from '@qgroup/contracts';
import {createGroupClient} from './group-client';
import {readGroupPageBootstrap} from './group-page-bootstrap';

vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
afterEach(()=>vi.restoreAllMocks());
const groupId='g_'+'a'.repeat(32),scope='a'.repeat(64);
const anonymous:Viewer={authenticated:false,scope,csrf:'csrf',qqEnabled:false,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false,musicAccess:{enabled:false,ready:false,revision:0}};
const catalog={entries:[],categories:[],stats:{members:0,entries:0,recentMembers24h:0,recentEntries24h:0,asOf:0}};
const missing=()=>new Response(JSON.stringify({code:'GROUP_NOT_FOUND',message:'沒有本群資格'}),{status:404});

it.each(['/activities','/beta/activities'])('bootstraps the public activity list %s with the same group projection',async path=>{
 const requests:string[]=[],client=createGroupClient({groupId,account:anonymous,fetch:async url=>{requests.push(String(url));return new Response(JSON.stringify({events:[],page:1,hasMore:false}));}});
 try{
  expect(await readGroupPageBootstrap(client,anonymous,path)).toEqual({mode:'public',entryKey:path});
  expect(requests).toEqual(['/api/v2/groups/'+groupId+'/activities']);expect(client.authorityScope).toBeUndefined();
 }finally{client.close();}
});
it.each(['/activities/listen','/beta/activities/listen'])('keeps a closed group activity closed at %s',async path=>{
 const requests:string[]=[],client=createGroupClient({groupId,account:anonymous,fetch:async url=>{requests.push(String(url));return missing();}});
 try{
  await expect(readGroupPageBootstrap(client,anonymous,path)).rejects.toMatchObject({status:404});
  expect(requests).toEqual(['/api/v2/groups/'+groupId+'/activities/listen']);expect(client.authorityScope).toBeUndefined();
 }finally{client.close();}
});

it.each(['/music','/music/entries/entry','/music/entries/missing'])('bootstraps anonymous public catalog page %s without member authority',async path=>{
 const requests:string[]=[],client=createGroupClient({groupId,account:anonymous,fetch:async url=>{requests.push(String(url));return new Response(JSON.stringify(catalog));}});
 try{
  expect(await readGroupPageBootstrap(client,anonymous,path)).toEqual({mode:'public',entryKey:path});
  expect(requests).toEqual(['/api/v2/groups/'+groupId+'/music/catalog']);
  expect(client.authorityScope).toBeUndefined();
 }finally{client.close();}
});

it('keeps a closed group catalog closed for an anonymous deep link',async()=>{
 const fetch=vi.fn(async()=>missing()),client=createGroupClient({groupId,account:anonymous,fetch});
 try{await expect(readGroupPageBootstrap(client,anonymous,'/music/entries/entry')).rejects.toMatchObject({status:404,code:'GROUP_NOT_FOUND'});expect(fetch).toHaveBeenCalledOnce();}finally{client.close();}
});

it('allows only the public projection for a logged-in account without group membership',async()=>{
 const viewer:Viewer={...anonymous,authenticated:true,nickname:'account',administrator:false,musicEpoch:0,qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}},requests:string[]=[];
 const client=createGroupClient({groupId,account:viewer,fetch:async url=>{requests.push(String(url));return String(url).endsWith('/session')?missing():new Response(JSON.stringify(catalog));}});
 try{expect(await readGroupPageBootstrap(client,viewer,'/music/entries/entry')).toEqual({mode:'public',entryKey:'/music/entries/entry'});expect(requests).toEqual(['/api/v2/groups/'+groupId+'/session','/api/v2/groups/'+groupId+'/music/catalog']);}finally{client.close();}
});

it('does not reinterpret a membership service failure as public access',async()=>{
 const viewer:Viewer={...anonymous,authenticated:true,nickname:'account',administrator:false,musicEpoch:0,qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}},fetch=vi.fn(async()=>new Response(JSON.stringify({code:'INTERNAL_ERROR',message:'無法確認資格'}),{status:503}));
 const client=createGroupClient({groupId,account:viewer,fetch});
 try{await expect(readGroupPageBootstrap(client,viewer,'/music/entries/entry')).rejects.toMatchObject({status:503});expect(fetch).toHaveBeenCalledOnce();}finally{client.close();}
});

it.each([false,true])('bootstraps recovery for a qualified nonmember, authenticated=%s, without granting business membership',async authenticated=>{
 const viewer:Viewer=authenticated?{...anonymous,authenticated:true,nickname:'account',administrator:false,musicEpoch:0,qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}}:anonymous,requests:string[]=[],authority='b'.repeat(64);
 const client=createGroupClient({groupId,account:viewer,fetch:async url=>{requests.push(String(url));return String(url).endsWith('/music/claim/session')?new Response(JSON.stringify({groupId,scope:authority})):missing();}});
 try{expect(await readGroupPageBootstrap(client,viewer,'/me/music/recover')).toEqual({mode:'admission',entryKey:'/me/music/recover',authorityScope:authority});expect(requests).toEqual([...(authenticated?['/api/v2/groups/'+groupId+'/session']:[]),'/api/v2/groups/'+groupId+'/music/claim/session']);}finally{client.close();}
});
it.each([404,503])('does not reinterpret a recovery admission refusal %s as a public or member page',async status=>{
 const fetch=vi.fn(async()=>new Response(JSON.stringify({code:status===404?'GROUP_NOT_FOUND':'INTERNAL_ERROR',message:'Cannot verify admission'}),{status})),client=createGroupClient({groupId,account:anonymous,fetch});
 try{await expect(readGroupPageBootstrap(client,anonymous,'/me/music/recover')).rejects.toMatchObject({status});expect(fetch).toHaveBeenCalledOnce();}finally{client.close();}
});
it('rejects a recovery authority belonging to a different group',async()=>{
 const client=createGroupClient({groupId,account:anonymous,fetch:async()=>new Response(JSON.stringify({groupId:'g_'+'b'.repeat(32),scope:'b'.repeat(64)}))});
 try{await expect(readGroupPageBootstrap(client,anonymous,'/me/music/recover')).rejects.toMatchObject({code:'GROUP_AUTHORITY_CHANGED'});}finally{client.close();}
});
