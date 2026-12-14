import {z} from 'zod';
import {GroupId} from '@qgroup/contracts';
import {GROUP_SCHEMA_VERSION,type DB} from '@qgroup/database';
import {originalGroupSource} from './group-original-source';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import type {ErasureIntent} from './erasure-journal';
import {hash} from './security';

const id=z.string().min(1).max(128),digest=z.string().regex(/^[a-f0-9]{64}$/);
/** V2 command semantics in the immutable original namespace. Its UUID remains
 * the original receipt/applied marker; V4 group results are never substituted. */
export const OriginalAdminMusicErasureIntent=z.object({
 version:z.literal(6),kind:z.literal('original_admin_music'),lineageId:z.string().regex(/^[a-f0-9]{32}$/),groupId:GroupId,
 sourceId:id,sourceDigest:digest,actorRef:id,audience:z.literal('admin'),command:z.enum(['delete_profile','reset_music']),
 profiles:z.array(z.object({id,userId:id.nullable()}).strict()),entries:z.array(id),shouts:z.array(id),authors:z.array(id),
 documents:z.array(z.object({kind:z.enum(['shouts','shoutHistory','trend','trend_sample']),position:z.number().int().nonnegative(),digest}).strict()),
 requestId:z.string().uuid(),createdAt:z.iso.datetime(),secretHash:digest,signature:digest,journalSignature:digest.optional(),
}).strict().superRefine((entry,ctx)=>{
 if(new Set(entry.profiles.map(p=>p.id)).size!==entry.profiles.length||new Set(entry.entries).size!==entry.entries.length||new Set(entry.shouts).size!==entry.shouts.length||new Set(entry.authors).size!==entry.authors.length||new Set(entry.documents.map(d=>d.kind+':'+d.position)).size!==entry.documents.length||entry.command==='delete_profile'&&(entry.profiles.length!==1||entry.entries.length!==0||entry.shouts.length!==0||entry.authors.length!==0||entry.documents.length!==0))ctx.addIssue({code:'custom',message:'Invalid original administrative erasure scope'});
});
export type OriginalAdminMusicIntent=z.infer<typeof OriginalAdminMusicErasureIntent>;
export function assertOriginalAdminErasureSource(db:DB,entry:Pick<OriginalAdminMusicIntent,'groupId'|'sourceId'|'sourceDigest'>){
 // Data-only provenance verification is also used on explicitly blocked
 // recovery images. It never creates a context or changes the activation fence.
 const schema=db.prepare('SELECT version,baseline FROM rebuild_schema').all() as {version:number;baseline:string}[];
 if(schema.length!==1||schema[0]?.version!==GROUP_SCHEMA_VERSION||schema[0].baseline!=='8da877857f163853c449474e168534e2e493121b')throw Error('Original erasure schema differs');
 const source=db.prepare("SELECT s.source_id AS sourceId,s.group_id AS groupId,s.source_digest AS sourceDigest FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2'").get() as NonNullable<ReturnType<typeof originalGroupSource>>|undefined;
 if(!source||source.groupId!==entry.groupId||source.sourceId!==entry.sourceId||source.sourceDigest!==entry.sourceDigest)throw Error('Original erasure namespace differs');
 return source;
}
export function captureOriginalAdminMusicErasure(db:DB,binding:OriginalAdministrationBinding,raw:ErasureIntent):OriginalAdminMusicIntent{
 const groupId=originalAdministrationGroup(db,binding),source=originalGroupSource(db)!;
 if(raw.version!==2)throw Error('Original administrative command required');
 const reset=raw.command==='reset_music';
 const shouts=reset?(db.prepare('SELECT id FROM music_shouts WHERE group_id=? ORDER BY rowid').all(groupId) as {id:string}[]).map(r=>r.id):[];
 const authors=reset?(db.prepare('SELECT profile_id FROM music_shout_authors WHERE group_id=? ORDER BY rowid').all(groupId) as {profile_id:string}[]).map(r=>r.profile_id):[];
 const documents=reset?(db.prepare("SELECT kind,position,payload_json FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory','trend','trend_sample') ORDER BY rowid").all(groupId) as {kind:'shouts'|'shoutHistory'|'trend'|'trend_sample';position:number;payload_json:string}[]).map(r=>({kind:r.kind,position:r.position,digest:hash(r.payload_json)})):[];
 const lineageId=(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
 return OriginalAdminMusicErasureIntent.parse({version:6,kind:'original_admin_music',lineageId,groupId,sourceId:source.sourceId,sourceDigest:source.sourceDigest,actorRef:raw.actorRef,audience:'admin',command:raw.command,profiles:raw.profiles,entries:raw.entries,shouts,authors,documents,requestId:raw.requestId,createdAt:raw.createdAt,secretHash:raw.secretHash,signature:raw.signature});
}
