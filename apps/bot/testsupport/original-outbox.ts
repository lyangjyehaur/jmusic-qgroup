import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {openDatabase,migrateGroupIsolation,recordBotDeployment,requirePlatformRole,configureGroupBotBinding,confirmOriginalBotHandover,type DB} from '@qgroup/database';
import {defaultBotPolicy} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
export const originalGroupId='g_'+'a'.repeat(32),originalTarget='original-destination',originalTime=new Date('2026-12-06T08:00:00Z');
export function originalOutboxFixture(prepare:(db:DB)=>void=()=>{},groups:'inherited'|'explicit'='inherited'){
 const db=openDatabase(':memory:');fixture(db);
 db.prepare("UPDATE events SET bot_enabled=1 WHERE id='listen'").run();
 const policy=defaultBotPolicy({enabled:true,dry_run:false,groups:groups==='inherited'?null:[{id:originalTarget,name:'原群',replies:true,broadcast:true,welcome:false}],min_interval_seconds:0});
 db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify(policy));recordBotDeployment(db,originalTarget);prepare(db);
 const old=new Database(db.serialize());old.pragma('foreign_keys = ON');
 const columns=old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {name:string}[];
 // Schema version is the explicitly required 19 -> 20 transition, checked
 // separately. Original business/storage rows remain exact comparisons.
 const projection=columns.filter(({name})=>name!=='rebuild_schema').map(({name})=>({name,fields:(old.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).map(c=>'"'+c.name+'"').join(',')}));
 migrateGroupIsolation(db,{sourceId:'original-unit',groupId:originalGroupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},originalTime);
 db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,'unit')").run();
 const platform=requirePlatformRole(db,'alice','group_operations');
 const bind=(revision=0,target=originalTarget,appId='app')=>configureGroupBotBinding(db,platform,originalGroupId,{provider:'qq',appId,platformGroupId:target,qqGroupNumber:null,status:'active',revision},originalTime);
 const source=db.prepare('SELECT * FROM group_original_bot_sources WHERE group_id=?').get(originalGroupId) as {source_id:string;source_digest:string;config_json:string;deployment_group:string};
 const input={groupId:originalGroupId,sourceId:source.source_id,sourceDigest:source.source_digest,appId:'app',platformGroupId:originalTarget,bindingRevision:1,
  sourcePolicyDigest:createHash('sha256').update(source.config_json).digest('hex'),sourceDeploymentGroup:source.deployment_group};
 const confirm=()=>confirmOriginalBotHandover(db,platform,input,originalTime);
 const compareTables=()=>projection.map(({name,fields})=>({name,
  old:old.prepare('SELECT rowid AS original_rowid,'+fields+' FROM "'+name+'" ORDER BY rowid').all(),
  candidate:db.prepare('SELECT rowid AS original_rowid,'+fields+' FROM "'+name+'"'+((db.prepare('PRAGMA table_info("'+name+'")').all() as {name:string}[]).some(c=>c.name==='group_id')&&!fields.includes('"group_id"')?' WHERE group_id=\''+originalGroupId+'\'':'')+' ORDER BY rowid').all()}));
 const schemaVersions=()=>({old:old.prepare('SELECT version,baseline FROM rebuild_schema').get(),candidate:db.prepare('SELECT version,baseline FROM rebuild_schema').get()});
 return {db,old,policy,platform,bind,confirm,input,compareTables,schemaVersions};
}
export function originalJob(db:DB,key:string,options:{groupId?:string;eventId?:string|null;pollId?:string|null;kind?:string;target?:string;channel?:string;status?:string;payload?:string;due?:string|null;retry?:string|null;sent?:string|null;simulated?:string|null;error?:string;claimedAt?:string|null;claimToken?:string;attempts?:number}={}){
 const fields=['event_id','poll_id','kind','dedupe_key','channel','target','payload_json','due_at','retry_at','status','created_at','sent_at','simulated_at','last_error','claimed_at','claim_token','attempts'];
 const values:unknown[]=[options.eventId===undefined?'listen':options.eventId,options.pollId??null,options.kind??'activity_published',key,options.channel??'group',options.target??'',options.payload??'{"text":"原通知","msg_type":0}',options.due??null,options.retry??null,options.status??'pending','2026-12-06T08:00:00+00:00',options.sent??null,options.simulated??null,options.error??'',options.claimedAt??null,options.claimToken??'',options.attempts??0];
 if(options.groupId){fields.unshift('group_id');values.unshift(options.groupId);}
 return Number(db.prepare('INSERT INTO bot_outbox('+fields.join(',')+') VALUES('+fields.map(()=>'?').join(',')+')').run(...values as (string|number|null)[]).lastInsertRowid);
}
