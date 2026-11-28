/** Local-only writable playlist preview. Captured source files remain immutable. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { openDatabase } from '@qgroup/database';
import { createApp } from '../../apps/api/src/app';
import { hash } from '../../apps/api/src/security';
import { erasureJournal, readVerifiedErasureJournal } from '../../apps/api/src/erasure-journal';

const [folder,portValue='5096',...extra]=process.argv.slice(2),port=Number(portValue);
if(!folder||extra.length||!Number.isInteger(port)||port<1024||port>65535)throw Error('Usage: tsx tools/rebuild/preview-playlist.ts <private-snapshot-directory> [port]');
const repository=resolve(import.meta.dirname,'../..'),root=realpathSync(folder),privateRoot=realpathSync(join(repository,'artifacts/private'));
if(!root.startsWith(privateRoot+'/'))throw Error('Preview snapshots must remain private');
const manifest=JSON.parse(readFileSync(join(root,'preview-snapshot.json'),'utf8')) as {version:number;capturedAt:string;credentialsReplaced:boolean;deliveryDisabled:boolean;counts:Record<string,number>;files:{path:string;size:number;sha256:string}[]};
if(manifest.version!==1||!manifest.credentialsReplaced||!manifest.deliveryDisabled)throw Error('Unverified snapshot isolation');
for(const file of manifest.files){
  if(isAbsolute(file.path)||file.path.split('/').some(p=>p==='..'||p==='.'))throw Error('Invalid preview path');
  const path=realpathSync(join(root,file.path)),raw=readFileSync(path);
  if(!path.startsWith(root+'/')||raw.length!==file.size||createHash('sha256').update(raw).digest('hex')!==file.sha256)throw Error('Captured snapshot differs');
}
process.umask(0o077);
const workingRoot=mkdtempSync(join(privateRoot,'playlist-preview-run-'));
for(const file of manifest.files){const target=join(workingRoot,file.path);mkdirSync(dirname(target),{recursive:true,mode:0o700});copyFileSync(join(root,file.path),target);}
const db=openDatabase(join(workingRoot,'state.sqlite3')),journal=erasureJournal(db);readVerifiedErasureJournal(db,journal);
if((db.prepare('SELECT count(*) n FROM bot_outbox').get() as {n:number}).n)throw Error('Preview contains delivery work');
const event=db.prepare(`SELECT e.id,e.owner_id FROM events e WHERE e.status!='deleted' AND e.lifecycle NOT IN('ended','cancelled','draft') AND e.archived_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=e.owner_id)
  AND EXISTS(SELECT 1 FROM attendees a WHERE a.event_id=e.id AND a.user_id IS NOT NULL AND a.user_id!=e.owner_id AND a.status IN('confirmed','waiting','tentative'))
  ORDER BY CASE WHEN e.category='约K' THEN 0 ELSE 1 END,CASE WHEN e.starts_at>=? THEN 0 ELSE 1 END,e.starts_at DESC LIMIT 1`).get(new Date().toISOString()) as {id:string;owner_id:string}|undefined;
if(!event)throw Error('Captured snapshot has no mutable activity with a participant');
const participant=db.prepare("SELECT user_id FROM attendees a WHERE event_id=? AND user_id IS NOT NULL AND user_id!=? AND status IN('confirmed','waiting','tentative') AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=a.user_id) ORDER BY CASE status WHEN 'confirmed' THEN 0 ELSE 1 END,seq LIMIT 1").get(event.id,event.owner_id) as {user_id:string};
const origin='http://127.0.0.1:'+port,app=createApp({db,origin,staticRoot:join(repository,'.rebuild-dist/web'),erasureJournal:journal,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false,activityBot:{enabled:false,scheduleEnabled:false},adminCredentialHash:()=>'',publicAPIKeys:()=>''});
// Expose only playlist writes on this disposable copy, never account/event/bot mutations.
app.addHook('onRequest',async(request,reply)=>{
  if(!['GET','HEAD','OPTIONS'].includes(request.method)&&(request.method!=='POST'||request.url!=='/api/v2/activities/'+event!.id+'/playlist'))return reply.code(403).send({code:'PREVIEW_RESTRICTED',message:'本機預覽只開放歌單操作。'});
});
app.get('/__preview/playlist',async(_request,reply)=>reply.type('text/html').send('<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1"><title>歌單 MVP 預覽</title><body style="font:16px system-ui;max-width:640px;margin:48px auto;padding:24px"><h1>歌單 MVP 預覽</h1><p>活動與名單來自 '+manifest.capturedAt.replace('T',' ').slice(0,16)+' UTC 的隔離副本。三首歌曲為本機示範，回覆不代表群友實際會唱。</p><p>只開放歌單操作，修改不會送往正式網站或群聊。</p><p><a href="/__preview/playlist/organizer">以發起者預覽</a></p><p><a href="/__preview/playlist/participant">以報名者預覽</a></p></body></html>'));
for(const role of ['organizer','participant'])app.get('/__preview/playlist/'+role,async(_request,reply)=>{
  const local=randomBytes(32).toString('base64url');db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(local),role==='organizer'?event.owner_id:participant.user_id,new Date().toISOString());
  return reply.setCookie('kanban_session',local,{path:'/',httpOnly:true,sameSite:'lax'}).header('Cache-Control','no-store').redirect('/activities/'+encodeURIComponent(event.id)+'?view=songs',303);
});
const token=randomBytes(32).toString('base64url');db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(token),event.owner_id,new Date().toISOString());
const cookie='kanban_session='+token,session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json(),headers={cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};
async function write(input:Record<string,unknown>){const result=await app.inject({method:'POST',url:'/api/v2/activities/'+event!.id+'/playlist',headers:{...headers,'idempotency-key':randomUUID()},payload:input});if(result.statusCode!==200)throw Error('Preview playlist setup failed: '+result.statusCode);return result.json();}
await write({command:'settings',revision:0,enabled:true,locked:false});let revision=1;
for(const song of [{title:'夜に駆ける',artist:'YOASOBI',version:''},{title:'残酷な天使のテーゼ',artist:'高橋洋子',version:''},{title:'千本桜',artist:'黒うさP feat. 初音ミク',version:''}]){const result=await write({command:'add',revision,song});revision=result.revision;}
await app.listen({host:'127.0.0.1',port});
console.log(JSON.stringify({preview:origin+'/__preview/playlist',capturedAt:manifest.capturedAt,counts:manifest.counts,playlistOnly:true,demonstrationSongs:3}));
let stopping=false;async function stop(){if(stopping)return;stopping=true;await app.close();db.close();rmSync(workingRoot,{recursive:true});}
process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop());
