import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,installActivityPlans,requireGroupMember,provisionGroup} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {createSecurity,hash,accountScope} from './security';
import {groupAuthorityScope} from './group-security';
import {registerPlanning} from './group-planning-routes';
import {registerGroupInbox} from './group-inbox';
import {registerHttpResponseValidation} from './http-responses';

const group='g_'+'a'.repeat(32),origin='https://planning.invalid',moment=new Date('2026-12-06T08:00:00Z');
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0))await close()});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);
 migrateGroupIsolation(db,{sourceId:'unit',groupId:group,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const other=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment).id;
 installActivityPlans(db);installActivityPlans(db);
 const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');
 await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code});throw e});
 registerPlanning(app,db,security,()=>moment);registerGroupInbox(app,db,security,()=>moment);
 await app.ready();cleanup.push(async()=>{await app.close();db.close()});
 const headers=(actor:string,g:string,key:string)=>{
  const user={kind:'member' as const,id:actor,nickname:actor,tokenHash:hash('fixture-'+actor),scope:accountScope(actor)};
  return {cookie:'kanban_session=fixture-'+actor,'x-account-scope':user.scope,origin,'x-csrf-token':security.csrf(user),
   'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,g,actor)),'idempotency-key':key};
 };
 async function call(payload?:object,actor='alice',path='activity-plans',g=group,status=200,key:string=randomUUID()){
  const res=await app.inject({method:payload?'POST':'GET',url:'/api/v2/groups/'+g+'/'+path,headers:headers(actor,g,key),payload});
  expect(res.statusCode,res.body).toBe(status);return res.json();
 }
 return {db,call,other,app,headers};
}
const interest={mode:'interest',title:'合唱',range:'下月',description:'',location:'',category:'约K',privateNames:true,deadline:''};
const poll={mode:'poll',title:'合唱',description:'',location:'',category:'约K',privateNames:false,deadline:'',slots:[
 {start:'2027-01-02T13:00:00Z',end:'2027-01-02T17:00:00Z'},
 {start:'2027-01-04T02:00:00Z',end:'2027-01-04T07:00:00Z'}]};
const values={title:'合唱',category:'约K',location:'A',capacity:10,startsAt:poll.slots[0]!.start,deadline:poll.slots[0]!.start,durationHours:4};
it('keeps the URL and private history, deduplicates notices, and never reserves seats',async()=>{
 const {call,db,other}=await setup();
 const {id}=await call({action:'create',round:interest});
 const path='activity-plans?id='+id;
 await call(undefined,'alice',path,other,404);
 const pick={action:'respond',id,mode:'interest',choices:[0],ballot:0};
 await call(pick,'bob');
 const current=async(actor='alice')=>(await call(undefined,actor,path)).plans[0];
 expect((await current('bob')).people).toEqual([]);
 expect((await current()).people).toHaveLength(1);
 const advance={action:'advance',id,revision:2,notify:true,round:poll};
 await call(advance,'bob','activity-plans',group,403);
 await call({...advance,revision:1},'alice','activity-plans',group,409);
 expect((await call(advance)).notified).toBe(1);
 const news=(await call(undefined,'bob','me/notifications')).notifications.filter((n:{eventId:string})=>n.eventId===id);
 expect(news).toHaveLength(1);
 await call({ids:[news[0].id]},'bob','me/notifications/read');
 expect(await current('bob')).toMatchObject({count:1,undecided:1,mine:'interested',people:[],totals:[0,0]});
 await call({...pick,mode:'poll',choices:[0,1]},'bob');
 expect((await current()).totals).toEqual([1,1]);
 await call({...pick,mode:'poll',choices:[],ballot:1},'bob');
 expect((await current()).unavailable).toBe(1);
 expect((await current()).totals).toEqual([0,0]);
 const key=randomUUID(),publish={action:'publish',id,revision:5,values,notify:true};
 for(let i=0;i<2;i++)expect((await call(publish,'alice','activity-plans',group,200,key)).notified).toBe(1);
 expect((await current('bob')).history[0].people).toEqual([]);
 expect((await current()).published).toBe(true);
 expect((await call()).plans).toHaveLength(0);
 expect(db.prepare('SELECT * FROM attendees WHERE event_id=?').all(id)).toHaveLength(0);
 expect(db.prepare('SELECT * FROM event_conditions WHERE event_id=?').all(id)).toHaveLength(1);
 const notices=(await call(undefined,'bob','me/notifications')).notifications.filter((n:{eventId:string})=>n.eventId===id);
 expect(notices).toHaveLength(2);expect(notices[1].readAt).toBeTruthy();
 expect(db.pragma('foreign_key_check')).toEqual([]);
});
it('isolates ballots, rejects stale writes, validates slots and permits promotion after close',async()=>{
 const {call}=await setup();
 await call({action:'create',round:{...poll,slots:[poll.slots[0],poll.slots[0]]}},'alice','activity-plans',group,400);
 const {id}=await call({action:'create',round:poll});
 const response={action:'respond',id,mode:'poll',ballot:0,choices:[0]};
 await call(response,'bob');await call(response);
 await call(response,'bob','activity-plans',group,409);
 await call({...response,choices:null,ballot:1},'bob');
 await call({action:'close',id,revision:4});
 await call({...response,ballot:2},'bob','activity-plans',group,409);
 expect((await call({action:'publish',id,revision:5,values,notify:true})).notified).toBe(0);
});
it('preserves date ballots without a synthetic start time and rejects duplicate or expired dates',async()=>{
 const {call}=await setup();
 const slots=[{day:'2026-12-31'},{day:'2027-01-02'}];
 const create=(dates:typeof slots,deadline='')=>({action:'create',round:{...poll,slots:dates,deadline}});
 await call(create([slots[0]!,slots[0]!]),'alice','activity-plans',group,400);
 await call(create([{day:'2026-12-06'},slots[1]!]),'alice','activity-plans',group,400);
 await call(create(slots,'2026-12-30T16:00:00Z'),'alice','activity-plans',group,400);
 const {id}=await call(create(slots,'2026-12-30T15:59:00Z'));
 await call({action:'respond',id,mode:'poll',ballot:0,choices:[0,1]},'bob');
 const current=async()=>(await call(undefined,'alice','activity-plans?id='+id)).plans[0];
 expect((await current()).round.slots).toEqual(slots);
 expect((await current()).totals).toEqual([1,1]);
 await call({action:'publish',id,revision:2,values,notify:false});
 expect((await current()).round.slots).toEqual(slots);
});
it('tracks one person across interest, multi-select, later dates and withdrawal',async()=>{
 const {call}=await setup();
 const slots=[{day:'2027-01-03'},{day:'2027-01-06'}];
 const {id}=await call({action:'create',round:{...poll,slots}});
 const current=async()=>(await call(undefined,'bob','activity-plans?id='+id)).plans[0];
 const reply={action:'respond',mode:'poll',id,choices:'interested',ballot:0};
 await call(reply,'bob');
 expect(await current()).toMatchObject({count:1,undecided:1,mine:'interested',totals:[0,0]});
 await call({...reply,choices:[0,1],ballot:1},'bob');
 expect(await current()).toMatchObject({count:1,undecided:0,totals:[1,1]});
 const append={action:'append',id,revision:3,slots:[{day:'2027-01-04'}]};
 await call(append,'bob','activity-plans',group,403);
 await call({...append,slots:[slots[0]]},'alice','activity-plans',group,400);
 await call({...append,slots:poll.slots},'alice','activity-plans',group,400);
 await call(append);
 await call(append,'alice','activity-plans',group,409);
 expect(await current()).toMatchObject({totals:[1,1,0],mine:[0,1],round:{slots:[...slots,...append.slots]}});
 await call({...reply,choices:[],ballot:2},'bob');
 expect(await current()).toMatchObject({count:1,unavailable:1,undecided:0,totals:[0,0,0]});
 await call({...reply,choices:null,ballot:3},'bob');
 expect(await current()).toMatchObject({count:0,mine:null});
});
it('does not bring back withdrawn interest or notify twice after dates are added',async()=>{
 const {call}=await setup();
 const {id}=await call({action:'create',round:interest});
 await call({action:'respond',id,mode:'interest',choices:[0],ballot:0},'bob');
 await call({action:'advance',id,revision:2,round:poll,notify:false});
 await call({action:'respond',id,mode:'poll',choices:null,ballot:0},'bob');
 expect((await call(undefined,'alice','activity-plans?id='+id)).plans[0]).toMatchObject({count:0,recipients:0});
 expect((await call({action:'publish',id,revision:4,values,notify:true})).notified).toBe(0);
});

it('keeps earlier votes, requests confirmation and replaces the reminder without double counting',async()=>{
 const {call}=await setup();
 const slots=[{day:'2027-01-03'},{day:'2027-01-06'}];
 const {id}=await call({action:'create',round:{...poll,slots}});
 const state=async()=>(await call(undefined,'bob','activity-plans?id='+id)).plans[0];
 const todos=async()=>(await call(undefined,'bob','me/todos')).todos.filter((x:{eventId:string})=>x.eventId===id);
 const notices=async()=>(await call(undefined,'bob','me/notifications')).notifications.filter((x:{eventId:string})=>x.eventId===id);
 const reply={action:'respond',id,mode:'poll',ballot:0,choices:[],slotCount:2};
 await call(reply,'bob');
 expect(await todos()).toEqual([]);
 const append={action:'append',id,revision:2,slots:[{day:'2027-01-07'}],notify:true};
 expect((await call(append)).notified).toBe(1);
 const [first]=await notices();
 await call({ids:[first.id]},'bob','me/notifications/read');
 await call({...append,revision:3,slots:[{day:'2027-01-08'}]});
 expect(await notices()).toMatchObject([{readAt:null,kind:'plan_poll'}]);
 expect((await notices())[0].id).not.toBe(first.id);
 expect(await state()).toMatchObject({newFrom:2,unavailable:0,pendingReview:1,pendingUnavailable:1,mine:[],totals:[0,0,0,0]});
 expect(await todos()).toMatchObject([{kind:'planDates'}]);
 await call({...reply,ballot:1},'bob','activity-plans',group,409);
 await call({...reply,ballot:1,slotCount:4},'bob');
 expect(await state()).toMatchObject({unavailable:1,pendingReview:0});
 expect(await todos()).toEqual([]);
 await call({...reply,ballot:2,slotCount:4,choices:[0,3]},'bob');
 await call({...append,revision:6,notify:false,slots:[{day:'2027-01-09'}]});
 expect(await state()).toMatchObject({newFrom:4,mine:[0,3],totals:[1,0,0,1,0],pendingReview:1});
 expect(await todos()).toHaveLength(1);
 await call({action:'close',id,revision:7});
 expect(await todos()).toEqual([]);
});
it('finds my replies including private intent without treating a withdrawal as a pending vote',async()=>{
 const {call}=await setup();
 const {id}=await call({action:'create',round:interest});
 const list=async(actor='bob')=>(await call(undefined,actor,'activity-plans?filter=answered')).plans;
 const tasks=async()=>(await call(undefined,'bob','me/todos')).todos.filter((x:{eventId:string})=>x.eventId===id);
 await call({action:'respond',id,mode:'interest',choices:[0],ballot:0},'bob');
 expect(await list()).toMatchObject([{id}]);
 expect(await list('alice')).toEqual([]);
 expect(await tasks()).toEqual([]);
 await call({action:'advance',id,revision:2,notify:true,round:poll});
 expect(await tasks()).toMatchObject([{kind:'planTimes'}]);
 const reply={action:'respond',id,mode:'poll',choices:'interested',ballot:0};
 await call(reply,'bob');
 expect(await tasks()).toHaveLength(1);
 await call({...reply,ballot:1,choices:null},'bob');
 expect(await list()).toEqual([]);
 expect(await tasks()).toEqual([]);
});

it('denies disabled groups and suspended membership, then retains the same survey on reactivation',async()=>{
 const {db,call,app,headers}=await setup();const {id}=await call({action:'create',round:poll});
 const h=headers('bob',group,randomUUID());
 for(const status of ['disabled']){
  db.prepare('UPDATE groups SET status=?,revision=revision+1 WHERE id=?').run(status,group);
  const res=await app.inject({url:'/api/v2/groups/'+group+'/activity-plans?id='+id,headers:h});
  expect(res.statusCode,res.body).toBe(404);
 }
 db.prepare("UPDATE groups SET status='active',revision=revision+1 WHERE id=?").run(group);
 expect((await call(undefined,'bob','activity-plans?id='+id)).plans[0].id).toBe(id);
 db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(group);
 expect((await app.inject({url:'/api/v2/groups/'+group+'/activity-plans?id='+id,headers:h})).statusCode).toBe(404);
});
