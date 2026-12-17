import {expect,it} from 'vitest';
import {MusicRecoveryRecord} from './music-recovery-record';
const id='11111111-1111-4111-8111-111111111111';
it('keeps original PIN recovery pointers and permits only cancellation when a revoked status withholds QQ',()=>{
 for(const row of [{requestId:id,legacyQQ:'10001'},{requestId:id,legacyQQ:'10001',action:'finish'},{requestId:id,action:'cancel'}])expect(MusicRecoveryRecord.safeParse(row).success).toBe(true);
 for(const row of [{requestId:id},{requestId:id,action:'finish'},{requestId:id,legacyQQ:''},{requestId:id,action:'cancel',legacyQQ:'wrong'},{requestId:id,legacyQQ:'10001',pin:'123456'},{requestId:id,action:'cancel',proof:'secret'}])expect(MusicRecoveryRecord.safeParse(row).success).toBe(false);
});
