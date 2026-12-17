import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {openDatabase,migrateGroupIsolation,provisionGroup,type DB} from '@qgroup/database';
import {fixture} from './fixture';
export const serviceGroupA='g_'+'a'.repeat(32),serviceNow=new Date('2026-12-07T02:00:00Z');
export const serviceKey=(value:string)=>'unit_group_service_'+value.repeat(40);
export function addServiceGrant(db:DB,groupId:string,key:string,purpose:'partner_read'|'group_name'){
 db.prepare('INSERT INTO group_service_grants VALUES(?,?,?,1,1,?)').run(createHash('sha256').update(key).digest('hex'),groupId,purpose,serviceNow.toISOString());
}
export function groupServiceFixture(path=':memory:'){
 const db=openDatabase(path);fixture(db);
 db.exec("UPDATE events SET bot_enabled=1;UPDATE events SET id='0123456789abcdef' WHERE id='listen';INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party','0123456789abcdef','alice','individual','unit')");
 for(const [id,user,name,status] of [['person-a','bob','guest-a','confirmed'],['guest-a',null,'Guest','waiting'],['withdrawn-a',null,'Frozen guest','withdrawn']] as const)
  db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'0123456789abcdef','alice',?,'party',?,'manager',?,'unit','unit')").run(id,user,name,status);
 db.prepare("INSERT INTO event_room_plans VALUES('0123456789abcdef',1,?,'unit')").run(JSON.stringify([{id:'room-a',name:'A room',person_ids:['person-a','guest-a'],payer_id:'PRIVATE_PAYER'}]));
 db.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES('0123456789abcdef',1,12345,2,'PRIVATE_BILL','unit','alice','Alice','publish','[]')").run();
 db.prepare("INSERT INTO settlement_details VALUES('0123456789abcdef',1,?)").run(JSON.stringify({people:[{id:'person-a',name:'Frozen Bob'},{id:'withdrawn-a',name:'Frozen guest'}],rooms:[{id:'actual-a',name:'Actual A',person_ids:['person-a','withdrawn-a'],amount:'PRIVATE_AMOUNT'}],payments:['PRIVATE_PAYMENT']}));
 if(path!==':memory:')db.pragma('journal_mode=DELETE');
 const legacy=new Database(db.serialize());
 if(path!==':memory:')db.pragma('journal_mode=WAL');
 migrateGroupIsolation(db,{sourceId:'unit-service',groupId:serviceGroupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},serviceNow);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',serviceNow).id;
 db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,status,created_at,visibility,lifecycle,duration_hours,timezone,bot_enabled) VALUES(?,'listen','alice','B title','其他','B place','2099-12-12T06:00:00+00:00','2099-12-11T06:00:00+00:00',7,'PRIVATE_DESCRIPTION','open','unit','public','scheduled',2,'Asia/Taipei',1)").run(b);
 db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'person-b','listen','alice','bob','','self','confirmed','unit','unit')").run(b);
 db.prepare("UPDATE group_member_profiles SET nickname='B Bob',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(b);
 const keys={partnerA:serviceKey('a'),partnerB:serviceKey('b'),nameA:serviceKey('c'),nameB:serviceKey('d')};
 for(const [g,key,purpose] of [[serviceGroupA,keys.partnerA,'partner_read'],[b,keys.partnerB,'partner_read'],[serviceGroupA,keys.nameA,'group_name'],[b,keys.nameB,'group_name']] as const)addServiceGrant(db,g,key,purpose);
 return {db,legacy,b,keys,close(){db.close();legacy.close();}};
}
