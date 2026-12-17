import {musicRetirementDigest,type DB} from '@qgroup/database';

/** A bound synthetic retirement, with the same storage invariants as an import. */
export function musicRetirementFixture(db:DB,profileId:string,legacyKey:string){
 const retiredAt='2026-11-21T11:00:00.000Z';
 const item={version:1 as const,kind:'legacy_reset_removed' as const,profileId,legacyKey,retiredAt,originalProfileSha256:'a'.repeat(64),occurrences:[{sequence:1,memberSha256:'b'.repeat(64),authorityRecordSha256:'c'.repeat(64),completionSha256:'d'.repeat(64)}]};
 const manifest={version:1 as const,kind:'forward_reset_member_retirement' as const,sourcePins:{fixture:'e'.repeat(64)},retiredAt,profiles:[item]},runSha256=musicRetirementDigest(manifest);
 db.prepare('UPDATE music_profiles SET user_id=NULL WHERE id=?').run(profileId);
 db.prepare("INSERT INTO music_documents VALUES('profile_retirement',0,?)").run(JSON.stringify({...item,runSha256}));
 db.prepare('INSERT INTO migration_runs VALUES(?,?,?,?)').run(runSha256,JSON.stringify(manifest),'{}',retiredAt);
}
