import {expect,it} from 'vitest';
import {GroupMusicErasureRecord,AccountErasureRecord,AdminErasure,parseErasure,erasureKey} from './erasure-record';
const groupId='g_'+'a'.repeat(32),scope='a'.repeat(64),authority='b'.repeat(64),requestId='11111111-1111-4111-8111-111111111111',secret='c'.repeat(64);
it('keeps group erasure receipts distinct from global account closure and validates receipt ownership',()=>{
 const group=GroupMusicErasureRecord.parse({kind:'group_music',groupId,scope,authority,input:{requestId,secret,confirm:true,profileId:'m_'+'a'.repeat(24),profileRevision:1,musicEpoch:0},result:null,cleaned:false}),account=AccountErasureRecord.parse({kind:'account',scope,input:{requestId,secret,target:'both',confirm:true,revision:authority},result:null,cleaned:false});
 expect(erasureKey(group)).toBe('group_music:'+scope+':'+groupId);expect(erasureKey(account)).toBe('account');expect(parseErasure(erasureKey(group),JSON.stringify(group))).toEqual(group);expect(()=>parseErasure(erasureKey(group),JSON.stringify(account))).toThrow();
 const result={groupId,requestId,target:'music',command:'delete_profile',status:'completed',profiles:1,entries:0};expect(GroupMusicErasureRecord.parse({...group,result,cleaned:true}).cleaned).toBe(true);
 for(const changed of [{...result,groupId:'g_'+'b'.repeat(32)},{...result,target:'admin_music'},{...result,requestId:'22222222-2222-4222-8222-222222222222'}])expect(()=>GroupMusicErasureRecord.parse({...group,result:changed})).toThrow();
 expect(()=>GroupMusicErasureRecord.parse({...group,cleaned:true})).toThrow();
});
it('accepts legacy admin proofs only in their old namespace and requires group results to match the captured group',()=>{
 const base={kind:'admin',scope,authority,path:'/admin/music-reset',input:{requestId,secret,revision:authority,confirm:'RESET'},result:null},legacy=AdminErasure.parse(base),captured=AdminErasure.parse({...base,groupId});expect(erasureKey(legacy)).not.toBe(erasureKey(captured));
 const result={groupId,requestId,target:'admin_music',command:'reset_music',status:'completed',profiles:1,entries:2};expect(AdminErasure.parse({...captured,result}).result).toEqual(result);expect(()=>AdminErasure.parse({...legacy,result})).toThrow();expect(()=>AdminErasure.parse({...captured,result:{...result,groupId:'g_'+'b'.repeat(32)}})).toThrow();
});
