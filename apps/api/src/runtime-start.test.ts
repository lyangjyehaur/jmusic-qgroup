import {build} from 'esbuild';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {beforeAll,afterAll,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';

let buildRoot:string,entry:string,hadFailure=false;
const groupId='g_'+'a'.repeat(32),key='synthetic_runtime_original_partner_'+'a'.repeat(40);
beforeAll(async()=>{
 buildRoot=mkdtempSync(resolve(process.env.QGROUP_STAGE_DIR??'.','.runtime-test-web-'));entry=join(buildRoot,'start.mjs');
 const dependencies=Object.keys(JSON.parse(readFileSync(resolve('package.json'),'utf8')).dependencies);
 const result=await build({entryPoints:['apps/api/src/start.ts'],outfile:entry,bundle:true,platform:'node',format:'esm',external:dependencies,tsconfig:'tsconfig.rebuild.json',metafile:true,logLevel:'silent'});
 expect(Object.keys(result.metafile!.inputs).filter(path=>path.includes('/testsupport/')||path.endsWith('.test.ts'))).toEqual([]);
});
afterAll(()=>{if(!hadFailure)rmSync(buildRoot,{recursive:true,force:true});});
async function freePort(){
 const server=createServer();await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const port=(server.address() as {port:number}).port;await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;
}
it.each([false,true])('starts the built normal web entry with existing URLs and configuration (grouped=%s)',async grouped=>{
 const root=mkdtempSync(join(tmpdir(),'qgroup-web-start-')),path=join(root,'state.sqlite3'),db=openDatabase(path);fixture(db);
 db.exec("UPDATE events SET bot_enabled=0;UPDATE bot_settings SET config_json='{}'");
 if(grouped)migrateGroupIsolation(db,{sourceId:'web-start-unit',groupId,name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'});
 db.close();const web=join(root,'.rebuild-dist/web');mkdirSync(web,{recursive:true});writeFileSync(join(web,'index.html'),'<html lang="zh-Hant"><body>Fixture</body></html>');
 const port=await freePort(),origin='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,[entry],{cwd:root,env:{PATH:process.env.PATH,TMPDIR:process.env.TMPDIR,REBUILD_DB:path,REBUILD_PORT:String(port),REBUILD_HOST:'127.0.0.1',REBUILD_ORIGIN:origin,KANBAN_PUBLIC_API_KEYS:key,REBUILD_BOT_ENABLED:'0',REBUILD_BOT_SCHEDULE:'0'},stdio:['ignore','pipe','pipe']});
 let logs='',passed=false;child.stdout.on('data',bytes=>{logs+=bytes;});child.stderr.on('data',bytes=>{logs+=bytes;});
 const closed=new Promise<void>(resolve=>child.once('exit',()=>resolve()));
 try{
  let healthy=false;
  for(let attempt=0;attempt<100;attempt++){
   if(child.exitCode!==null||child.signalCode!==null)throw Error(logs||'Web exited before readiness');
   let response:Response|undefined;try{response=await fetch(origin+'/api/v2/health');}catch{/* Wait only for a live child. */}
   if(response?.ok){expect(await response.json()).toEqual({ok:true,project:'qgroup-unified-rebuild',schema:grouped?22:21});healthy=true;break;}
   await response?.arrayBuffer();
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  expect(healthy,logs).toBe(true);
  const session=await fetch(origin+'/api/v2/session',{headers:{cookie:'kanban_session=fixture-alice'}});expect(session.status).toBe(200);expect((await session.json()).authenticated).toBe(true);
  const activities=await fetch(origin+'/api/v2/activities',{headers:{cookie:'kanban_session=fixture-alice'}});expect(activities.status).toBe(200);expect((await activities.json()).events.length).toBeGreaterThan(0);
  const partner=await fetch(origin+'/api/public/v1/events',{headers:{authorization:'Bearer '+key}});expect(partner.status).toBe(200);expect((await partner.json()).api_version).toBe(1);
  for(const url of ['/activities',...(grouped?['/g/'+groupId+'/activities']:[])]){const response=await fetch(origin+url);expect(response.status).toBe(200);expect(await response.text()).toContain('Fixture');}
  passed=true;
 }catch(error){hadFailure=true;throw error;}finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
  const timer=setTimeout(()=>child.kill('SIGKILL'),5000);try{await closed;}finally{clearTimeout(timer);}
  if(passed&&child.exitCode===0)rmSync(root,{recursive:true,force:true});else{hadFailure=true;writeFileSync(join(root,'child.log'),logs,{mode:0o600});if(passed)expect(child.exitCode,logs).toBe(0);}
 }
},20000);
