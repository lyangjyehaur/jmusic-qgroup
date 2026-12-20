import {expect,it} from 'vitest';
import {isMusicRecoveryReturn} from './music-recovery-path';
const group='g_'+'a'.repeat(32);
it('recognizes only reviewed original and canonical group recovery paths, preserving query returns',()=>{
 for(const path of ['/me/music/recover','/me/music/recover?from=%2Fwelcome','/g/'+group+'/me/music/recover','/g/'+group+'/me/music/recover?from=%2Fwelcome'])expect(isMusicRecoveryReturn(path)).toBe(true);
 for(const path of ['/me/music/recover-copy','/g/'+group+'/me/music/recover-copy','/g/'+group+'/activities','/g/invalid/me/music/recover','https://elsewhere.invalid/me/music/recover','//elsewhere.invalid/me/music/recover'])expect(isMusicRecoveryReturn(path)).toBe(false);
});
