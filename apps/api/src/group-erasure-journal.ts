import {z} from 'zod';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {GroupId} from '@qgroup/contracts';
import type {DB} from '@qgroup/database';
import {assertGroupSchema,GROUP_SCHEMA_VERSION} from '@qgroup/database';
import {GroupMusicErasureResult,ErasureResult} from '@qgroup/contracts';
import {decodeErasureJournal,erasureRequestId,openErasureJournal,type StoredIntent} from './erasure-journal';
import {assertVerifiedGroupBackupImage} from './paired-backups';
import {OriginalAdminMusicErasureIntent,assertOriginalAdminErasureSource,type OriginalAdminMusicIntent} from './group-original-admin-erasure-intent';
import {AdminMusicErasureResult} from '@qgroup/contracts';
import {OriginalPersonalErasureIntent,assertOriginalPersonalErasureSource,type OriginalPersonalIntent} from './group-original-personal-erasure-intent';
import {verifyOriginalPersonalErasureApplied} from './group-original-personal-erasure-apply';
import {originalErasureReceiptDigest} from '../../../packages/database/src/group-original-erasure-receipt-source';
const id=z.string().min(1).max(128),digest=z.string().regex(/^[a-f0-9]{64}$/);
export const GroupMusicErasureIntent=z.object({
 version:z.literal(4),kind:z.literal('group_music'),lineageId:z.string().regex(/^[a-f0-9]{32}$/),groupId:GroupId,
 actorRef:id,audience:z.enum(['owner','admin']),command:z.enum(['delete_profile','reset_music']),
 profiles:z.array(z.object({id,userId:id.nullable()}).strict()),entries:z.array(id),shouts:z.array(id),authors:z.array(id),
 documents:z.array(z.object({kind:z.enum(['shouts','shoutHistory','trend','trend_sample']),position:z.number().int().nonnegative(),digest}).strict()),
 requestId:z.string().uuid(),createdAt:z.iso.datetime(),secretHash:digest,signature:digest,journalSignature:digest.optional(),
}).strict().superRefine((entry,ctx)=>{
 if(new Set(entry.profiles.map(p=>p.id)).size!==entry.profiles.length||new Set(entry.entries).size!==entry.entries.length||new Set(entry.shouts).size!==entry.shouts.length||new Set(entry.authors).size!==entry.authors.length||new Set(entry.documents.map(d=>d.kind+':'+d.position)).size!==entry.documents.length||entry.command==='delete_profile'&&(entry.profiles.length!==1||entry.entries.length!==0||entry.shouts.length!==0||entry.authors.length!==0||entry.documents.length!==0)||entry.audience==='owner'&&(entry.command!=='delete_profile'||entry.actorRef!=='account:'+entry.profiles[0]?.userId))ctx.addIssue({code:'custom',message:'Invalid group erasure scope'});
});
export type GroupMusicIntent=z.infer<typeof GroupMusicErasureIntent>;
export function accountMusicRequestId(requestId:string,groupId:string){const h=createHash('sha256').update('account-music-erasure:'+requestId+':'+groupId).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);}
export const AccountErasureIntent=z.object({version:z.literal(5),kind:z.literal('account'),lineageId:z.string().regex(/^[a-f0-9]{32}$/),userId:id,
 target:z.enum(['account','both']),music:z.array(GroupMusicErasureIntent),requestId:z.string().uuid(),createdAt:z.iso.datetime(),secretHash:digest,signature:digest,journalSignature:digest.optional(),
}).strict().superRefine((entry,ctx)=>{
 if(entry.target==='account'&&entry.music.length||new Set(entry.music.map(m=>m.groupId)).size!==entry.music.length||entry.music.some(m=>m.lineageId!==entry.lineageId||m.requestId!==accountMusicRequestId(entry.requestId,m.groupId)||m.actorRef!=='account:'+entry.userId||m.audience!=='owner'||m.command!=='delete_profile'||m.secretHash!==entry.secretHash||m.createdAt!==entry.createdAt))ctx.addIssue({code:'custom',message:'Invalid account erasure scope'});
});
export type AccountIntent=z.infer<typeof AccountErasureIntent>;
export type GroupCurrentIntent=GroupMusicIntent|AccountIntent|OriginalAdminMusicIntent|OriginalPersonalIntent;
export type GroupStoredIntent=StoredIntent|GroupCurrentIntent;
export interface GroupErasureJournal{read():GroupStoredIntent[];append(entry:GroupCurrentIntent):void;assertReadable?():void}
function journalSignature(db:DB,entry:GroupCurrentIntent){
 const secret=(db.prepare('SELECT secret FROM group_operation_security WHERE id=1').get() as {secret:string}|undefined)?.secret;if(!secret)throw Error('Missing erasure journal signing key');
 const {journalSignature:_seal,...body}=entry;return createHmac('sha256',secret).update('qgroup-erasure-journal-v'+entry.version+':'+JSON.stringify(body)).digest('hex');
}
/** Callers authorize the command; the journal seals its complete captured scope. */
export function sealGroupErasureIntent(db:DB,raw:GroupCurrentIntent):GroupCurrentIntent{
 const parsed=raw.version===5?AccountErasureIntent.parse(raw):raw.version===7?OriginalPersonalErasureIntent.parse(raw):raw.version===6?OriginalAdminMusicErasureIntent.parse(raw):GroupMusicErasureIntent.parse(raw);
 const entry=parsed.version===5?{...parsed,music:parsed.music.map(m=>sealGroupErasureIntent(db,m) as GroupMusicIntent)}:parsed;
 return {...entry,journalSignature:journalSignature(db,entry)};
}
export function verifyGroupErasureSignature(db:DB,entry:GroupCurrentIntent){
 if(!entry.journalSignature||!timingSafeEqual(Buffer.from(entry.journalSignature,'hex'),Buffer.from(journalSignature(db,entry),'hex')))throw Error('Erasure journal signature differs');
 if(entry.version===5)for(const music of entry.music)verifyGroupErasureSignature(db,music);
}
function storedGroupIntent(raw:GroupCurrentIntent){const entry=raw.version===5?AccountErasureIntent.parse(raw):raw.version===7?OriginalPersonalErasureIntent.parse(raw):raw.version===6?OriginalAdminMusicErasureIntent.parse(raw):GroupMusicErasureIntent.parse(raw);if(!entry.journalSignature||entry.version===5&&entry.music.some(m=>!m.journalSignature))throw Error('Unsigned erasure journal intent');return entry;}
export function decodeGroupErasureJournal(source:string):GroupStoredIntent[]{
 if(source&&!source.endsWith('\n'))throw Error('Incomplete erasure journal line');
 return source.split('\n').filter(line=>line.trim()).map(line=>{const value:unknown=JSON.parse(line);return value&&typeof value==='object'&&'version'in value&&(value.version===5||value.version===4||value.version===6||value.version===7)?storedGroupIntent(value as GroupCurrentIntent):decodeErasureJournal(line+'\n')[0]!;});
}
export function groupErasureJournal(db:DB):GroupErasureJournal{return openErasureJournal(db,decodeGroupErasureJournal,storedGroupIntent);}
export const groupErasureMarker=(entry:GroupMusicIntent)=>'group:'+entry.groupId+':'+entry.requestId;
export const accountErasureMarker=(entry:Pick<AccountIntent,'requestId'>)=>'account:'+entry.requestId;
export const groupStoredErasureMarker=(entry:GroupStoredIntent)=>'version'in entry&&entry.version===5?accountErasureMarker(entry):'version'in entry&&entry.version===4?groupErasureMarker(entry):'version'in entry&&(entry.version===6||entry.version===7)?entry.requestId:erasureRequestId(entry);
/** Exports/checkpoints may verify fully applied intents; they never replay pending erasure. */
export function readVerifiedGroupErasureJournal(db:DB,journal:Pick<GroupErasureJournal,'read'|'assertReadable'>){
 assertGroupSchema(db);return verifiedGroupErasureJournal(db,journal);
}
/** The complete signed intent is retained; a later group has no data or
 * applied marker in this verified older image. Current storage stays strict. */
export function readVerifiedGroupBackupErasureJournal(db:DB,journal:Pick<GroupErasureJournal,'read'|'assertReadable'>){
 assertVerifiedGroupBackupImage(db);assertGroupSchema(db);return verifiedGroupErasureJournal(db,journal,true);
}
/** Verification only: a blocked recovery image never gains a business context. */
export function readVerifiedGroupRecoveryErasureJournal(db:DB,journal:Pick<GroupErasureJournal,'read'|'assertReadable'>){
 const schema=db.prepare('SELECT version,baseline FROM rebuild_schema').all() as {version:number;baseline:string}[];
 const storage=db.prepare('SELECT id,recovery_required,lineage_id FROM rebuild_storage').all() as {id:number;recovery_required:number;lineage_id:string}[];
 if(schema.length!==1||schema[0]?.version!==GROUP_SCHEMA_VERSION||schema[0].baseline!=='8da877857f163853c449474e168534e2e493121b'||storage.length!==1||storage[0]?.id!==1||storage[0].recovery_required!==1||!/^[a-f0-9]{32}$/.test(storage[0].lineage_id))throw Error('Blocked group recovery storage required');
 return verifiedGroupErasureJournal(db,journal);
}
function verifiedGroupErasureJournal(db:DB,journal:Pick<GroupErasureJournal,'read'|'assertReadable'>,history=false){
 journal.assertReadable?.();
 const lineage=(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
 const entries=journal.read().map(entry=>decodeGroupErasureJournal(JSON.stringify(entry)+'\n')[0]!),expected=new Map<string,string>();
 const record=(marker:string,entry:unknown)=>{const raw=JSON.stringify(entry);if(expected.has(marker)&&expected.get(marker)!==raw)throw Error('Conflicting erasure journal entries');expected.set(marker,raw);};
 const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
 const music=(entry:GroupMusicIntent|OriginalAdminMusicIntent)=>{
  const marker=entry.version===6?entry.requestId:groupErasureMarker(entry);
  const original=entry.version===6?assertOriginalAdminErasureSource(db,entry):undefined;
  if(!history)record(marker,entry);
  if(entry.lineageId!==lineage)throw Error('Erasure lineage differs');verifyGroupErasureSignature(db,entry);
  if(history&&!db.prepare('SELECT 1 FROM groups WHERE id=?').get(entry.groupId))return;
  if(history)record(marker,entry);
  const authority=db.prepare('SELECT intent_digest,signature,actor_ref,audience FROM group_erasure_authorities WHERE group_id=? AND request_id=?').get(entry.groupId,entry.requestId) as {intent_digest:string;signature:string;actor_ref:string;audience:string}|undefined;
  if(authority?.intent_digest!==digest(JSON.stringify(entry))||authority.signature!==entry.signature||authority.actor_ref!==entry.actorRef||authority.audience!==entry.audience)throw Error('Erasure authority differs');
  const resources=[...[...new Set([...entry.profiles.map(p=>p.id),...entry.authors])].map(id=>'music_profiles:'+id),...entry.entries.map(id=>'music_entries:'+id),...entry.shouts.map(id=>'music_shouts:'+id)].sort();
  const actual=(db.prepare('SELECT table_name,resource_id FROM group_erasure_resources WHERE group_id=? AND request_id=?').all(entry.groupId,entry.requestId) as {table_name:string;resource_id:string}[]).map(r=>r.table_name+':'+r.resource_id).sort();
  if(JSON.stringify(actual)!==JSON.stringify(resources))throw Error('Erasure resource evidence differs');
  const receipt=(entry.version===6?db.prepare('SELECT signature,secret_hash,result_json FROM privacy_receipts WHERE request_id=?').get(entry.requestId):db.prepare('SELECT signature,secret_hash,result_json FROM group_erasure_results WHERE group_id=? AND request_id=?').get(entry.groupId,entry.requestId)) as {signature:string;secret_hash:string;result_json:string}|undefined;
  if(receipt?.signature!==entry.signature||receipt.secret_hash!==entry.secretHash)throw Error('Erasure receipt differs');
  if(entry.version===6){
   const result=AdminMusicErasureResult.strict().parse(JSON.parse(receipt.result_json)),wanted=AdminMusicErasureResult.parse({requestId:entry.requestId,target:'admin_music',command:entry.command,status:'completed',profiles:entry.profiles.length,entries:entry.entries.length});
   if(JSON.stringify(result)!==JSON.stringify(wanted))throw Error('Original erasure result differs');
   const proof=db.prepare('SELECT identity_digest FROM group_original_erasure_receipt_sources WHERE request_id=? AND group_id=? AND source_id=?').get(entry.requestId,entry.groupId,entry.sourceId) as {identity_digest:string}|undefined;
   if(proof?.identity_digest!==originalErasureReceiptDigest(original!,{request_id:entry.requestId,...receipt}))throw Error('Original erasure receipt source differs');
  }else{
   const result=GroupMusicErasureResult.parse(JSON.parse(receipt.result_json)),wanted=GroupMusicErasureResult.parse({groupId:entry.groupId,requestId:entry.requestId,target:entry.audience==='owner'?'music':'admin_music',command:entry.command,status:'completed',profiles:entry.profiles.length,entries:entry.entries.length});if(JSON.stringify(result)!==JSON.stringify(wanted))throw Error('Erasure result differs');
  }
  for(const profile of entry.profiles){
   if(!db.prepare('SELECT 1 FROM music_profiles WHERE group_id=? AND id=? AND erased_at IS NOT NULL AND user_id IS NULL').get(entry.groupId,profile.id))throw Error('Erased profile tombstone is missing');
   for(const table of ['music_legacy_profiles','music_profile_fields','music_profile_contacts','music_selections','music_shouts','music_shout_authors'])if(db.prepare('SELECT 1 FROM '+table+' WHERE group_id=? AND profile_id=?').get(entry.groupId,profile.id))throw Error('Erased profile data was restored');
  }
  for(const [table,ids] of [['music_entries',entry.entries],['music_shouts',entry.shouts],['music_shout_authors',entry.authors]] as const)for(const id of ids)if(db.prepare('SELECT 1 FROM '+table+' WHERE group_id=? AND '+(table==='music_shout_authors'?'profile_id':'id')+'=?').get(entry.groupId,id))throw Error('Erased group data was restored');
  for(const document of entry.documents){const row=db.prepare('SELECT payload_json FROM music_documents WHERE group_id=? AND kind=? AND position=?').get(entry.groupId,document.kind,document.position) as {payload_json:string}|undefined;if(row&&digest(row.payload_json)===document.digest)throw Error('Erased group document was restored');}
 };
 for(const entry of entries){
  if('version'in entry&&entry.version===7){
   record(entry.requestId,entry);assertOriginalPersonalErasureSource(db,entry);if(entry.lineageId!==lineage)throw Error('Original personal erasure lineage differs');verifyGroupErasureSignature(db,entry);verifyOriginalPersonalErasureApplied(db,entry);continue;
  }
  if('version'in entry&&(entry.version===4||entry.version===6)){music(entry);continue;}
  record(groupStoredErasureMarker(entry),entry);
  if('version'in entry&&entry.version===5){
   if(entry.lineageId!==lineage)throw Error('Erasure lineage differs');verifyGroupErasureSignature(db,entry);for(const child of entry.music)music(child);
   const authority=db.prepare('SELECT user_id,signature,intent_digest FROM account_erasure_authorities WHERE request_id=?').get(entry.requestId) as {user_id:string;signature:string;intent_digest:string}|undefined;
   if(authority?.user_id!==entry.userId||authority.signature!==entry.signature||authority.intent_digest!==digest(JSON.stringify(entry)))throw Error('Account erasure authority differs');
   const receipt=db.prepare('SELECT signature,secret_hash,result_json FROM privacy_receipts WHERE request_id=?').get(accountErasureMarker(entry)) as {signature:string;secret_hash:string;result_json:string}|undefined;
   if(receipt?.signature!==entry.signature||receipt.secret_hash!==entry.secretHash)throw Error('Account erasure receipt differs');
   const result=ErasureResult.strict().parse(JSON.parse(receipt.result_json));if(result.requestId!==entry.requestId||result.target!==entry.target)throw Error('Account erasure result differs');
   const closure=db.prepare('SELECT status FROM privacy_requests WHERE user_id=?').get(entry.userId) as {status:string}|undefined;
   if(closure?.status!==result.status||!db.prepare("SELECT 1 FROM users WHERE id=? AND nickname='已注销用户'").get(entry.userId))throw Error('Account closure is missing');
   for(const table of ['browser_sessions','external_identities','external_profiles','unified_privacy_consents','group_member_profiles','group_member_profile_history','group_onboarding_progress','personal_song_libraries','user_payment_codes','anime_preferences','anime_song_skills','anime_sharing','time_poll_ballots'])if(db.prepare('SELECT 1 FROM '+table+' WHERE user_id=? LIMIT 1').get(entry.userId))throw Error('Closed account private data was restored');
   if(db.prepare("SELECT 1 FROM group_memberships WHERE user_id=? AND status!='left'").get(entry.userId)||db.prepare('SELECT 1 FROM music_profiles WHERE user_id=?').get(entry.userId))throw Error('Closed account qualification was restored');
   if(db.prepare('SELECT 1 FROM platform_roles WHERE user_id=? AND active=1').get(entry.userId)||db.prepare('SELECT 1 FROM user_admin_roles WHERE user_id=? AND is_admin=1').get(entry.userId))throw Error('Closed account role was restored');
  }else if('version'in entry&&entry.version!==3){const receipt=db.prepare('SELECT signature,secret_hash FROM privacy_receipts WHERE request_id=?').get(entry.requestId) as {signature:string;secret_hash:string}|undefined;if(receipt?.signature!==entry.signature||receipt.secret_hash!==entry.secretHash)throw Error('Source erasure receipt differs');}
 }
 const applied=(db.prepare('SELECT request_id FROM erasure_applied').all() as {request_id:string}[]).map(r=>r.request_id);
 if(applied.length!==expected.size||applied.some(marker=>!expected.has(marker)))throw Error('Erasure journal and applied markers differ');
 for(const row of db.prepare('SELECT group_id,request_id FROM group_erasure_authorities').all() as {group_id:string;request_id:string}[])if(!expected.has('group:'+row.group_id+':'+row.request_id)&&!entries.some(entry=>'version'in entry&&(entry.version===6||entry.version===7)&&entry.groupId===row.group_id&&entry.requestId===row.request_id&&expected.has(entry.requestId)))throw Error('Erasure authority has no journal intent');
 for(const row of db.prepare('SELECT request_id FROM account_erasure_authorities').all() as {request_id:string}[])if(!expected.has(accountErasureMarker({requestId:row.request_id}))&&!entries.some(entry=>'version'in entry&&entry.version===7&&entry.target!=='music'&&entry.requestId===row.request_id&&expected.has(entry.requestId)))throw Error('Account authority has no journal intent');
 return entries;
}
