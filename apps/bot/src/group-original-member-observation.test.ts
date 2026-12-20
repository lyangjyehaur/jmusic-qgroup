import Database from 'better-sqlite3';
import {chmodSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,configureGroupBotBinding,requirePlatformRole,type DB} from '@qgroup/database';
import {fixture} from '../../api/testsupport/fixture';
import {loadBotConfig,type BotConfig} from './config';
import {MemberObservation} from './member-observation';
import {createBotObserver} from './observability';
const now=new Date('2026-12-15T12:00:00.000Z'),a='g_'+'a'.repeat(32);
function withFixture(work:(db:DB,config:BotConfig,open:(config?:BotConfig)=>MemberObservation)=>void){
 const root=mkdtempSync(join(tmpdir(),'original-member-observation-'));chmodSync(root,0o700);
 const path=join(root,'site.sqlite3'),db=openDatabase(path);chmodSync(path,0o600);fixture(db);
 db.exec("INSERT INTO external_identities VALUES('qq','12345','known-alice','alice','unit','before'); INSERT INTO external_identities VALUES('qq','12345','known-bob','bob','unit','before')");
 const config=loadBotConfig({QQBOT_APP_ID:'synthetic-bot',QQBOT_APP_SECRET:'isolated-secret',KANBAN_DB:path,KANBAN_BOT_GROUP:'qq-original',KANBAN_BOT_LOG_DIR:join(root,'logs'),KANBAN_BOT_MEMBER_OBSERVE:'1',KANBAN_BOT_BOUND_QQ_APP_ID:'12345'});
 const stores:MemberObservation[]=[],observer=createBotObserver(()=>{});let passed=false;
 const open=(next=config)=>{const store=new MemberObservation(next,observer,()=>now);stores.push(store);return store;};
 try{work(db,config,open);passed=true;}finally{for(const store of stores.reverse())store.close();db.close();if(passed)rmSync(root,{recursive:true});}
}
function record(store:MemberObservation,group:string,subject:string,sequence=1){store.record({op:0,t:'GROUP_MESSAGE_CREATE',s:sequence,d:{id:'isolated-message-'+sequence,group_openid:group,timestamp:now.toISOString(),author:{member_openid:'isolated-member-'+sequence,union_openid:subject}}});}
function membershipRecord(store:MemberObservation,group:string,subject:string,sequence:number){store.record({op:0,t:'GROUP_MEMBER_ADD',s:sequence,d:{id:'isolated-membership-'+sequence,group_openid:group,timestamp:now.toISOString(),member_openid:'isolated-member-'+sequence,union_openid:subject}});}
function migrate(db:DB){migrateGroupIsolation(db,{sourceId:'original-member-observation',groupId:a,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},now);}
function inspect(store:MemberObservation,config:BotConfig){return JSON.parse(execFileSync('python3',['-B','deploy/inspect_official_group_events.py','--database',store.path,'--site-database',config.database],{encoding:'utf8'}));}
it('keeps the original observation snapshot through migration without requiring a membership rejoin',()=>withFixture((db,config,open)=>{
 const store=open();record(store,config.group,'known-bob');record(store,config.group,'pending-subject',2);
 const before=store.snapshot();expect(before.identities).toMatchObject({matched:1,pending:1,lookup_unavailable:false});
 migrate(db);db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(a);
 const image=db.serialize();expect(store.snapshot()).toEqual(before);expect(inspect(store,config).identities).toMatchObject({matched:1,pending:1,lookup_unavailable:false});expect(db.serialize()).toEqual(image);
}));
it('reopens the same private observation database after original-group migration without losing mappings or replaying events',()=>withFixture((db,config,open)=>{
 const first=open();record(first,config.group,'known-alice');record(first,config.group,'pending-subject',2);
 const before=first.snapshot();first.close();migrate(db);
 const image=db.serialize(),reopened=open(),after=reopened.snapshot();
 expect(after.identities).toEqual(before.identities);expect(after.events).toEqual(before.events);expect(after.probes).toEqual(before.probes);
 expect(after.source).toMatchObject({gap:1,connected:0,reconciliation_required:1});expect(db.serialize()).toEqual(image);
}));
it('matches a scoped QQ source only to its own members and preserves original and foreign observation evidence',()=>withFixture((db,config,open)=>{
 const original=open();record(original,config.group,'known-bob');const originalBefore=original.snapshot();migrate(db);
 db.exec("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')");
 const role=requirePlatformRole(db,'alice','group_operations'),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',now).id;
 configureGroupBotBinding(db,role,b,{provider:'qq',appId:config.appId,platformGroupId:'qq-b',qqGroupNumber:null,status:'active',revision:0},now);
 const scopedConfig={...config,group:'qq-b',logDirectory:join(config.logDirectory,'b')},store=open(scopedConfig);
 record(store,'qq-b','known-alice');record(store,'qq-b','known-bob',2);membershipRecord(store,'qq-original','foreign-private-subject',3);
 const image=db.serialize(),snapshot=store.snapshot();
 expect(snapshot.identities).toMatchObject({total:2,matched:1,pending:1,lookup_unavailable:false});
 expect(inspect(store,scopedConfig).identities).toMatchObject({total:2,matched:1,pending:1,lookup_unavailable:false});
 expect(snapshot.events).toMatchObject([{reason:'group_not_selected'},{reason:''},{reason:''}]);
 expect(original.snapshot().events).toEqual(originalBefore.events);expect(db.serialize()).toEqual(image);
 const privateDb=new Database(store.path,{readonly:true});try{expect(privateDb.prepare('SELECT subject FROM observation_identities ORDER BY subject').all()).toEqual([{subject:'known-alice'},{subject:'known-bob'}]);}finally{privateDb.close();}
}));
it('keeps the constructor scope when caller configuration changes and refuses a revoked scoped binding',()=>withFixture((db,config,open)=>{
 migrate(db);db.exec("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')");
 const role=requirePlatformRole(db,'alice','group_operations'),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',now).id;
 configureGroupBotBinding(db,role,b,{provider:'qq',appId:config.appId,platformGroupId:'qq-b',qqGroupNumber:null,status:'active',revision:0},now);
 const input={...config,group:'qq-b',logDirectory:join(config.logDirectory,'b')},store=open(input);record(store,'qq-b','known-alice');
 input.group='qq-original';input.appId='foreign-app';membershipRecord(store,'qq-original','foreign-private-subject',2);
 expect(store.snapshot().identities).toMatchObject({total:1,matched:1,pending:0,lookup_unavailable:false});
 expect(store.snapshot().events[0]).toMatchObject({reason:'group_not_selected'});
 configureGroupBotBinding(db,role,b,{provider:'qq',appId:config.appId,platformGroupId:'qq-b',qqGroupNumber:null,status:'disabled',revision:1},now);
 const image=db.serialize();expect(store.snapshot().identities).toMatchObject({matched:0,pending:0,lookup_unavailable:true});
 expect(inspect(store,config).identities).toMatchObject({matched:null,pending:null,lookup_unavailable:true});expect(db.serialize()).toEqual(image);
}));
