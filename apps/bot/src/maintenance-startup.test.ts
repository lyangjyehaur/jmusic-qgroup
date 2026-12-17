import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,configureGroupBotBinding,requirePlatformRole,type DB} from '@qgroup/database';
import {defaultBotPolicy} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {loadBotConfig} from './config';
import {openMaintenanceStorage,MaintenanceStartupRefusal} from './maintenance-startup';
import {createMaintenanceState} from './maintenance-state';

const a='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z');
async function withStorage(work:(db:DB,path:string)=>void|Promise<void>){
 const root=mkdtempSync(join(tmpdir(),'qgroup-maintenance-start-')),path=join(root,'state.sqlite3'),db=openDatabase(path);fixture(db);let passed=false;
 try{await work(db,path);passed=true;}finally{db.close();if(passed)rmSync(root,{recursive:true,force:true});}
}
function config(path:string){return loadBotConfig({QQBOT_APP_ID:'app',KANBAN_DB:path,KANBAN_BOT_GROUP:'untrusted-fallback',KANBAN_BOT_DRY_RUN:'0'});}
function setupGroups(db:DB){
 db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false})));
 migrateGroupIsolation(db,{sourceId:'startup-unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 db.exec("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')");
 const role=requirePlatformRole(db,'alice','group_operations'),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
 configureGroupBotBinding(db,role,a,{provider:'qq',appId:'app',platformGroupId:'qq-a',qqGroupNumber:null,status:'active',revision:0},moment);
 configureGroupBotBinding(db,role,b,{provider:'qq',appId:'another-app',platformGroupId:'qq-b',qqGroupNumber:null,status:'active',revision:0},moment);
 return b;
}

it('keeps the original single-group startup policy and destination without touching pending work',()=>withStorage((db,path)=>{
 db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,created_at) VALUES('listen','original','pending','old-target','{}','unit')").run();
 const before=db.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all(),opened=openMaintenanceStorage(config(path));
 try{expect(opened.kind).toBe('single');expect(createMaintenanceState(opened.db,config(path)).refresh()).toMatchObject({group:'untrusted-fallback'});expect(db.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all()).toEqual(before);expect(db.prepare('SELECT deployment_group FROM bot_runtime').get()).toEqual({deployment_group:'untrusted-fallback'});}finally{opened.db.close();}
}));

it('starts scoped maintenance only for the current app and preserves foreign runtime, pending intents and old observations',()=>withStorage((db,path)=>{
 const b=setupGroups(db),foreign=db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(b),observations=db.prepare('SELECT * FROM bot_groups ORDER BY rowid').all();
 db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,created_at) VALUES(?,'listen','original','legacy-pending','qq-a','{\"text\":\"original\"}','unit')").run(a);
 const before=db.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all(),opened=openMaintenanceStorage(config(path));
 try{
  expect(opened.kind).toBe('group');const state=createMaintenanceState(opened.db,config(path)).refresh();expect(state.groups?.map(row=>row.groupId)).toEqual([a]);
  expect(db.prepare('SELECT deployment_group FROM group_bot_runtime WHERE group_id=?').get(a)).toEqual({deployment_group:'qq-a'});
  expect(db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(b)).toEqual(foreign);expect(db.prepare('SELECT * FROM bot_outbox ORDER BY rowid').all()).toEqual(before);
  expect(db.prepare('SELECT * FROM bot_groups ORDER BY rowid').all()).toEqual(observations);expect(db.prepare('SELECT platform_group_id FROM group_bot_observations WHERE group_id=?').all(a)).toEqual([{platform_group_id:'qq-a'}]);
 }finally{opened.db.close();}
}));

it.each([false,true])('rejects unresolved sending before deployment or claims (grouped=%s)',grouped=>withStorage((db,path)=>{
 if(grouped)setupGroups(db);
 db.prepare('INSERT INTO bot_outbox('+ (grouped?'group_id,':'')+"event_id,kind,dedupe_key,target,payload_json,status,created_at) VALUES("+(grouped?'?,':'')+"'listen','unknown','sending','original-target','{}','sending','unit')").run(...(grouped?[a]:[]));
 const before=db.serialize();let refusal:unknown;try{openMaintenanceStorage(config(path));}catch(error){refusal=error;}
 expect(refusal).toBeInstanceOf(MaintenanceStartupRefusal);expect(refusal).toMatchObject({reason:'unreviewed_sending'});expect(db.serialize()).toEqual(before);
}));

it('rejects unsupported schema without upgrading it or claiming pending work',()=>withStorage((db,path)=>{
 db.prepare('UPDATE rebuild_schema SET version=18').run();const before=db.serialize();
 expect(()=>openMaintenanceStorage(config(path))).toThrow(MaintenanceStartupRefusal);expect(db.serialize()).toEqual(before);
}));

it('refuses a grouped recovery candidate without modifying any bot state',()=>withStorage((db,path)=>{
 setupGroups(db);db.prepare('UPDATE rebuild_storage SET recovery_required=1').run();const before=db.serialize();
 expect(()=>openMaintenanceStorage(config(path))).toThrow(/offline review/);expect(db.serialize()).toEqual(before);
}));
