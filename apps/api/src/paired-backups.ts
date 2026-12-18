import { randomUUID, createHash } from 'node:crypto';
import { constants, closeSync, existsSync, fsyncSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import type { DB } from '@qgroup/database';
import { assertDatabaseUsable,assertGroupSchema,migrateDatabase, REBUILD_SCHEMA_VERSION,GROUP_SCHEMA_VERSION } from '@qgroup/database';
import {decodeGroupErasureJournal,groupStoredErasureMarker,readVerifiedGroupErasureJournal,verifyGroupErasureSignature,type GroupErasureJournal,type GroupStoredIntent} from './group-erasure-journal';
import { z } from 'zod';
import { posterRoot,readStoredPoster,posterExtension } from './anime-poster-storage';
import { readPaymentImage } from './payment-media';
import { decodeErasureJournal, erasureRequestId, readVerifiedErasureJournal, type ErasureJournal, type StoredIntent } from './erasure-journal';
import type {FastifyRequest} from 'fastify';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';

const idPattern = /^[0-9]{8}-[0-9]{6}-[a-f0-9]{32}$/;
const filePattern = /^(?:membership\.sqlite3|state\.sqlite3|state\.erasures\.jsonl|(?:images\/[a-f0-9]{2}\/[a-f0-9]{64}\.png|anime-posters\/[a-f0-9]{2}\/[a-f0-9]{64}\.(?:jpg|png|webp)))$/;
const File = z.object({ path: z.string().regex(filePattern), size: z.number().int().nonnegative().safe(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const common = { id: z.string().regex(idPattern), createdAt: z.iso.datetime(), sequence: z.number().int().positive().safe(), files: z.array(File), restoreEligible: z.literal(false) };
export const PairedBackupManifest = z.union([
  z.object({ ...common, version: z.literal(3), schema: z.literal(REBUILD_SCHEMA_VERSION), lineageId: z.string().regex(/^[a-f0-9]{32}$/), membership: z.literal('independent_non_authoritative') }).strict(),
  z.object({ ...common, version: z.literal(1), schema: z.literal(13) }).strict(),
  z.object({ ...common, version: z.literal(2), schema: z.union([z.literal(14),z.literal(15),z.literal(16),z.literal(17),z.literal(18),z.literal(19),z.literal(20),z.literal(REBUILD_SCHEMA_VERSION)]), lineageId: z.string().regex(/^[a-f0-9]{32}$/) }).strict(),
  z.object({ ...common, version:z.literal(3),schema:z.literal(GROUP_SCHEMA_VERSION),lineageId:z.string().regex(/^[a-f0-9]{32}$/),isolationSourceDigest:z.string().regex(/^[a-f0-9]{64}$/),membership:z.literal('independent_non_authoritative').optional() }).strict(),
]).refine(m => {
  const paths = m.files.map(f => f.path);
  return paths.length === new Set(paths).size && paths.includes('state.sqlite3') && paths.includes('state.erasures.jsonl') && paths.includes('membership.sqlite3') === ('membership' in m) &&
    paths.every(path => !path.startsWith('images/') && !path.startsWith('anime-posters/') || path.split('/')[1] === path.split('/')[2]!.slice(0, 2));
});
const Manifest = PairedBackupManifest;
type Manifest = z.infer<typeof Manifest>;
const isGroupManifest=(m:Manifest):m is Extract<Manifest,{schema:typeof GROUP_SCHEMA_VERSION}> => 'isolationSourceDigest' in m;
const groupBackupImages=new WeakSet<DB>();
/** Only an archive verified in full may enter disposable history replay. */
export function assertVerifiedGroupBackupImage(db:DB){
 if(db.name!==':memory:'||!groupBackupImages.has(db))throw Error('Verified disposable group backup image required');
}
const hash = (raw: Buffer) => createHash('sha256').update(raw).digest('hex');
function directory(path: string, create = false) {
  if (create && !existsSync(path)) mkdirSync(path, { mode: 0o700 });
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe backup directory');
}
function read(path: string, maxSize = Number.MAX_SAFE_INTEGER) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { const info = fstatSync(fd); if (!info.isFile() || info.size > maxSize) throw new Error('Invalid backup file'); return readFileSync(fd); }
  finally { closeSync(fd); }
}
function sync(path: string) { const fd = openSync(path, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); } }
function write(path: string, raw: Buffer) { const fd = openSync(path, 'wx', 0o600); try { writeFileSync(fd, raw); fsyncSync(fd); } finally { closeSync(fd); } }

/** Synchronous while holding the same SQLite writer lock as images and erasures.
 * No live WAL copy, bot work execution, authentication import, or in-place restore.
 */
export function createPairedBackups(db: DB, journal: ErasureJournal, now: () => Date, membershipSnapshot?:()=>Buffer|undefined) {
  assertDatabaseUsable(db);
  return pairedBackupFactory(db,now,REBUILD_SCHEMA_VERSION,()=>readVerifiedErasureJournal(db,journal),(path,latest)=>openPairedBackup(path,latest).db,()=>({version:2,schema:REBUILD_SCHEMA_VERSION,lineageId:(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id}),membershipSnapshot);
}
export function createGroupPairedBackups(db:DB,journal:GroupErasureJournal,now:()=>Date,membershipSnapshot?:()=>Buffer|undefined){
  assertGroupSchema(db);
  return pairedBackupFactory(db,now,GROUP_SCHEMA_VERSION,()=>readVerifiedGroupErasureJournal(db,journal),(path,latest)=>openGroupPairedBackup(path,latest).db,()=>({version:3,schema:GROUP_SCHEMA_VERSION,lineageId:(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id,isolationSourceDigest:(db.prepare('SELECT source_digest FROM group_isolation_migration WHERE id=1').get() as {source_digest:string}).source_digest}),membershipSnapshot);
}
/** Original downloads retain native pre-isolation archives. This reader never
 * captures/prunes a second store or grants an explicit-group caller access. */
export function createOriginalPairedBackupReader(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,journal:GroupErasureJournal,now:()=>Date){
 const verify=()=>{originalAdministrationGroup(db,binding,request);return readVerifiedGroupErasureJournal(db,journal);},
  fields=()=>({version:3,schema:GROUP_SCHEMA_VERSION,lineageId:(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id,isolationSourceDigest:(db.prepare('SELECT source_digest FROM group_isolation_migration WHERE id=1').get() as {source_digest:string}).source_digest});
 originalAdministrationGroup(db,binding,request);
 const storage=pairedBackupFactory(db,now,'original',verify,(path,latest)=>{
  const manifest=Manifest.parse(JSON.parse(read(join(path,'manifest.json'),4*1024*1024).toString('utf8')));
  return isGroupManifest(manifest)?openGroupPairedBackup(path,latest).db:openPairedBackup(path,latest?.filter((entry):entry is StoredIntent=>!('version'in entry)||entry.version<=3)).db;
 },fields);
 return storage?{list(){originalAdministrationGroup(db,binding,request);return storage.list();},open(id:string,latest:GroupStoredIntent[]){originalAdministrationGroup(db,binding,request);return storage.open(id,latest);}}:undefined;
}
function pairedBackupFactory<Intent extends GroupStoredIntent>(db:DB,now:()=>Date,mode:typeof REBUILD_SCHEMA_VERSION|typeof GROUP_SCHEMA_VERSION|'original',verify:()=>Intent[],openStored:(path:string,latest?:Intent[])=>DB,manifestFields:()=>Record<string,unknown>,membershipSnapshot?:()=>Buffer|undefined){
  if (db.name === ':memory:') return undefined;
  const root = join(dirname(db.name), 'paired-backups');
  const folder = (id: string) => { if (!idPattern.test(id)) throw new Error('Invalid backup name'); directory(root); const path = join(root, id); directory(path); return path; };
  function manifest(id: string) {
    const result = Manifest.parse(JSON.parse(read(join(folder(id), 'manifest.json'), 4 * 1024 * 1024).toString('utf8')));
    if (result.id !== id) throw new Error('Backup name mismatch');
    if((mode===GROUP_SCHEMA_VERSION||mode==='original')&&isGroupManifest(result)){const expected=manifestFields();if(result.lineageId!==expected.lineageId||result.isolationSourceDigest!==expected.isolationSourceDigest)throw Error('Backup belongs to different group storage');}
    return result;
  }
  function records(includeOtherSchemas = false) {
    if (!existsSync(root)) return [];
    directory(root);
    return readdirSync(root, { withFileTypes: true }).filter(item => idPattern.test(item.name)).flatMap(item => {
      if (!item.isDirectory() || item.isSymbolicLink()) throw new Error('Unsafe backup entry');
      const m = manifest(item.name);
      if(!includeOtherSchemas&&mode!=='original'&&isGroupManifest(m)!==(mode===GROUP_SCHEMA_VERSION))return [];
      return [{ id: m.id, createdAt: m.createdAt, sequence: m.sequence, size: m.files.reduce((sum, f) => sum + f.size, 0), schema: m.schema }];
    }).sort((a, b) => b.sequence - a.sequence || b.id.localeCompare(a.id));
  }
  const list = () => records().map(({ id, createdAt, size, schema }) => ({ id, createdAt, size, schema }));
  function prune() {
    const cutoff = now().getTime() - 14 * 86400 * 1000;
    for (const [index, item] of list().entries()) {
      if (index < 30 && Date.parse(item.createdAt) >= cutoff) continue;
      const path = folder(item.id), m = manifest(item.id);
      // Refuse unclassified content instead of recursively deleting unrelated data.
      const expected = new Set(['manifest.json', ...m.files.map(f => f.path)]);
      function check(path: string, prefix = '') {
        for (const child of readdirSync(path, { withFileTypes: true })) {
          const relative = prefix + child.name;
          if (child.isSymbolicLink()) throw new Error('Unsafe backup retention entry');
          if (child.isDirectory() && (['images','anime-posters'].includes(relative) || /^(images|anime-posters)\/[a-f0-9]{2}$/.test(relative))) check(join(path, child.name), relative + '/');
          else if (!child.isFile() || !expected.has(relative)) throw new Error('Unclassified backup retention entry');
        }
      }
      check(path); rmSync(path, { recursive: true }); sync(root);
    }
  }
  function capture() {
    return db.transaction(() => {
      // Nested callers may have started a deferred transaction; upgrade it before
      // reading either SQLite, external image files, or the durable journal.
      db.exec('UPDATE rebuild_schema SET version=version WHERE 0');
      directory(dirname(db.name)); directory(root, true); sync(dirname(root));
      // The shared store continues the native sequence across the isolation cutover.
      const sequence = (records(true)[0]?.sequence ?? 0) + 1;
      const createdAt = now().toISOString(), stamp = createdAt.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
      const id = stamp + '-' + randomUUID().replaceAll('-', ''), stage = join(root, '.' + id + '.tmp');
      mkdirSync(stage, { mode: 0o700 });
      try {
        const files: Manifest['files'] = [];
        const save = (path: string, raw: Buffer) => { write(join(stage, path), raw); files.push({ path, size: raw.length, sha256: hash(raw) }); };
        // serialize includes the complete transaction snapshot even in WAL mode.
        const database = db.serialize();
        // SQLite deserialize cannot open a WAL header in memory. The serialized
        // image already includes WAL pages; mark this standalone copy as rollback.
        database[18] = 1; database[19] = 1;
        save('state.sqlite3', database);
        const membership=membershipSnapshot?.();
        if(membership)save('membership.sqlite3',membership);
        const entries = verify();
        save('state.erasures.jsonl', Buffer.from(entries.map(entry => JSON.stringify(entry) + '\n').join('')));
        const images = db.prepare('SELECT digest,size,mime FROM image_assets ORDER BY digest').all() as { digest: string; size: number; mime: string }[];
        if (images.length) mkdirSync(join(stage, 'images'), { mode: 0o700 });
        for (const image of images) {
          if (!/^[a-f0-9]{64}$/.test(image.digest) || image.mime !== 'image/png') throw new Error('Invalid paired image reference');
          const raw = readPaymentImage(db, image.digest);
          if (raw.length !== image.size) throw new Error('Paired image size mismatch');
          const prefix = join(stage, 'images', image.digest.slice(0, 2)); directory(prefix, true);
          save('images/' + image.digest.slice(0, 2) + '/' + image.digest + '.png', raw); sync(prefix);
        }
        if (images.length) sync(join(stage, 'images'));
        const posters=db.prepare('SELECT digest,size,mime FROM anime_poster_assets ORDER BY digest').all() as {digest:string;size:number;mime:string}[];
        if(posters.length)mkdirSync(join(stage,'anime-posters'),{mode:0o700});
        for(const poster of posters){const raw=readStoredPoster(posterRoot(db),poster.digest,poster.mime,poster.size),prefix=join(stage,'anime-posters',poster.digest.slice(0,2));directory(prefix,true);save('anime-posters/'+poster.digest.slice(0,2)+'/'+poster.digest+'.'+posterExtension(poster.mime),raw);sync(prefix);}
        if(posters.length)sync(join(stage,'anime-posters'));
        const m = Manifest.parse({ ...manifestFields(), ...(membership?{version:3,membership:'independent_non_authoritative'}:{}), id, createdAt, sequence, files, restoreEligible: false });
        const encoded = Buffer.from(JSON.stringify(m) + '\n');
        if (encoded.length > 4 * 1024 * 1024) throw new Error('Backup manifest exceeds supported size');
        write(join(stage, 'manifest.json'), encoded); sync(stage);
        renameSync(stage, join(root, id)); sync(root);
        return { id, createdAt, size: files.reduce((sum, file) => sum + file.size, 0), schema: m.schema };
      } finally { if (existsSync(stage)) rmSync(stage, { recursive: true }); }
    }).immediate();
  }
  const open = (id: string, latest?: Intent[]) => {const m=manifest(id);if(mode!=='original'&&isGroupManifest(m)!==(mode===GROUP_SCHEMA_VERSION))throw Error('Backup requires the matching scoped storage reader');return openStored(folder(id), latest);};
  return { capture, list, open, prune };
}
export type PairedBackups = NonNullable<ReturnType<typeof createPairedBackups>>;
export type GroupPairedBackups=NonNullable<ReturnType<typeof createGroupPairedBackups>>;

function verifiedFile(base: string, file: z.infer<typeof File>) {
  if (file.path.startsWith('images/') || file.path.startsWith('anime-posters/')) { directory(join(base, file.path.split('/')[0]!)); directory(join(base, dirname(file.path))); }
  const raw = read(join(base, file.path), file.size);
  if (raw.length !== file.size || hash(raw) !== file.sha256) throw new Error('Backup checksum mismatch');
  return raw;
}
function assertLayout(base: string, manifest: Manifest) {
  const files = new Set(['manifest.json', ...manifest.files.map(file => file.path)]);
  const folders = new Set(manifest.files.filter(file => file.path.startsWith('images/') || file.path.startsWith('anime-posters/')).flatMap(file => [file.path.split('/')[0]!, dirname(file.path)]));
  function visit(path: string, prefix = '') {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (entry.isSymbolicLink()) throw new Error('Unsafe backup layout');
      if (entry.isDirectory() && folders.has(relative)) visit(join(path, entry.name), relative + '/');
      else if (!entry.isFile() || !files.has(relative)) throw new Error('Unclassified backup entry');
    }
  }
  visit(base);
}
/** Read an immutable native archive without opening or altering its source DB. */
export function openPairedBackup(base:string,latest?:StoredIntent[]){return openPairedArchive(base,latest,REBUILD_SCHEMA_VERSION,decodeErasureJournal,(db,entries)=>readVerifiedErasureJournal(db,{read:()=>entries,append(){throw Error('Read-only backup ledger');}}),erasureRequestId);}
export function openGroupPairedBackup(base:string,latest?:GroupStoredIntent[]){
 const image=openPairedArchive(base,latest,GROUP_SCHEMA_VERSION,decodeGroupErasureJournal,(db,entries)=>readVerifiedGroupErasureJournal(db,{read:()=>entries}),groupStoredErasureMarker);
 groupBackupImages.add(image.db);return image;
}
function openPairedArchive<Intent extends GroupStoredIntent>(base:string,latest:Intent[]|undefined,mode:typeof REBUILD_SCHEMA_VERSION|typeof GROUP_SCHEMA_VERSION,decodeJournal:(source:string)=>Intent[],verify:(db:DB,entries:Intent[])=>unknown,marker:(entry:Intent)=>string){
  directory(base);
  const encoded = read(join(base, 'manifest.json'), 4 * 1024 * 1024), m = Manifest.parse(JSON.parse(encoded.toString('utf8')));
  if (basename(base) !== m.id) throw new Error('Backup directory name mismatch');
  if(isGroupManifest(m)!==(mode===GROUP_SCHEMA_VERSION))throw Error('Backup requires the matching scoped storage reader');
  assertLayout(base, m);
  let bytes: Buffer | undefined;
  let entries: Intent[] = [];
  for (const file of m.files) {
    const raw = verifiedFile(base, file);
    if (file.path === 'state.sqlite3') bytes = raw;
    if (file.path === 'state.erasures.jsonl') entries = decodeJournal(raw.toString('utf8'));
  }
  const copy = new Database(bytes!);
  try {
    copy.pragma('foreign_keys = ON');
    const version = copy.prepare('SELECT version FROM rebuild_schema').get() as { version: number } | undefined;
    if (version?.version !== m.schema || copy.pragma('integrity_check', { simple: true }) !== 'ok' || (copy.pragma('foreign_key_check') as unknown[]).length) throw new Error('Backup database integrity failure');
    verify(copy,entries);
    if (latest) {
      const current = new Map(latest.map(entry => [marker(entry), JSON.stringify(entry)]));
      if (entries.some(entry => current.get(marker(entry)) !== JSON.stringify(entry))) throw new Error('Latest erasure journal lost a historical intent');
    }
    if (m.version !== 1 && (copy.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}|undefined)?.lineage_id !== m.lineageId) throw new Error('Backup storage lineage mismatch');
    if(isGroupManifest(m)){
      if((copy.prepare('SELECT source_digest FROM group_isolation_migration WHERE id=1').get() as {source_digest:string}|undefined)?.source_digest!==m.isolationSourceDigest)throw Error('Backup group isolation source differs');
      for(const entry of latest??[])if('version'in entry&&(entry.version===4||entry.version===5||entry.version===6||entry.version===7)){if(entry.lineageId!==m.lineageId)throw Error('Latest erasure lineage differs');verifyGroupErasureSignature(copy,entry);}
      assertGroupSchema(copy);
    }else migrateDatabase(copy);
    // Manifest may not omit a referenced private image even if all listed hashes match.
    const imagePaths = m.files.filter(f => f.path.startsWith('images/')).map(f => f.path).sort();
    const referenced = (copy.prepare('SELECT digest,size FROM image_assets').all() as { digest: string; size: number }[]).map(image => {
      const path = 'images/' + image.digest.slice(0, 2) + '/' + image.digest + '.png';
      if (m.files.find(file => file.path === path)?.size !== image.size) throw new Error('Backup image pairing failure');
      return path;
    }).sort();
    if (JSON.stringify(imagePaths) !== JSON.stringify(referenced)) throw new Error('Backup image pairing failure');
    const posterPaths=m.files.filter(file=>file.path.startsWith('anime-posters/')).map(file=>file.path).sort();
    const posterRows=copy.prepare('SELECT digest,size,mime FROM anime_poster_assets ORDER BY digest').all() as {digest:string;size:number;mime:string}[];
    const referencedPosters=posterRows.map(poster=>{const path='anime-posters/'+poster.digest.slice(0,2)+'/'+poster.digest+'.'+posterExtension(poster.mime);if(m.files.find(file=>file.path===path)?.size!==poster.size)throw Error('Backup poster pairing failure');return path;}).sort();
    if(JSON.stringify(posterPaths)!==JSON.stringify(referencedPosters))throw Error('Backup poster pairing failure');
    return { db: copy, manifest: m, entries, fingerprint: hash(encoded),
      readPoster(digest:string){const poster=posterRows.find(row=>row.digest===digest);if(!poster)throw Error('Missing backup poster');const path='anime-posters/'+digest.slice(0,2)+'/'+digest+'.'+posterExtension(poster.mime);const file=m.files.find(row=>row.path===path);if(!file)throw Error('Missing backup poster');return verifiedFile(base,file);},
      readImage(digest: string) { const path = 'images/' + digest.slice(0, 2) + '/' + digest + '.png'; const file = m.files.find(f => f.path === path); if (!file) throw new Error('Missing backup image'); return verifiedFile(base, file); },
      assertUnchanged() { directory(base); assertLayout(base, m); if (!read(join(base, 'manifest.json'), 4 * 1024 * 1024).equals(encoded)) throw new Error('Backup manifest changed during recovery'); for (const file of m.files) verifiedFile(base, file); },
    };
  } catch (error) { copy.close(); throw error; }
}
