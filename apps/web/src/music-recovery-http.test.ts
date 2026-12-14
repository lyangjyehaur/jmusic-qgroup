import {afterEach,expect,it,vi} from 'vitest';
import {GroupSession,type Viewer} from '@qgroup/contracts';
import {createGroupPageServices} from './group-page-http';
import {startMusicRecoveryAuthorization} from './music-recovery-http';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
afterEach(()=>vi.restoreAllMocks());
const groupId='g_'+'a'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64),id='11111111-1111-4111-8111-111111111111';
const account:Viewer={authenticated:true,nickname:'account',administrator:false,musicEpoch:0,scope,csrf:'csrf',qqEnabled:true,privacyVersion:'v1',privacyAccepted:true,nameRegistrationEnabled:false,musicAccess:{enabled:false,ready:false,revision:0},qq:{bound:false,nickname:'',avatarUrl:'',unionidBound:false,needsReauth:false}};
const input={mode:'bind' as const,confirm:true as const,musicClaimId:id,returnTo:'/me/music/recover',privacyVersion:'v1',acceptPrivacy:true};
function services(fetch:typeof globalThis.fetch){const session=GroupSession.parse({group:{id:groupId,name:'A',revision:1,status:'active',role:'member',membershipRevision:1},profile:{nickname:'member',revision:1},policy:{revision:1,policy:{}},musicEpoch:0,musicAccess:{enabled:false,ready:false,revision:0},scope:authority});return createGroupPageServices({account,session,fetch,refresh:async()=>({account,session})});}
it('uses account QQ authorization with the captured claim group and unchanged safe pointer',async()=>{
 const calls:{url:string;init?:RequestInit}[]=[],page=services(async(url,init)=>{calls.push({url:String(url),init});return new Response(JSON.stringify({authorizeUrl:'https://oauth.invalid/'}));});
 try{await startMusicRecoveryAuthorization(page.viewer,input);expect(calls).toHaveLength(1);expect(calls[0]!.url).toBe('/api/v2/auth/qq/start');expect(JSON.parse(calls[0]!.init!.body as string)).toEqual({...input,musicClaimGroupId:groupId});expect(new Headers(calls[0]!.init!.headers).get('x-account-scope')).toBe(scope);expect(new Headers(calls[0]!.init!.headers).get('x-group-scope')).toBeNull();}finally{page.close();}
});
it('retired pages cannot start authorization or move a claim to another group',async()=>{
 const fetch=vi.fn(async()=>new Response(JSON.stringify({authorizeUrl:'https://oauth.invalid/'}))),page=services(fetch);page.close();expect(()=>startMusicRecoveryAuthorization(page.viewer,input)).toThrow();expect(fetch).not.toHaveBeenCalled();
});
it('captures original input before asynchronous binding loads',async()=>{
 const calls:string[]=[],page=services(async(_url,init)=>{calls.push(String(init?.body));return new Response(JSON.stringify({authorizeUrl:'https://oauth.invalid/'}));}),body={...input};
 try{const pending=startMusicRecoveryAuthorization(page.viewer,body);body.musicClaimId='22222222-2222-4222-8222-222222222222';await pending;expect(JSON.parse(calls[0]!)).toEqual({...input,musicClaimGroupId:groupId});}finally{page.close();}
});
