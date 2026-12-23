import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import Database from 'better-sqlite3';
import {it,expect} from 'vitest';
import {LiveStore} from './live-store';

it('stages WAL-backed live recovery with notifications off and no unresolved replay',()=>{
 const root=mkdtempSync(join(tmpdir(),'live-recovery-')),source=join(root,'source.sqlite3'),store=new LiveStore(source),workspace=fileURLToPath(new URL('../../../',import.meta.url));
 try{
  store.add({roomId:5440,uid:1,name:'Streamer',title:'Live',coverSource:'',liveStatus:1,checkedAt:new Date().toISOString()});
  const db=new Database(source);
  try{
   db.prepare('UPDATE live_notifications SET enabled=1').run();
   for(const [status,started] of [['sent',1],['sending',1],['pending',0]] as const)db.prepare('INSERT INTO live_bot_outbox(session_id,payload_json,created_at,status,request_started) VALUES(?,?,?,?,?)').run(randomUUID(),'{}',new Date().toISOString(),status,started);
  }finally{db.close();}
  const capture=spawnSync('python3',['-B','-c',"import sys,json,os;sys.path.insert(0,sys.argv[1]);from live_backup import capture;print(json.dumps(capture(sys.argv[2],sys.argv[3],os.getuid())))",join(workspace,'deploy'),source,join(root,'unit.live.sqlite3')],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
  expect(capture.status,capture.stderr).toBe(0);const record=JSON.parse(capture.stdout),marker=join(root,'unit.complete.json');
  writeFileSync(marker,JSON.stringify({liveMonitoring:record}),{mode:0o600});
  const before=readFileSync(join(root,'unit.live.sqlite3'));
  for(const suffix of ['one','two']){
   const target=join(root,suffix),result=spawnSync('python3',['-B',join(workspace,'deploy/live_restore.py'),'--marker',marker,'--output',target],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
   expect(result.status,result.stderr).toBe(0);expect(JSON.parse(result.stdout)).toMatchObject({notificationsDisabled:true,retiredUnresolvedNotices:2,productionActivated:false});
   const restored=new Database(join(target,'live-monitor.sqlite3'),{readonly:true});
   try{
    expect(restored.prepare('SELECT enabled FROM live_notifications').get()).toEqual({enabled:0});
    expect(restored.prepare('SELECT status,request_started FROM live_bot_outbox ORDER BY id').all()).toEqual([{status:'sent',request_started:1},{status:'skipped',request_started:1},{status:'skipped',request_started:0}]);
   }finally{restored.close();}
  }
  expect(readFileSync(join(root,'unit.live.sqlite3'))).toEqual(before);expect(store.notifications().enabled).toBe(true);
  writeFileSync(join(root,'unit.live.sqlite3'),'altered');
  const altered=spawnSync('python3',['-B',join(workspace,'deploy/live_restore.py'),'--marker',marker,'--output',join(root,'invalid')],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});expect(altered.status).not.toBe(0);
 }finally{store.close();rmSync(root,{recursive:true,force:true});}
});
