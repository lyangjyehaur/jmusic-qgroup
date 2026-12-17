import {afterEach, expect, it} from 'vitest';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {openDatabase, migrateGroupIsolation, provisionGroup, configureGroupBotBinding, requirePlatformRole, type DB} from '@qgroup/database';
import {defaultBotPolicy} from '@qgroup/domain';
import {createApp} from './app';
import {createGroupApplication} from './group-application';
import {fixture} from '../testsupport/fixture';

const origin='https://original-lifecycle.invalid', stamp='2026-12-15T00:00:00.000Z', groupId='g_'+'a'.repeat(32);
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
async function setup(action:string, seed?:(db:DB)=>void){
 const old=openDatabase(':memory:');fixture(old);
 old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,?)").run(stamp);
 old.prepare("UPDATE events SET lifecycle='scheduled',status='open',bot_enabled=1,formation_state='pending',registration_open=?,starts_at='2026-12-22T10:00:00+08:00',deadline='2026-12-21T10:00:00+08:00' WHERE id='listen'").run(action==='resume'?0:1);
 old.prepare('UPDATE bot_settings SET config_json=? WHERE id=1').run(JSON.stringify(defaultBotPolicy({enabled:true,groups:[{id:'qq-original',name:'',replies:true,broadcast:true}]})));
 seed?.(old);
 const options=(db:DB)=>({db,origin,now:()=>new Date(stamp),csrfSecret:'original-lifecycle-unit',activityBot:{enabled:true,baseURL:origin,keyboard:true,personalQueue:true},activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const reference=createApp(options(old));
 reference.addHook('onRequest',async(_request,reply)=>{reply.raw.setHeader('Date',new Date(stamp).toUTCString());});
 await reference.ready();
 const cookie='kanban_session=fixture-alice', session=(await reference.inject({url:'/api/v2/session',headers:{cookie}})).json();
 const headers={cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};
 const db=new Database(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-lifecycle-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const app=createGroupApplication(options(db)).app;
 app.addHook('onRequest',async(_request,reply)=>{reply.raw.setHeader('Date',new Date(stamp).toUTCString());});
 await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const input={method:'POST' as const,url:'/api/v2/activities/listen/lifecycle',headers:{...headers,'idempotency-key':randomUUID()},payload:{revision:0,action,reason:['cancel','formation'].includes(action)?'核對原操作':'',confirm:true}};
 const projected=()=>{
  for(const table of ['bot_outbox','notifications','event_audit','attendees']){
   const columns=(old.prepare('PRAGMA table_xinfo('+table+')').all() as {name:string}[]).map(r=>'"'+r.name+'"');
   expect(db.prepare('SELECT rowid AS original_rowid,'+columns.join(',')+' FROM '+table+' WHERE group_id=? ORDER BY rowid').all(groupId),table)
    .toEqual(old.prepare('SELECT rowid AS original_rowid,* FROM '+table+' ORDER BY rowid').all());
  }
  expect(db.prepare("SELECT seq,typeof(seq) AS kind FROM sqlite_sequence WHERE name='bot_outbox'").get()).toEqual(old.prepare("SELECT seq,typeof(seq) AS kind FROM sqlite_sequence WHERE name='bot_outbox'").get());
 };
 const pair=async()=>{const expected=await reference.inject(input),actual=await app.inject(input);expect(actual.statusCode).toBe(expected.statusCode);expect(actual.headers).toEqual(expected.headers);expect(actual.body).toBe(expected.body);projected();return actual;};
 return {old,db,app,reference,input,pair,projected};
}

it.each([
 ['formation','formation_confirmed'],['start','event_started'],['finish','event_finished'],
 ['cancel','event_cancelled'],['pause','registration_paused'],['resume','registration_resumed'],
])('retains original %s notification bytes and replay without adding a bot binding',async(action,kind)=>{
 const s=await setup(action);
 expect((await s.pair()).statusCode).toBe(200);
 expect(s.old.prepare('SELECT count(*) n FROM bot_outbox WHERE kind=?').get(kind)).toEqual({n:1});
 expect(s.db.prepare('SELECT count(*) n FROM group_bot_bindings').get()).toEqual({n:0});
 const original=s.old.serialize(),candidate=s.db.serialize();
 expect((await s.pair()).statusCode).toBe(200);
 expect(s.old.serialize()).toEqual(original);expect(s.db.serialize()).toEqual(candidate);
});

it('retains promotion private/group notices when the original resume makes places available',async()=>{
 const s=await setup('resume',db=>db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('waiting','listen','bob','bob','小白','self','waiting',?,?)").run(stamp,stamp));
 expect((await s.pair()).statusCode).toBe(200);
 expect(s.db.prepare("SELECT status FROM attendees WHERE group_id=? AND id='waiting'").get(groupId)).toEqual({status:'confirmed'});
 expect(s.old.prepare("SELECT kind,channel,recipient_user_id FROM bot_outbox WHERE channel='private'").all()).toEqual([{kind:'promoted',channel:'private',recipient_user_id:'bob'}]);
 expect(s.old.prepare("SELECT count(*) n FROM bot_outbox WHERE kind='registration_changed'").get()).toEqual({n:1});
});

it('preserves the successful business write and rolls back the optional bot savepoint on queue failure',async()=>{
 const s=await setup('start');
 for(const db of [s.old,s.db])db.exec("CREATE TRIGGER original_lifecycle_queue_failure BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'isolated lifecycle failure'); END");
 expect((await s.pair()).statusCode).toBe(200);
 expect(s.db.prepare("SELECT lifecycle,revision FROM events WHERE group_id=? AND id='listen'").get(groupId)).toEqual({lifecycle:'ongoing',revision:1});
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});
});

it('keeps another group destination private when it conflicts with an original configured target',async()=>{
 const s=await setup('start'),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 s.db.prepare("INSERT INTO platform_roles VALUES('alice','group_operations',1,1,?)").run(stamp);
 configureGroupBotBinding(s.db,requirePlatformRole(s.db,'alice','group_operations'),other,{provider:'qq',appId:'app',platformGroupId:'qq-original',qqGroupNumber:null,status:'active',revision:0},new Date(stamp));
 const before=s.db.prepare('SELECT * FROM bot_settings WHERE group_id=?').all(other);
 expect((await s.app.inject(s.input)).statusCode).toBe(200);
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});
 expect(s.db.prepare('SELECT * FROM bot_settings WHERE group_id=?').all(other)).toEqual(before);
});
