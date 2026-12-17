import {z} from 'zod';
import {GroupId} from '@qgroup/contracts';
import type {DB} from '@qgroup/database';
import type {ErasureIntent} from './erasure-journal';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalGroupSource} from './group-original-source';
import {assertOriginalAdminErasureSource} from './group-original-admin-erasure-intent';

const digest=z.string().regex(/^[a-f0-9]{64}$/);
/** Original V1 personal semantics with a sealed original namespace. Neither
 * the global UUID/result nor its account-only/profile-only target is aliased. */
export const OriginalPersonalErasureIntent=z.object({
 version:z.literal(7),kind:z.literal('original_personal'),lineageId:z.string().regex(/^[a-f0-9]{32}$/),groupId:GroupId,
 sourceId:z.string().min(1).max(128),sourceDigest:digest,userId:z.string().min(1).max(128),target:z.enum(['music','account','both']),
 profileId:z.string().min(1).max(80).nullable(),requestId:z.string().uuid(),createdAt:z.iso.datetime(),secretHash:digest,signature:digest,journalSignature:digest.optional(),
}).strict().superRefine((entry,ctx)=>{
 if(entry.target!=='account'&&!entry.profileId)ctx.addIssue({code:'custom',message:'Original personal music scope is missing'});
});
export type OriginalPersonalIntent=z.infer<typeof OriginalPersonalErasureIntent>;
export const assertOriginalPersonalErasureSource=assertOriginalAdminErasureSource;
export function captureOriginalPersonalErasure(db:DB,binding:OriginalAdministrationBinding,raw:ErasureIntent):OriginalPersonalIntent{
 if(raw.version!==1)throw Error('Original personal erasure required');
 const groupId=originalAdministrationGroup(db,binding),source=originalGroupSource(db)!;
 const lineageId=(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
 return OriginalPersonalErasureIntent.parse({version:7,kind:'original_personal',lineageId,groupId,sourceId:source.sourceId,sourceDigest:source.sourceDigest,userId:raw.userId,target:raw.kind,profileId:raw.profileId,requestId:raw.requestId,createdAt:raw.createdAt,secretHash:raw.secretHash,signature:raw.signature});
}
