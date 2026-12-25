import {expect,test} from 'vitest';
import {betaShareReturn} from './beta-share-navigation';
import {legacyActivityTarget} from './legacy-group-entry';
const base='/beta/activities/listen';
test('sharing preserves the same activity workspace and anchor',()=>{
  expect(betaShareReturn(base+'?view=roster&mode=conditions&person=person#participants',base)).toBe(base+'?view=roster&mode=conditions&person=person#participants');
});
test.each([undefined,null,17,'https://external.invalid'+base,'//external.invalid'+base,'/g/g_'+'a'.repeat(32)+base,'/beta/activities/other',base+'/share',base+'/../listen',base+'?x=\nvalue'])('sharing rejects a foreign or ambiguous return %s',value=>{
  expect(betaShareReturn(value,base)).toBe(base);
});
test('isolated Beta resource entries resolve the activity before the preferred group',()=>{
  for(const path of [base,base+'/share',base+'/edit'])expect(legacyActivityTarget(path,'')).toEqual({kind:'activity',id:'listen'});
  for(const path of ['/beta/activities','/beta/activities/new','/beta/activities/drafts','/beta/activities/drafts/draft/edit'])expect(legacyActivityTarget(path,'')).toBeNull();
});
