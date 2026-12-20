import {GROUP_SCHEMA_VERSION} from '@qgroup/database';
import {constants,closeSync,fsyncSync,mkdirSync,openSync,readdirSync,renameSync,rmSync,writeFileSync,lstatSync,readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {digest,parseJson} from '../../packages/runtime/src/strict-json';
import {pinRollbackTree,sourceDirectory,sourceStat} from '../../packages/runtime/src/private-source-files';
import {encode,privateDirectory,privateFile,readRollbackErasureAuthority} from '../../apps/api/src/erasure-authority-protocol';
import {RecoveryActivationReview,RecoveryActivationManifest,createActivatedRecoveryImage,readRecoveryActivation} from '../../apps/api/src/recovery-activation-protocol';
import {withGroupActivationLock} from './group-activation-lock';
const absolute=z.string().refine(path=>resolve(path)===path),sha=z.string().regex(/^[a-f0-9]{64}$/),document=z.object({path:absolute,sha256:sha}).strict();
export const GroupRecoveryActivationInput=z.object({candidateRoot:absolute,candidateManifestSha256:sha,authorityRoot:absolute,authoritySha256:sha,authorityCheckpoint:document,
 review:document,evidence:z.object({source:document,capture:document,versions:document,bot:document}).strict(),destination:absolute}).strict();
export type GroupRecoveryActivationInputValue=z.infer<typeof GroupRecoveryActivationInput>;
const recoveryPath=z.string().regex(/^(?:unified\.sqlite3|unified\.erasures\.jsonl|images\/[a-f0-9]{2}\/[a-f0-9]{64}\.png|anime-posters\/[a-f0-9]{2}\/[a-f0-9]{64}\.(?:jpg|png|webp)|(?:bot-evidence|bot-logs)\/(?:bot-group-state(?:-[a-f0-9]{20})?\.json|bot-health\.json|bot-events\.jsonl(?:\.[1-4])?))$/);
const RecoverySource=z.object({version:z.literal(2),schema:z.literal(GROUP_SCHEMA_VERSION),createdAt:z.iso.datetime(),lineageId:z.string().regex(/^[a-f0-9]{32}$/),isolationSourceDigest:sha,backup:sha,checkpoint:sha,ledger:sha,domain:z.record(z.string(),sha),files:z.array(z.object({path:recoveryPath,size:z.number().int().nonnegative().safe().max(512*1024*1024),sha256:sha}).strict()),authenticationRevoked:z.literal(true),recoveryRequired:z.literal(true),releaseEligible:z.literal(false),botDeliveryReview:z.array(z.object({id:z.number().int().positive().safe(),status:z.string(),attempts:z.number().int().nonnegative(),simulated_at:z.string().nullable()}).strict()),remaining:z.array(z.string())}).strict().refine(row=>new Set(row.files.map(file=>file.path)).size===row.files.length&&row.files.some(file=>file.path==='unified.sqlite3')&&row.files.some(file=>file.path==='unified.erasures.jsonl'));
const decode=(raw:Buffer)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
function write(path:string,bytes:Buffer){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
function sync(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
function inside(a:string,b:string){return a===b||a.startsWith(b+'/');}
const InterruptedActivation=z.object({version:z.literal(1),kind:z.literal('qgroup-group-activation-reservation'),nonce:z.string().regex(/^[a-f0-9]{32}$/),inputSha256:sha,createdAt:z.iso.datetime()}).strict();
type Interrupted=z.infer<typeof InterruptedActivation>;
// Only our versioned reservation and exact expected bytes authorize removal.
// Legacy empty reservations, unknown files, links and changed sources remain blocked.
function verifyInterruptedTree(root:string,files:{path:string;bytes:Buffer}[],complete=false){
 const wanted=new Map(files.map(file=>[file.path,file.bytes])),directories=new Set<string>();
 for(const file of files)for(let folder=dirname(file.path);folder!=='.';folder=dirname(folder))directories.add(folder);
 const seen=new Set<string>();
 function visit(path:string){const stat=lstatSync(path);if(!stat.isDirectory()||(stat.mode&0o7777)!==0o700||stat.uid!==process.getuid?.())throw Error('Unsafe interrupted group activation directory');
  for(const entry of readdirSync(path,{withFileTypes:true})){const child=join(path,entry.name),rel=child.slice(root.length+1),stat=lstatSync(child);
   if(stat.isDirectory()){if(!directories.has(rel))throw Error('Unknown interrupted group activation directory');visit(child);}
   else{const bytes=wanted.get(rel);if(!bytes||!stat.isFile()||stat.nlink!==1||(stat.mode&0o7777)!==0o600||stat.uid!==process.getuid?.())throw Error('Unsafe interrupted group activation member');
    const actual=readFileSync(child);if(actual.length>bytes.length||!actual.equals(bytes.subarray(0,actual.length))||complete&&actual.length!==bytes.length)throw Error('Interrupted group activation bytes differ');seen.add(rel);}
  }
 }
 visit(root);if(complete&&seen.size!==wanted.size)throw Error('Published group activation inventory differs');
}
/** Offline copy only. An externally pinned review binds the exact restored
 * image to the retained authority; no authority generation is replaced. */
export function activateGroupRecoveryCopy(raw:GroupRecoveryActivationInputValue,now=new Date(),assertBoundary?:()=>void){
 const input=GroupRecoveryActivationInput.parse(raw);sourceDirectory(dirname(input.destination));
 return withGroupActivationLock(input.destination+'.recovery-owner.sqlite3',assertOwner=>{
  const reservation=input.destination+'.recovery-lock';let interrupted:Interrupted|undefined;
  if(sourceStat(reservation)!==null){const file=privateFile(reservation,4096);if(!file.bytes)throw Error('Missing group activation reservation');
   interrupted=InterruptedActivation.parse(parseJson(decode(file.bytes)));
   if(interrupted.inputSha256!==digest(encode(input))||Date.parse(interrupted.createdAt)>now.getTime())throw Error('Interrupted group activation belongs to different inputs');
  }
  return activateLocked(input,interrupted?new Date(interrupted.createdAt):now,()=>{assertOwner();const value=assertBoundary?.();assertOwner();return value;},interrupted);
 });
}
function activateLocked(raw:GroupRecoveryActivationInputValue,now:Date,assertBoundary:(()=>void)|undefined,interrupted:Interrupted|undefined){
 const input=GroupRecoveryActivationInput.parse(raw),parent=sourceDirectory(dirname(input.destination));
 if(sourceStat(input.destination)!==null&&!interrupted)throw Error('Recovery activation destination exists');
 for(const source of [input.candidateRoot,input.authorityRoot,input.authorityCheckpoint.path,input.review.path,...Object.values(input.evidence).map(file=>file.path)])if(inside(source,input.destination)||inside(input.destination,source))throw Error('Recovery activation source and destination overlap');
 privateDirectory(input.candidateRoot);const tree=pinRollbackTree(input.candidateRoot),manifestFile=privateFile(join(input.candidateRoot,'recovery-manifest.json'),4*1024*1024);
 if(!manifestFile.bytes||manifestFile.sha256!==input.candidateManifestSha256)throw Error('Group recovery source manifest pin differs');
 const source=RecoverySource.parse(parseJson(decode(manifestFile.bytes))),held=source.files.map(file=>{const saved=privateFile(join(input.candidateRoot,file.path),file.size);if(!saved.bytes||saved.bytes.length!==file.size||saved.sha256!==file.sha256)throw Error('Group recovery source file differs');return {...file,saved};});
 function inventory(){const paths:string[]=[];function visit(path:string){for(const item of readdirSync(join(input.candidateRoot,path),{withFileTypes:true})){const rel=path?path+'/'+item.name:item.name;if(item.isDirectory())visit(rel);else paths.push(rel);}}visit('');if(JSON.stringify(paths.sort())!==JSON.stringify(['recovery-manifest.json',...source.files.map(file=>file.path)].sort()))throw Error('Group recovery source inventory differs');}
 const authority=readRollbackErasureAuthority(input.authorityRoot,input.authoritySha256),checkpoint=privateFile(input.authorityCheckpoint.path,512*1024*1024);
 if(!checkpoint.bytes||checkpoint.sha256!==input.authorityCheckpoint.sha256||checkpoint.sha256!==authority.manifest.checkpointSha256)throw Error('Group recovery retained checkpoint pin differs');
 const reviewFile=privateFile(input.review.path,4*1024*1024);if(!reviewFile.bytes||reviewFile.sha256!==input.review.sha256)throw Error('Group recovery review external pin differs');const review=RecoveryActivationReview.parse(parseJson(decode(reviewFile.bytes)));
 if(review.version!==2)throw Error('Group recovery requires a scoped native service review');
 const evidence=Object.entries(input.evidence).map(([name,spec])=>{const saved=privateFile(spec.path,4*1024*1024);if(!saved.bytes||saved.sha256!==spec.sha256||spec.sha256!==review.evidence[name as keyof typeof review.evidence])throw Error('Group recovery evidence pin differs');const doc=parseJson(decode(saved.bytes));if(doc===null||typeof doc!=='object'||Array.isArray(doc))throw Error('Group recovery evidence must be a review document');return {name,saved};});
 const get=(path:string)=>held.find(file=>file.path===path)!.saved.bytes!,image=get('unified.sqlite3'),journal=get('unified.erasures.jsonl');
 if(review.authorityManifestSha256!==input.authoritySha256||review.authorityHeadSha256!==digest(encode(authority.head))||review.authorityCheckpointSha256!==checkpoint.sha256||review.lineageId!==source.lineageId||review.isolationSourceDigest!==source.isolationSourceDigest||review.journalSha256!==source.ledger||!journal.equals(authority.ledgers.unified))throw Error('Group recovery review is stale or belongs to another authority');
 if(authority.records.some(row=>row.domain!=='unified'))throw Error('Old-service erasures require forward projection before group activation');
 if(Date.parse(review.reviewedAt)>now.getTime()||Date.parse(review.reviewedAt)<Math.max(Date.parse(source.createdAt),Date.parse(authority.manifest.createdAt)))throw Error('Group recovery review must follow the pinned sources');
 const activated=createActivatedRecoveryImage(image,journal,review);
 const activationFiles=[{path:'review.json',bytes:reviewFile.bytes},{path:'source-checkpoint.sqlite3',bytes:image},{path:'activated-checkpoint.sqlite3',bytes:activated.image},{path:'unified.erasures.jsonl',bytes:journal},...evidence.map(({name,saved})=>({path:name==='versions'?'version-review.json':name+'-review.json',bytes:saved.bytes!}))];
 const receipt=RecoveryActivationManifest.parse({version:2,kind:'qgroup-private-recovery-activation',createdAt:now.toISOString(),sourcePackageSha256:authority.manifest.sourcePackageSha256,botStateSha256:review.botStateSha256,reviewSha256:input.review.sha256,checkpointSha256:digest(image),activatedCheckpointSha256:digest(activated.image),journalSha256:source.ledger,lineageId:source.lineageId,authorityCheckpointSha256:checkpoint.sha256,isolationSourceDigest:source.isolationSourceDigest,authorityHead:authority.head,files:activationFiles.map(file=>({path:file.path,size:file.bytes.length,sha256:digest(file.bytes)})),schema:GROUP_SCHEMA_VERSION,schemaSha256:activated.schemaSha256,tables:activated.tables,deploymentPerformed:false,releaseEligible:false}),receiptBytes=encode(receipt),receiptPin=digest(receiptBytes);
 const files=[...held.map(file=>({path:'data/'+file.path,bytes:file.path==='unified.sqlite3'?activated.image:file.saved.bytes!})),{path:'recovery/recovery-manifest.json',bytes:manifestFile.bytes},...activationFiles.map(file=>({path:'activation/'+file.path,bytes:file.bytes})),{path:'activation/activation-manifest.json',bytes:receiptBytes}];
 function verifySources(){inventory();tree.assertUnchanged();manifestFile.assertUnchanged();authority.assertUnchanged();checkpoint.assertUnchanged();reviewFile.assertUnchanged();for(const file of held)file.saved.assertUnchanged();for(const file of evidence)file.saved.assertUnchanged();const current=sourceDirectory(dirname(input.destination));if(current.dev!==parent.dev||current.ino!==parent.ino)throw Error('Group recovery destination parent changed');}
 function sourcesHeld(){verifySources();const value:unknown=assertBoundary?.();if(value!==null&&(typeof value==='object'||typeof value==='function')&&'then'in value)throw Error('Group recovery activation guard must be synchronous');verifySources();}
 const output={version:2,kind:'qgroup-private-activated-group-recovery-copy',createdAt:now.toISOString(),schema:GROUP_SCHEMA_VERSION,sourceManifestSha256:input.candidateManifestSha256,authorityManifestSha256:input.authoritySha256,activationManifestSha256:receiptPin,files:files.map(file=>({path:file.path,size:file.bytes.length,sha256:digest(file.bytes)})),deploymentPerformed:false,releaseEligible:false};
 const expected=[...files,{path:'recovery-copy-manifest.json',bytes:encode(output)}],reservation=input.destination+'.recovery-lock';
 const result={status:'activated_private_group_recovery_copy' as const,schema:GROUP_SCHEMA_VERSION,activationManifestSha256:receiptPin,manifestSha256:digest(encode(output)),uncertainDeliveriesPreserved:review.deliveries.length,recoveredInterruption:!!interrupted,deploymentPerformed:false,releaseEligible:false};
 sourcesHeld();
 if(interrupted){
  const oldStage=join(dirname(input.destination),'.group-activation-'+interrupted.nonce);
  if(sourceStat(input.destination)!==null){verifyInterruptedTree(input.destination,expected,true);if(sourceStat(oldStage)!==null)throw Error('Both interrupted and published group activation trees exist');rmSync(reservation);sync(dirname(input.destination));return result;}
  if(sourceStat(oldStage)!==null){verifyInterruptedTree(oldStage,expected);rmSync(oldStage,{recursive:true});}
  rmSync(reservation);sync(dirname(input.destination));
 }
 const marker=InterruptedActivation.parse({version:1,kind:'qgroup-group-activation-reservation',nonce:randomBytes(16).toString('hex'),inputSha256:digest(encode(input)),createdAt:now.toISOString()});
 write(reservation,encode(marker));sync(dirname(input.destination));
 let stage:string|undefined=join(dirname(input.destination),'.group-activation-'+marker.nonce),created=false;
 try{
  mkdirSync(stage,{mode:0o700});created=true;
  const folders=new Set(['data','activation','recovery']);for(const file of files)for(let folder=dirname(file.path);folder!=='.';folder=dirname(folder))folders.add(folder);
  const ordered=[...folders].sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b));for(const folder of ordered)mkdirSync(join(stage,folder),{mode:0o700});for(const file of files)write(join(stage,file.path),file.bytes);
  write(join(stage,'recovery-copy-manifest.json'),encode(output));
  const activation=readRecoveryActivation(join(stage,'activation'),receiptPin,checkpoint.bytes,authority),outputTree=pinRollbackTree(stage);activation.assertUnchanged();for(const folder of ordered.reverse())sync(join(stage,folder));sync(stage);sourcesHeld();outputTree.assertUnchanged();
  if(sourceStat(input.destination)!==null)throw Error('Group recovery activation destination appeared');sourcesHeld();outputTree.assertUnchanged();renameSync(stage,input.destination);stage=undefined;sync(dirname(input.destination));
  return result;
 }finally{if(stage&&created)rmSync(stage,{recursive:true,force:true});rmSync(reservation);sync(dirname(input.destination));}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [path,pin,...extra]=process.argv.slice(2);if(!path||!pin||extra.length){process.stderr.write('Usage: npm run activate:group-recovery-copy -- <private-input.json> <external-input-sha256>\n');process.exitCode=1;}else try{const file=privateFile(path,4*1024*1024);if(!file.bytes||file.sha256!==pin)throw Error('Group activation input pin differs');const result=activateGroupRecoveryCopy(GroupRecoveryActivationInput.parse(parseJson(decode(file.bytes))),new Date(),()=>file.assertUnchanged());process.stdout.write(JSON.stringify(result)+'\n');}catch{process.stderr.write('Group recovery activation rejected. Preserve private sources; no service was started or message delivered.\n');process.exitCode=1;}}
