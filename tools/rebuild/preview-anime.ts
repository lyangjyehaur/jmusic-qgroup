import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { openDatabase } from '@qgroup/database';
import { createApp } from '../../apps/api/src/app';
import { hash } from '../../apps/api/src/security';
import { erasureJournal, readVerifiedErasureJournal } from '../../apps/api/src/erasure-journal';

const [folder, portValue='5097', ...extra]=process.argv.slice(2),port=Number(portValue);
if(!folder||extra.length||!Number.isInteger(port)||port<1024||port>65535)throw Error('Usage: tsx tools/rebuild/preview-anime.ts <private-snapshot-directory> [port]');
const repository=resolve(import.meta.dirname,'../..'),privateRoot=realpathSync(join(repository,'artifacts/private')),root=realpathSync(folder);
if(!root.startsWith(privateRoot+'/'))throw Error('Use a private captured snapshot');
const manifest=JSON.parse(readFileSync(join(root,'preview-snapshot.json'),'utf8')) as {version:number;capturedAt:string;credentialsReplaced:boolean;deliveryDisabled:boolean;counts:Record<string,number>;files:{path:string;size:number;sha256:string}[]};
if(manifest.version!==1||!manifest.credentialsReplaced||!manifest.deliveryDisabled)throw Error('Snapshot isolation is unverified');
process.umask(0o077);
const workingRoot=mkdtempSync(join(privateRoot,'anime-preview-run-'));
for(const file of manifest.files){
 if(isAbsolute(file.path)||file.path.split('/').some(part=>part==='..'||part==='.'))throw Error('Invalid snapshot file');
 const source=realpathSync(join(root,file.path));if(!source.startsWith(root+'/'))throw Error('Snapshot file escapes root');
 const raw=readFileSync(source);if(raw.length!==file.size||createHash('sha256').update(raw).digest('hex')!==file.sha256)throw Error('Snapshot differs from captured manifest');
 const target=join(workingRoot,file.path);mkdirSync(dirname(target),{recursive:true,mode:0o700});copyFileSync(source,target);
}
// Offline migration occurs exclusively on this expendable copy.
const db=openDatabase(join(workingRoot,'state.sqlite3')),journal=erasureJournal(db);readVerifiedErasureJournal(db,journal);
if((db.prepare('SELECT count(*) n FROM bot_outbox').get()as{n:number}).n!==0)throw Error('Snapshot contains delivery work');
const users=['anime-preview-a','anime-preview-b'];
for(const[index,user]of users.entries())db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING').run(user,randomBytes(32).toString('hex'),'番劇試用 '+(index===0?'A':'B')+'（本機）',new Date().toISOString());
const origin='http://127.0.0.1:'+port;
// Keep the HTML and its hashed assets together when another build runs.
const staticRoot=join(workingRoot,'web');cpSync(join(repository,'.rebuild-dist/web'),staticRoot,{recursive:true});
const app=createApp({db,origin,staticRoot,erasureJournal:journal,pairedBackupScheduling:false,musicTrendSampling:false,activityFormationScheduling:false,botEnabledDefault:false,activityBot:{enabled:false,scheduleEnabled:false},adminCredentialHash:()=>'',publicAPIKeys:()=>''});
app.addHook('onRequest',async(request,reply)=>{
 if(!['GET','HEAD','OPTIONS'].includes(request.method)&&!(request.method==='POST'&&(/^\/api\/v2\/anime(?:\/a_[a-f0-9]{24})?$/.test(request.url)||request.url==='/api/v2/me/anime')))return reply.code(403).send({code:'PREVIEW_RESTRICTED',message:'本機預覽只開放番劇操作。'});
});
app.get('/__preview/anime',async(_request,reply)=>reply.header('Cache-Control','no-store').type('text/html; charset=utf-8').send('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>番劇本機預覽</title><body style="font:16px system-ui;max-width:640px;margin:48px auto;padding:24px;line-height:1.8"><h1>番劇本機預覽</h1><p>活動、帳號與音樂詞庫來自 '+manifest.capturedAt.replace('T',' ').slice(0,16)+' UTC 的隔離副本。番劇資料從公開 API 擷取；觀看與會唱紀錄由本機試用帳號填寫，不代表群友實際偏好。</p><p>只開放番劇操作，修改不會送往正式網站或群聊。</p><p><a href="/__preview/anime/a">使用本機試用 A</a>　<a href="/__preview/anime/b">使用本機試用 B</a>　<a href="/__preview/anime/guest">訪客瀏覽</a></p></body></html>'));
app.get('/__preview/anime/guest',async(_request,reply)=>reply.clearCookie('kanban_session',{path:'/'}).redirect('/anime',303));
for(const[role,user]of [['a',users[0]!],['b',users[1]!]])app.get('/__preview/anime/'+role,async(_request,reply)=>{
 const token=randomBytes(32).toString('base64url');db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(token),user,new Date().toISOString());
 return reply.setCookie('kanban_session',token,{path:'/',httpOnly:true,sameSite:'lax'}).header('Cache-Control','no-store').redirect('/anime',303);
});
// This opt-in seed uses real public metadata, never manufactured group preferences.
const seed=process.env.ANIME_PREVIEW_SEED;
if(seed){
 const ids=JSON.parse(readFileSync(seed,'utf8')) as number[];
 const token=randomBytes(32).toString('base64url');db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(token),users[0],new Date().toISOString());
 const cookie='kanban_session='+token,session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();
 for(const sourceId of ids){const result=await app.inject({method:'POST',url:'/api/v2/anime',headers:{cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf,'idempotency-key':randomUUID()},payload:{command:'import',sourceId,confirm:true}});if(result.statusCode!==200)throw Error('Public anime import failed: '+sourceId+' '+result.statusCode);}
}
writeFileSync(join(workingRoot,'preview-run.json'),JSON.stringify({capturedAt:manifest.capturedAt,counts:manifest.counts,localTestAccounts:users.length,animeOnly:true})+'\n',{mode:0o600});
await app.listen({host:'127.0.0.1',port});
console.log(JSON.stringify({preview:origin+'/__preview/anime',capturedAt:manifest.capturedAt,counts:manifest.counts,localTestAccounts:2,animeOnly:true,workingRoot}));
let stopping=false;async function stop(){if(stopping)return;stopping=true;await app.close();db.close();rmSync(workingRoot,{recursive:true});}
process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop());
