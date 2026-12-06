import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,configureGroupBotBinding,requirePlatformRole,type DB} from '@qgroup/database';
import {defaultBotPolicy} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {loadBotConfig} from './config';
import {createMaintenanceState} from './maintenance-state';
const a='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),databases:DB[]=[];
afterEach(()=>{for(const db of databases.splice(0))db.close();});
function setup(){
 const db=openDatabase(':memory:');databases.push(db);fixture(db);
 const policy=defaultBotPolicy({enabled:true,dry_run:false});
 db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(policy));
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 db.exec("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')");
 const platform=requirePlatformRole(db,'alice','group_operations');
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id,c=provisionGroup(db,{name:'C',adminUserIds:['alice']},'offline:unit',moment).id;
 const bind=(id:string,target:string,revision=0,appId='app')=>configureGroupBotBinding(db,platform,id,{provider:'qq',appId,platformGroupId:target,qqGroupNumber:null,status:'active',revision},moment);
 bind(a,'qq-a');bind(b,'qq-b');bind(c,'qq-c',0,'other-app');
 db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id<>?').run(JSON.stringify(policy),a);
 const config=loadBotConfig({QQBOT_APP_ID:'app',KANBAN_BOT_GROUP:'never-used',KANBAN_DB:':memory:',KANBAN_BOT_DRY_RUN:'0'});
 const service=createMaintenanceState(db,config,{},()=>moment);
 const set=(id:string,patch:Partial<typeof policy>)=>db.prepare('UPDATE bot_settings SET revision=revision+1,config_json=? WHERE group_id=?').run(JSON.stringify({...policy,...patch}),id);
 const runtime=(id:string)=>db.prepare('SELECT * FROM group_bot_runtime WHERE group_id=?').get(id);
 return {db,b,c,service,set,bind,runtime};
}
it('enumerates only active app bindings and records independent group policy revisions',()=>{
 const s=setup(),before=s.runtime(s.c),value=s.service.refresh();
 expect(typeof value.revision).toBe('string');expect(value.group).toBeUndefined();expect(value.dryRun).toBe(false);
 expect(value.groups?.map(g=>g.groupId).sort()).toEqual([a,s.b].sort());
 for(const group of value.groups!){expect(group.state).toBe('live');expect(s.runtime(group.groupId)).toMatchObject({applied_revision:group.revision,checked_at:moment.toISOString(),last_attempt_at:null});}
 expect(value.groups?.find(g=>g.groupId===a)?.panel?.group).toBe('qq-a');expect(s.runtime(s.c)).toEqual(before);
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(s.b);
 expect(s.service.refresh().groups?.map(g=>g.groupId)).toEqual([a]);
});
it('uses the complete vector of authority revisions while retaining another group panel authority',()=>{
 const s=setup();s.db.prepare('UPDATE bot_settings SET revision=100 WHERE group_id=?').run(s.b);
 const first=s.service.refresh(),panel=first.groups!.find(g=>g.groupId===s.b)!.panel!;
 s.set(a,{dry_run:true});const next=s.service.refresh();
 expect(next.revision).not.toBe(first.revision);expect(next.groups!.find(g=>g.groupId===a)).toMatchObject({state:'dry_run',revision:1});
 expect(next.groups!.find(g=>g.groupId===a)!.panel).toBeUndefined();expect(next.groups!.find(g=>g.groupId===s.b)!.panel).toEqual(panel);expect(()=>s.service.panelsGuard(panel)).not.toThrow();
 expect(()=>s.service.panelsGuard({...panel,group:'qq-a'})).toThrow();expect(()=>s.service.panelsGuard({key:'f'.repeat(64),group:'qq-b'})).toThrow();
});
it('confines invalid policy and clears its applied marker without changing healthy group pacing',()=>{
 const s=setup();s.service.refresh();const before=s.runtime(s.b);
 s.db.prepare("UPDATE bot_settings SET revision=revision+1,config_json='broken' WHERE group_id=?").run(a);
 const value=s.service.refresh();expect(value.groups!.find(g=>g.groupId===a)).toEqual({groupId:a,revision:null,state:'invalid'});
 expect(value.groups!.find(g=>g.groupId===s.b)).toMatchObject({state:'live'});expect(s.runtime(a)).toMatchObject({applied_revision:null});expect(s.runtime(s.b)).toEqual(before);
 s.set(a,{groups:[{id:'foreign',name:'',replies:true,broadcast:false,welcome:false}]});expect(s.service.refresh().groups!.find(g=>g.groupId===a)!.state).toBe('invalid');
});
it('rechecks policy, bindings and group authority before panels and rejects ABA',()=>{
 for(const change of ['policy','binding','group','replies'] as const){
  const s=setup(),value=s.service.refresh(),panel=value.groups!.find(g=>g.groupId===a)!.panel!,other=value.groups!.find(g=>g.groupId===s.b)!.panel!;
  if(change==='policy'){s.set(a,{dry_run:true});s.set(a,{});}
  if(change==='binding'){s.bind(a,'qq-next',1);s.bind(a,'qq-a',2);}
  if(change==='group'){s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(a);s.db.prepare("UPDATE groups SET status='active',revision=revision+1 WHERE id=?").run(a);}
  if(change==='replies')s.set(a,{replies_enabled:false});
  expect(()=>s.service.panelsGuard(panel),change).toThrow();expect(()=>s.service.panelsGuard(other),change).not.toThrow();
 }
});
it('propagates storage failures and refuses recovery before policy state changes',()=>{
 const s=setup(),before=s.runtime(a);
 s.db.exec("CREATE TRIGGER reject_runtime BEFORE UPDATE ON group_bot_runtime BEGIN SELECT RAISE(ABORT,'unit write failure'); END");
 expect(()=>s.service.refresh()).toThrow('unit write failure');expect(s.runtime(a)).toEqual(before);
 s.db.exec('DROP TRIGGER reject_runtime');s.db.prepare('UPDATE rebuild_storage SET recovery_required=1').run();expect(()=>s.service.refresh()).toThrow('Recovery');
});
it('keeps schema 19 revision and destination behavior, rejecting stale or forged panel targets',()=>{
 const db=openDatabase(':memory:');databases.push(db);fixture(db);db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(defaultBotPolicy({enabled:true,dry_run:false})));
 const service=createMaintenanceState(db,loadBotConfig({KANBAN_BOT_GROUP:'legacy',KANBAN_BOT_DRY_RUN:'0'}),{},()=>moment);
 expect(service.refresh()).toEqual({revision:0,dryRun:false,group:'legacy'});
 expect(()=>service.panelsGuard({key:'0',group:'legacy'})).not.toThrow();expect(()=>service.panelsGuard({key:'0',group:'other'})).toThrow();
 db.prepare('UPDATE bot_settings SET revision=revision+1').run();expect(()=>service.panelsGuard({key:'0',group:'legacy'})).toThrow();
});
