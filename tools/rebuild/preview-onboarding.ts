import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { openDatabase } from '@qgroup/database';
import { createApp } from '../../apps/api/src/app';
import { hash } from '../../apps/api/src/security';
import { erasureJournal, readVerifiedErasureJournal } from '../../apps/api/src/erasure-journal';

const [folder, portValue='5097', ...extra]=process.argv.slice(2),port=Number(portValue);
const requireMusic = extra.length === 1 && extra[0] === '--require-music';
if(!folder||extra.length && !requireMusic||!Number.isInteger(port)||port<1024||port>65535)throw Error('Usage: tsx tools/rebuild/preview-onboarding.ts <private-snapshot-directory> [port] [--require-music]');
const repository=resolve(import.meta.dirname,'../..'),privateRoot=realpathSync(join(repository,'artifacts/private')),root=realpathSync(folder);
if(!root.startsWith(privateRoot+'/'))throw Error('Use a private captured snapshot');
const manifest=JSON.parse(readFileSync(join(root,'preview-snapshot.json'),'utf8')) as {version:number;capturedAt:string;credentialsReplaced:boolean;deliveryDisabled:boolean;counts:Record<string,number>;files:{path:string;size:number;sha256:string}[]};
if(manifest.version!==1||!manifest.credentialsReplaced||!manifest.deliveryDisabled)throw Error('Snapshot isolation is unverified');
process.umask(0o077);
const workingRoot=mkdtempSync(join(privateRoot,'onboarding-preview-run-'));
for(const file of manifest.files){
 if(isAbsolute(file.path)||file.path.split('/').some(part=>part==='..'||part==='.'))throw Error('Invalid snapshot file');
 const source=realpathSync(join(root,file.path));if(!source.startsWith(root+'/'))throw Error('Snapshot file escapes root');
 const raw=readFileSync(source);if(raw.length!==file.size||createHash('sha256').update(raw).digest('hex')!==file.sha256)throw Error('Snapshot differs from captured manifest');
 const target=join(workingRoot,file.path);mkdirSync(dirname(target),{recursive:true,mode:0o700});copyFileSync(source,target);
}
// Offline migration occurs exclusively on this expendable copy.
const db=openDatabase(join(workingRoot,'state.sqlite3')),journal=erasureJournal(db);readVerifiedErasureJournal(db,journal);
if((db.prepare('SELECT count(*) n FROM bot_outbox').get()as{n:number}).n!==0)throw Error('Snapshot contains delivery work');
const newUser = 'onboarding-preview-new';
db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(newUser, randomBytes(32).toString('hex'), '成分試用（本機）', new Date().toISOString());
const filled = db.prepare("SELECT u.id FROM users u JOIN music_profiles p ON p.user_id=u.id AND p.erased_at IS NULL WHERE EXISTS(SELECT 1 FROM music_selections s WHERE s.profile_id=p.id) ORDER BY u.id LIMIT 1").get() as { id: string } | undefined;
const empty = db.prepare("SELECT u.id FROM users u WHERE NOT EXISTS(SELECT 1 FROM music_profiles p JOIN music_selections s ON s.profile_id=p.id WHERE p.user_id=u.id AND p.erased_at IS NULL) ORDER BY u.id LIMIT 1").get() as { id: string } | undefined;
if (!filled || !empty) throw Error('Snapshot must include accounts with and without saved music');
const registered = db.prepare("SELECT DISTINCT u.id FROM users u JOIN attendees a ON a.user_id=u.id JOIN events e ON e.id=a.event_id JOIN music_profiles p ON p.user_id=u.id AND p.erased_at IS NULL WHERE a.status IN ('confirmed','waiting','tentative') AND e.visibility='public' AND e.lifecycle!='draft' AND e.status!='deleted' AND NOT EXISTS(SELECT 1 FROM privacy_requests r WHERE r.user_id=u.id) ORDER BY u.id LIMIT 1").get() as { id: string } | undefined;
if (!registered) throw Error('Snapshot needs a registered music member');
const roles = [['new', newUser], ['filled', filled.id], ['empty', empty.id], ['registered', registered.id]] as const;
if (requireMusic) {
 db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(new Date().toISOString());
 db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run(newUser, new Date().toISOString());
}
const origin='http://127.0.0.1:'+port;
// Keep the HTML and its hashed assets together when another build runs.
const staticRoot=join(workingRoot,'web');cpSync(join(repository,'.rebuild-dist/web'),staticRoot,{recursive:true});
const app=createApp({db,origin,staticRoot,erasureJournal:journal,pairedBackupScheduling:false,musicTrendSampling:false,activityFormationScheduling:false,botEnabledDefault:false,activityBot:{enabled:false,scheduleEnabled:false},adminCredentialHash:()=>'',publicAPIKeys:()=>''});
app.addHook('onRequest', async (request, reply) => {
 const path = request.url.split('?')[0]!;
 const allowed = request.method === 'POST' && ([ '/api/v2/me/onboarding', '/api/v2/me/music/entries', '/api/v2/me/anime' ].includes(path) || requireMusic && path === '/api/v2/admin/music-access')
   || request.method === 'PUT' && ['/api/v2/me/music', '/api/v2/me/music/fields', '/api/v2/me/profile'].includes(path);
 if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !allowed) return reply.code(403).send({ code: 'PREVIEW_RESTRICTED', message: '隔離預覽僅開放成分引導操作。' });
});
for (const [role, user] of roles) app.get('/__preview/onboarding/' + role, async (_request, reply) => {
 const token = randomBytes(32).toString('base64url');
 db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(token), user, new Date().toISOString());
 return reply.setCookie('kanban_session', token, { path: '/', httpOnly: true, sameSite: 'lax' }).header('Cache-Control', 'no-store').redirect('/activities', 303);
});
writeFileSync(join(workingRoot,'preview-run.json'),JSON.stringify({capturedAt:manifest.capturedAt,counts:manifest.counts,localTestAccounts:1,onboardingOnly:true,profileNameAllowed:true,requireMusic})+'\n',{mode:0o600});
await app.listen({host:'127.0.0.1',port});
console.log(JSON.stringify({preview:origin+'/__preview/onboarding/new',capturedAt:manifest.capturedAt,counts:manifest.counts,localTestAccounts:1,onboardingOnly:true,profileNameAllowed:true,requireMusic,workingRoot}));
let stopping=false;async function stop(){if(stopping)return;stopping=true;await app.close();db.close();rmSync(workingRoot,{recursive:true});}
process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop());
