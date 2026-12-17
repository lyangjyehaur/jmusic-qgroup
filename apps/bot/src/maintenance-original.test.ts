import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,readBotPolicy,type DB} from '@qgroup/database';
import {defaultBotPolicy} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {loadBotConfig} from './config';
import {createMaintenanceState} from './maintenance-state';
import {openMaintenanceStorage} from './maintenance-startup';
import {originalMaintenanceGroup} from './maintenance-original';
import {BotOutboxWorker} from './outbox';
import {outboxStamp} from './outbox-store';

const group='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),databases:DB[]=[];
afterEach(()=>{for(const db of databases.splice(0))db.close();});
function setup(missing=false,path=':memory:') {
 const db=openDatabase(path);databases.push(db);fixture(db);
 const policy=defaultBotPolicy({enabled:true,dry_run:false,groups:null});
 db.prepare('UPDATE bot_settings SET revision=7,config_json=?').run(JSON.stringify(policy));
 if(missing)db.prepare('DELETE FROM bot_runtime WHERE id=1').run();
 const original=readBotPolicy(db);
 migrateGroupIsolation(db,{sourceId:'original-maintenance-unit',groupId:group,name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_BOT_GROUP:'original-target',KANBAN_DB:path,KANBAN_BOT_DRY_RUN:'0'});
 return {db,policy,original,config,service:createMaintenanceState(db,config,{},()=>moment)};
}

it.each([false,true])('preserves numeric original policy and optional runtime without a new binding (missing=%s)',missing=>{
 const s=setup(missing);
 expect(s.service.refresh()).toEqual({revision:s.original.revision,dryRun:false,group:'original-target'});
 const expected=missing?undefined:{applied_revision:7,checked_at:moment.toISOString()};
 expect(s.db.prepare('SELECT applied_revision,checked_at FROM bot_runtime WHERE id=1').get()).toEqual(expected);
 expect(s.db.prepare('SELECT applied_revision,checked_at FROM group_bot_runtime WHERE group_id=?').get(group)).toEqual(expected);
 expect(s.db.prepare('SELECT * FROM group_bot_bindings').all()).toEqual([]);
});

it.each([false,true])('starts the original maintenance protocol without inventing a missing runtime (missing=%s)',missing=>{
 const root=mkdtempSync(join(tmpdir(),'original-maintenance-')),path=join(root,'state.sqlite3');let success=false;
 const s=setup(missing,path);let opened:ReturnType<typeof openMaintenanceStorage>|undefined;
 try{
  s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app','original-target',NULL,'active',1,'unit')").run(group);
  opened=openMaintenanceStorage(s.config);
  expect(opened.kind).toBe('group');
  expect(createMaintenanceState(opened.db,s.config).refresh()).toMatchObject({revision:7,dryRun:false,group:'original-target'});
  expect(s.db.prepare('SELECT deployment_group FROM bot_runtime WHERE id=1').get()).toEqual(missing?undefined:{deployment_group:'original-target'});
  expect(s.db.prepare('SELECT deployment_group FROM group_bot_runtime WHERE group_id=?').get(group)).toEqual(missing?undefined:{deployment_group:'original-target'});
  expect(s.db.prepare('SELECT group_id FROM bot_groups').all()).toContainEqual({group_id:'original-target'});
  success=true;
 }finally{opened?.db.close();s.db.close();databases.splice(databases.indexOf(s.db),1);if(success)rmSync(root,{recursive:true,force:true});}
});

it('accepts the original panels guard message while keeping explicit target validation',()=>{
 const s=setup();s.service.refresh();
 expect(()=>s.service.panelsGuard()).not.toThrow();
 s.db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({...s.policy,replies_enabled:false}),group);
 expect(()=>s.service.panelsGuard()).not.toThrow();
 expect(()=>s.service.panelsGuard({key:'7',group:'foreign'})).toThrow();
 s.db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({...s.policy,dry_run:true}),group);
 expect(()=>s.service.panelsGuard()).toThrow('Panels suppressed by current policy');
});

it('switches to scoped policies as soon as another group exists without updating its runtime',()=>{
 const s=setup();s.service.refresh();
 const other=provisionGroup(s.db,{name:'Other',adminUserIds:['alice']},'offline:unit',moment).id;
 const originalRuntime=s.db.prepare('SELECT * FROM bot_runtime').all(),foreign=s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(other);
 expect(s.service.refresh()).toMatchObject({groups:[],dryRun:true});
 expect(()=>s.service.panelsGuard()).toThrow('Panels authority required');
 expect(s.db.prepare('SELECT * FROM bot_runtime').all()).toEqual(originalRuntime);
 expect(s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(other)).toEqual(foreign);
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(other);
 expect(originalMaintenanceGroup(s.db,s.config)).toBeUndefined();
});

it('keeps a replacement deployment or revoked app binding in scoped mode',()=>{
 const s=setup();
 s.db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app','verified-target',NULL,'active',1,'unit')").run(group);
 expect(originalMaintenanceGroup(s.db,s.config)).toBeUndefined();
 expect(originalMaintenanceGroup(s.db,{appId:'app',group:'verified-target'})).toBe(group);
 s.db.prepare("UPDATE group_bot_bindings SET status='disabled',revision=revision+1 WHERE group_id=?").run(group);
 expect(originalMaintenanceGroup(s.db,{appId:'app',group:'verified-target'})).toBeUndefined();
});

it('does not use original state after group disablement and rolls back failed policy tracking',()=>{
 const s=setup(),before=s.db.prepare('SELECT * FROM bot_runtime').all();
 s.db.exec("CREATE TRIGGER reject_original_runtime BEFORE UPDATE ON bot_runtime BEGIN SELECT RAISE(ABORT,'unit original runtime failure'); END");
 expect(()=>s.service.refresh()).toThrow('unit original runtime failure');
 expect(s.db.prepare('SELECT * FROM bot_runtime').all()).toEqual(before);
 s.db.exec('DROP TRIGGER reject_original_runtime');
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(group);
 expect(s.service.refresh()).toMatchObject({groups:[],dryRun:true});
 expect(s.db.prepare('SELECT * FROM bot_runtime').all()).toEqual(before);
});

it.each([false,true])('preserves original policy tracking on an empty outbox poll without a binding (missing=%s)',async missing=>{
 const s=setup(missing);s.service.refresh();
 const consumer=new BotOutboxWorker(s.db,s.config,{async post(){throw Error('No external delivery expected');}},{now:()=>moment});
 expect(await consumer.pollOnce()).toEqual({claimed:0,sent:0,simulated:0,skipped:0,failed:0,deferred:0});
 const expected=missing?undefined:{applied_revision:7,checked_at:outboxStamp(moment)};
 expect(s.db.prepare('SELECT applied_revision,checked_at FROM bot_runtime WHERE id=1').get()).toEqual(expected);
 expect(s.db.prepare('SELECT applied_revision,checked_at FROM group_bot_runtime WHERE group_id=?').get(group)).toEqual(expected);
 expect(s.db.prepare('SELECT group_id FROM bot_groups').all()).toContainEqual({group_id:'original-target'});
 expect(s.db.prepare('SELECT * FROM group_bot_bindings').all()).toEqual([]);
});

it('keeps original and foreign runtime unchanged on an empty poll after another group exists',async()=>{
 const s=setup();s.service.refresh();
 const other=provisionGroup(s.db,{name:'Other',adminUserIds:['alice']},'offline:unit',moment).id;
 const original=s.db.prepare('SELECT * FROM bot_runtime').all(),foreign=s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(other);
 const consumer=new BotOutboxWorker(s.db,s.config,{async post(){throw Error('No external delivery expected');}},{now:()=>moment});
 expect((await consumer.pollOnce()).claimed).toBe(0);
 expect(s.db.prepare('SELECT * FROM bot_runtime').all()).toEqual(original);
 expect(s.db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(other)).toEqual(foreign);
});
