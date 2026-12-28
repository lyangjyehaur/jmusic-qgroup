import {expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,installActivityPlans,hasActivityPlans,eraseActivityPlanAccount} from './index';
const group='g_'+'a'.repeat(32),stamp='2026-12-28T00:00:00.000Z';
function setup(){
 const db=openDatabase(':memory:');
 for(const id of ['owner','member'])db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run(id,id,id,stamp);
 migrateGroupIsolation(db,{sourceId:'unit',groupId:group,name:'Unit',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 return db;
}
it('keeps the extension opt-in and refuses incomplete installation on reads',()=>{
 const db=setup();try{expect(hasActivityPlans(db)).toBe(false);db.exec('CREATE TABLE activity_plans(id TEXT)');expect(()=>hasActivityPlans(db)).toThrow('Incomplete');}finally{db.close();}
});
it('protects privacy under a retained reader and removes replayed private records without deleting shared plans',()=>{
 const db=setup();try{
  installActivityPlans(db);installActivityPlans(db);
  db.prepare("INSERT INTO activity_plans(group_id,id,owner_id,current_json,created_at) VALUES(?,'survey','owner','{}',?)").run(group,stamp);
  const answer=db.prepare("INSERT INTO activity_plan_answers VALUES(?,'survey','poll',?,1,'[0]',?)");
  answer.run(group,'owner',stamp);answer.run(group,'member',stamp);
  db.prepare("INSERT INTO activity_plan_notices(group_id,plan_id,user_id,id,message,created_at) VALUES(?,'survey','owner',900,'private',?)").run(group,stamp);
  db.prepare("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('close','owner','shared_review',?,?)").run(stamp,stamp);
  expect(db.prepare('SELECT closed_at,revision FROM activity_plans').get()).toEqual({closed_at:stamp,revision:2});
  expect(db.prepare('SELECT user_id FROM activity_plan_answers').all()).toEqual([{user_id:'member'}]);
  expect(db.prepare('SELECT * FROM activity_plan_notices').all()).toEqual([]);
  expect(()=>answer.run(group,'owner',stamp)).toThrow('closed');
  expect(()=>db.exec("UPDATE activity_plans SET closed_at=NULL")).toThrow('closed');
  expect(()=>db.exec("UPDATE activity_plan_answers SET user_id='owner'")).toThrow('closed');
  // A historical snapshot may precede installation of the protection triggers.
  db.exec('DROP TRIGGER activity_plan_answers_closed_account_insert');answer.run(group,'owner',stamp);
  eraseActivityPlanAccount(db,'owner',stamp);eraseActivityPlanAccount(db,'owner',stamp);
  expect(db.prepare('SELECT user_id FROM activity_plan_answers').all()).toEqual([{user_id:'member'}]);
  expect(db.prepare('SELECT revision FROM activity_plans').get()).toEqual({revision:2});
  expect(db.pragma('foreign_key_check')).toEqual([]);
 }finally{db.close();}
});
it('reconciles existing closures during explicit installation',()=>{
 const db=setup();try{
  db.prepare("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('close','owner','completed',?,?)").run(stamp,stamp);
  installActivityPlans(db);
  expect(()=>db.prepare("INSERT INTO activity_plans(group_id,id,owner_id,current_json,created_at) VALUES(?,'survey','owner','{}',?)").run(group,stamp)).toThrow('closed');
  expect(hasActivityPlans(db)).toBe(true);
 }finally{db.close();}
});
