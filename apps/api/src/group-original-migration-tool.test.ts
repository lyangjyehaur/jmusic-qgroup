import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,linkSync,mkdtempSync,mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import Database from 'better-sqlite3';
import {expect,it} from 'vitest';
import {openDatabase} from '../../../packages/database/src/index';
import {createOriginalGroupCandidate} from '../../../tools/migration/migrate-original-group';
const now=new Date('2026-12-13T00:00:00.000Z');
const sha=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
const helper=fileURLToPath(new URL('../../../tools/migration/preserve-original-files.py',import.meta.url));
function fixture(){
 const root=mkdtempSync(join(tmpdir(),'original-group-tool-'));chmodSync(root,0o700);
 const source=join(root,'source.sqlite3'),journal=join(root,'erasures.jsonl'),mapping=join(root,'mapping.json'),review=join(root,'review.json');
 const db=openDatabase(source);
 db.exec(`INSERT INTO users VALUES('admin','invalid-admin','管理者','before');
 INSERT INTO users VALUES('member','invalid-member','成員','before');
 INSERT INTO user_admin_roles VALUES('admin',1,7,'before');
 INSERT INTO events(id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
 VALUES('event-a','admin','活動','聚會','地點','2026-12-15T00:00:00Z','2026-12-14T00:00:00Z',10,'','before');
 INSERT INTO browser_sessions VALUES('isolated-session','member','2026-12-13T00:00:00.000Z');
 INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,status,created_at)
 VALUES('event-a','activity_published','pending','isolated-destination','{}','pending','before');
 INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,status,created_at)
 VALUES('event-a','activity_published','uncertain','isolated-destination','{}','sending','before');`);
 db.prepare("UPDATE sqlite_sequence SET seq=5000 WHERE name='bot_outbox'").run();
 const lineage=(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
 const sessions=db.prepare('SELECT * FROM browser_sessions ORDER BY rowid').all();
 const outbox=db.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all();
 db.pragma('wal_checkpoint(TRUNCATE)');db.pragma('journal_mode=DELETE');db.close();chmodSync(source,0o600);
 writeFileSync(journal,'',{mode:0o600});
 writeFileSync(mapping,JSON.stringify({sourceId:'isolated-smoke',groupId:'g_'+'a'.repeat(32),name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:isolated-smoke'}),{mode:0o600});
 function files(name:string){
  const directory=join(root,name);mkdirSync(directory,{mode:0o700});writeFileSync(join(directory,'fixture.bin'),'synthetic-original-file',{mode:0o600});
  const path=join(root,name+'-manifest.json');
  execFileSync('python3',['-B','-c',`import importlib.util,json,pathlib,sys
spec=importlib.util.spec_from_file_location('original_files',sys.argv[1]);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
manifest,_=module.inventory(pathlib.Path(sys.argv[2]));pathlib.Path(sys.argv[3]).write_text(json.dumps(manifest)+chr(10))`,helper,directory,path],{stdio:['ignore','pipe','pipe']});
  return {root:directory,manifest:{path,sha256:sha(readFileSync(path))}};
 }
 const media={images:files('source-images'),animePosters:files('source-posters')};
 const reviewData={version:2,kind:'qgroup-original-group-candidate-review',sourceCommit:'4563395fff44e62e88a6292f73377dd904b68328',sourceSha256:sha(readFileSync(source)),journalSha256:sha(readFileSync(journal)),mappingSha256:sha(readFileSync(mapping)),filesManifests:{images:media.images.manifest.sha256,animePosters:media.animePosters.manifest.sha256},lineageId:lineage,evaluatedAt:now.toISOString(),actorRef:'offline:isolated-smoke',preserveAuthorization:true,preserveOutbox:true,deploymentPerformed:false,releaseEligible:false};
 writeFileSync(review,JSON.stringify(reviewData),{mode:0o600});
 const input={source:{path:source,sha256:reviewData.sourceSha256},journal:{path:journal,sha256:reviewData.journalSha256},mapping:{path:mapping,sha256:reviewData.mappingSha256},review:{path:review,sha256:sha(readFileSync(review))},files:media,destination:join(root,'candidate')};
 return {root,source,journal,sessions,outbox,input};
}
it('preserves original sessions, uncertain work, external files and the next IDs through the real offline tool',()=>{
 const f=fixture(),result=createOriginalGroupCandidate(f.input,now);
 expect(result).toMatchObject({schema:20,allExternalFilesPreserved:true,authorizationPreserved:true,outboxPreserved:true,releaseEligible:false,deploymentPerformed:false});
 const candidate=new Database(join(f.input.destination,'candidate.sqlite3'));
 try{
  expect(candidate.prepare('SELECT * FROM browser_sessions ORDER BY rowid').all()).toEqual(f.sessions);
  const columns=Object.keys(f.outbox[0] as object).map(x=>'"'+x+'"').join(',');
  expect(candidate.prepare('SELECT '+columns+' FROM bot_outbox ORDER BY rowid').all()).toEqual(f.outbox);
  expect(candidate.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,status,created_at) VALUES(?,'event-a','activity_published','next-id','isolated-destination','{}','pending','before')").run('g_'+'a'.repeat(32)).lastInsertRowid).toBe(5001);
  expect(candidate.prepare("INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,'music_access_required',0,1,'before')").run('g_'+'a'.repeat(32)).lastInsertRowid).toBe(1);
  expect(candidate.pragma('integrity_check',{simple:true})).toBe('ok');expect(candidate.pragma('foreign_key_check')).toEqual([]);
 }finally{candidate.close();}
 for(const name of ['images','anime-posters'])expect(readFileSync(join(f.input.destination,name,'fixture.bin'),'utf8')).toBe('synthetic-original-file');
 expect(existsSync(join(f.input.destination,'.incomplete'))).toBe(false);
 expect(sha(readFileSync(f.source))).toBe(f.input.source.sha256);
 expect(sha(readFileSync(f.journal))).toBe(f.input.journal.sha256);
 expect(()=>createOriginalGroupCandidate(f.input,now)).toThrow();
},15000);
it('rejects unpinned, live, linked, public or changed originals before creating the candidate',()=>{
 const f=fixture();
 function rejected(work:()=>unknown){expect(work).toThrow();expect(existsSync(f.input.destination)).toBe(false);}
 rejected(()=>createOriginalGroupCandidate({...f.input,source:{...f.input.source,sha256:'a'.repeat(64)}},now));
 rejected(()=>createOriginalGroupCandidate(f.input,new Date(now.getTime()+1)));
 for(const suffix of ['-wal','-shm','-journal']){
  writeFileSync(f.source+suffix,'',{mode:0o600});try{rejected(()=>createOriginalGroupCandidate(f.input,now));}finally{unlinkSync(f.source+suffix);}
 }
 const alias=join(f.root,'source-alias');linkSync(f.source,alias);try{rejected(()=>createOriginalGroupCandidate(f.input,now));}finally{unlinkSync(alias);}
 chmodSync(f.source,0o644);try{rejected(()=>createOriginalGroupCandidate(f.input,now));}finally{chmodSync(f.source,0o600);}
 writeFileSync(join(f.input.files.images.root,'extra.bin'),'unreviewed',{mode:0o600});rejected(()=>createOriginalGroupCandidate(f.input,now));
 expect(sha(readFileSync(f.source))).toBe(f.input.source.sha256);
},15000);
it('runs the actual CLI with a reviewed input and rejects an external input-pin mismatch',()=>{
 const f=fixture(),input=join(f.root,'input.json');writeFileSync(input,JSON.stringify(f.input),{mode:0o600});
 const cli=fileURLToPath(new URL('../../../tools/migration/migrate-original-group.ts',import.meta.url));
 const tsx=fileURLToPath(new URL('../../../node_modules/tsx/dist/cli.mjs',import.meta.url));
 assert.throws(()=>execFileSync(process.execPath,[tsx,cli,input,'a'.repeat(64)],{stdio:['ignore','pipe','pipe']}));
 expect(existsSync(f.input.destination)).toBe(false);
 const result=JSON.parse(execFileSync(process.execPath,[tsx,cli,input,sha(readFileSync(input))],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
 expect(result).toMatchObject({schema:20,allExternalFilesPreserved:true,authorizationPreserved:true,outboxPreserved:true,releaseEligible:false,deploymentPerformed:false});
 expect(sha(readFileSync(f.source))).toBe(f.input.source.sha256);
},15000);

it('rejects a Boolean manifest version through the actual Python verifier without creating output',()=>{
 const f=fixture(),spec=f.input.files.images,manifest=JSON.parse(readFileSync(spec.manifest.path,'utf8'));
 manifest.version=true;writeFileSync(spec.manifest.path,JSON.stringify(manifest),{mode:0o600});
 const pin=sha(readFileSync(spec.manifest.path));
 expect(()=>execFileSync('python3',['-B',helper,'verify',spec.root,spec.manifest.path,pin],{stdio:['ignore','pipe','pipe']})).toThrow();
 expect(existsSync(f.input.destination)).toBe(false);expect(sha(readFileSync(f.source))).toBe(f.input.source.sha256);
},15000);
