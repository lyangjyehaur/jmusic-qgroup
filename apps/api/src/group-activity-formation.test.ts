import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupTask,requireGroupMember,requirePlatformRole,configureGroupBotBinding,enqueueFormationCancellationDelivery,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {eventRow} from './activity-arrangements';
import {finalizeDueActivityFormations} from './activity-formation';
import {finalizeGroupActivityFormations,finalizeActiveGroupActivityFormations} from './group-activity-formation';
import {createActivityBot} from './activity-bot';
import {createGroupActivityBot} from './group-activity-bot';
import {readGroupEvent} from './group-activities-repository';
import {createApp} from './app';
const group='g_'+'a'.repeat(32),start=new Date('2026-12-10T11:00:00Z'),defaults={enabled:true,baseURL:'https://formation.invalid',keyboard:true},cleanup:DB[]=[];
afterEach(()=>{for(const db of cleanup.splice(0))db.close();});
function source(count=1){
 const db=openDatabase(':memory:');cleanup.push(db);fixture(db);
 db.prepare("UPDATE events SET starts_at=?,deadline=?,duration_hours=4,minimum_participants=2,bot_enabled=1 WHERE id='listen'").run(start.toISOString(),new Date(start.getTime()+4*3600000).toISOString());
 db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({enabled:true,groups:[{id:'qq-a',name:'',broadcast:true,replies:true}]}));
 for(let i=0;i<count;i++)db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'listen','bob',?,'manager','confirmed','before','before')").run('person-'+i,'原人員 '+i);
 return db;
}
function migrate(db:DB){
 migrateGroupIsolation(db,{sourceId:'unit',groupId:group,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},start);
 db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,?)").run(start.toISOString());const operator=requirePlatformRole(db,'alice','group_operations');
 const bind=(groupId:string,target:string)=>configureGroupBotBinding(db,operator,groupId,{provider:'qq',appId:'app',platformGroupId:target,qqGroupNumber:null,status:'active',revision:0},start);bind(group,'qq-a');return {bind};
}
const business=(db:DB,g?:string)=>['events','attendees','event_audit','notifications','settlements','finance_entries'].map(table=>db.prepare('SELECT * FROM '+table+(g?' WHERE group_id=?':'')+' ORDER BY rowid').all(...g?[g]:[]).map(row=>{const {group_id,...value}=row as Record<string,unknown>;void group_id;return value;}));
it.each([1,2])('matches original start decisions, audit, notices and preserved business rows for %i confirmed people',count=>{
 const old=source(count),db=source(count);migrate(db);
 expect(finalizeDueActivityFormations(old,new Date(start.getTime()-1),defaults)).toEqual([]);expect(finalizeGroupActivityFormations(db,requireGroupTask(db,group,'activity_formation'),new Date(start.getTime()-1),defaults)).toEqual([]);
 const original=finalizeDueActivityFormations(old,start,defaults),result=finalizeGroupActivityFormations(db,requireGroupTask(db,group,'activity_formation'),start,defaults);expect(result).toEqual(original);expect(business(db,group)).toEqual(business(old));
 const before=db.serialize();expect(finalizeGroupActivityFormations(db,requireGroupTask(db,group,'activity_formation'),new Date(start.getTime()+1),defaults)).toEqual([]);expect(db.serialize()).toEqual(before);
 expect(db.prepare("SELECT kind,target FROM bot_outbox WHERE group_id=? AND kind='event_cancelled'").all(group)).toEqual(count===1?[{kind:'event_cancelled',target:'qq-a'}]:[]);
});
it('rejects copied resource identities, keeps group counts isolated and catches up durably after disabled-group outages',()=>{
 const db=source(),{bind}=migrate(db),b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',start).id;bind(b,'qq-b');
 const columns=(db.pragma('table_info(events)') as {name:string}[]).map(c=>c.name),fields=columns.map(c=>'"'+c+'"').join(',');expect(()=>db.prepare('INSERT INTO events('+fields+') SELECT '+columns.map(c=>c==='group_id'?'?':'"'+c+'"').join(',')+' FROM events WHERE group_id=? AND id=?').run(b,group,'listen')).toThrow('immutable');
 db.prepare('INSERT INTO events('+fields+') SELECT '+columns.map(c=>c==='group_id'||c==='id'?'?':'"'+c+'"').join(',')+' FROM events WHERE group_id=? AND id=?').run(b,'listen-b',group,'listen');
 for(let i=0;i<2;i++)db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES(?,?,'listen-b','alice',?,'manager','confirmed','before','before')").run(b,'b-person-'+i,'B 人員 '+i);
 expect(finalizeActiveGroupActivityFormations(db,new Date(start.getTime()-1),defaults)).toEqual([]);
 const aBefore=business(db,group);db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(group);
 expect(finalizeActiveGroupActivityFormations(db,new Date(start.getTime()+8*3600000),defaults)).toEqual([{groupId:b,id:'listen-b',formed:true}]);expect(business(db,group)).toEqual(aBefore);
 db.prepare("UPDATE groups SET status='active',revision=revision+1 WHERE id=?").run(group);expect(finalizeActiveGroupActivityFormations(db,new Date(start.getTime()+8*3600000),defaults)).toEqual([{groupId:group,id:'listen',formed:false}]);
 expect(db.prepare('SELECT group_id,target FROM bot_outbox WHERE kind=?').all('event_cancelled')).toEqual([{group_id:group,target:'qq-a'}]);expect(db.pragma('foreign_key_check')).toEqual([]);
});
it('limits scheduler authority, revalidates stale contexts and retains the complete runtime startup guard',()=>{
 const db=source();migrate(db);const context=requireGroupTask(db,group,'activity_formation'),member=requireGroupMember(db,group,'alice'),trend=requireGroupTask(db,group,'music_trend'),input={entity:{kind:'activity' as const,id:'listen'},kind:'event_cancelled' as const,channel:'group' as const,payload:{},factKey:'unit'};
 for(const authority of [member,trend,{...context}])expect(()=>finalizeGroupActivityFormations(db,authority,start,defaults)).toThrow();
 expect(()=>readGroupEvent(db,trend,'listen')).toThrow();expect(()=>enqueueFormationCancellationDelivery(db,context,input,start,defaults)).toThrow();
 finalizeGroupActivityFormations(db,context,start,defaults);
 for(const patch of [{kind:'event_started' as const},{channel:'private' as const,recipientUserId:'alice'},{entity:{kind:'poll' as const,id:'listen'}},{dueAt:start}])expect(()=>enqueueFormationCancellationDelivery(db,context,{...input,...patch},start,defaults)).toThrow();
 expect(()=>createGroupActivityBot(db,context,()=>start,defaults).broadcast('listen','event_started')).toThrow();
 expect(()=>createApp({db,origin:defaults.baseURL})).toThrow();
 db.prepare('UPDATE group_settings SET revision=revision+1 WHERE group_id=?').run(group);expect(()=>finalizeGroupActivityFormations(db,context,start,defaults)).toThrow();
});
it('preserves manual and unenrolled historical decisions and invalidates only this group’s old reminders on cancellation',()=>{
 const old=source(),db=source();createActivityBot(old,()=>new Date(start.getTime()-48*3600000),defaults).publication('listen');migrate(db);const context=requireGroupTask(db,group,'activity_formation');createGroupActivityBot(db,requireGroupMember(db,group,'alice'),()=>new Date(start.getTime()-48*3600000),defaults).publication('listen');
 finalizeDueActivityFormations(old,start,defaults);finalizeGroupActivityFormations(db,context,start,defaults);
 expect(db.prepare("SELECT kind,status FROM bot_outbox WHERE group_id=? AND kind IN ('deadline_reminder','estimated_over_reminder') ORDER BY kind").all(group)).toEqual(old.prepare("SELECT kind,status FROM bot_outbox WHERE kind IN ('deadline_reminder','estimated_over_reminder') ORDER BY kind").all());
 const event=eventRow(old,'karaoke')!;db.prepare("UPDATE events SET starts_at='2020-01-01T00:00:00Z',minimum_participants=2 WHERE group_id=? AND id=?").run(group,event.id);
 const before=readGroupEvent(db,context,event.id);expect(finalizeGroupActivityFormations(db,context,start,defaults)).toEqual([]);expect(readGroupEvent(db,context,event.id)).toEqual(before);
});
