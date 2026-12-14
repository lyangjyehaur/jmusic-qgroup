import {expect,it} from 'vitest';
import {activityShareURL} from './activity-summary';
import {legacyActivityTarget} from './legacy-group-entry';
const a='g_'+'a'.repeat(32),b='g_'+'b'.repeat(32),origin='https://share.invalid',token='t'.repeat(32);
it('validates canonical sharing against the captured group and keeps old single-group sharing',()=>{
 for(const invitation of [false,true]){const path='/activities/listen'+(invitation?'/access/'+token:''),share={id:'listen',path,invitation};expect(activityShareURL(origin,'listen',share)).toBe(origin+path);expect(activityShareURL(origin,'listen',{...share,path:'/g/'+a+path},a)).toBe(origin+'/g/'+a+path);expect(()=>activityShareURL(origin,'listen',{...share,path:'/g/'+b+path},a)).toThrow();expect(()=>activityShareURL(origin,'listen',share,a)).toThrow();}
});
it('identifies specific old resources before considering any preferred group',()=>{
 for(const [path,kind,id] of [['/people/m_source/compare','profile','m_source'],['/music/entries/e_source','entry','e_source'],['/me/music/entries/e_source/edit','entry','e_source'],['/people/shouts/shout_source','shout','shout_source'],['/anime/a_source','anime','a_source']])expect(legacyActivityTarget(path!,'')).toEqual({kind,id});
 for(const path of ['/people','/people/shouts/history','/people/circles','/anime/matches','/anime/new','/me/music/entries/new'])expect(legacyActivityTarget(path,'')).toBeNull();
 expect(legacyActivityTarget('/activities/new','?copyFrom=listen')).toEqual({kind:'activity',id:'listen'});
});
