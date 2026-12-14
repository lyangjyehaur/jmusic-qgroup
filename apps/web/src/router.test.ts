import {expect,it,vi} from 'vitest';
import {groupPageTo} from './router';
vi.mock('./analytics',()=>({analyticsRequest:vi.fn()}));
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32);
it('generates canonical group paths while keeping account actions and explicit group switches',()=>{
 expect(groupPageTo(a,'/activities/listen?view=songs#list')).toBe('/g/'+a+'/activities/listen?view=songs#list');
 expect(groupPageTo(a,{pathname:'/music',search:'?sort=name'})).toEqual({pathname:'/g/'+a+'/music',search:'?sort=name'});
 expect(groupPageTo(a,'/g/'+b+'/activities')).toBe('/g/'+b+'/activities');
 for(const to of ['/me/accounts','/me/devices','/me/songs','/me/payment-codes','/groups','/privacy','/me/privacy/consent'])expect(groupPageTo(a,to)).toBe(to);
 const login=groupPageTo(a,'/login?returnTo='+encodeURIComponent('/activities/listen?view=songs')) as string;expect(new URL(login,'https://test.invalid').searchParams.get('returnTo')).toBe('/g/'+a+'/activities/listen?view=songs');
 expect(()=>groupPageTo(a,'/g/invalid/activities')).toThrow();
});
it('keeps search-only and fragment-only actions on the captured group local location',()=>{
 expect(groupPageTo(a,'?tab=mine','/activities')).toBe('/g/'+a+'/activities?tab=mine');
 expect(groupPageTo(a,'#form','/activities/listen')).toBe('/g/'+a+'/activities/listen#form');
 expect(groupPageTo(a,{search:'?tab=mine'},'/activities')).toEqual({pathname:'/g/'+a+'/activities',search:'?tab=mine'});
 expect(groupPageTo(a,'../music','/activities')).toBe('../music');
});
