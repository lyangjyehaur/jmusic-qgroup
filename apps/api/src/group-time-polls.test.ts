import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships,requireActivityGrantGroup,type DB} from '@qgroup/database';
import {CreateTimePoll,TimePoll,GroupPolicy,ManageTimePoll} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {fixture} from '../testsupport/fixture';
import {createSecurity,hash,accountScope} from './security';
import {groupAuthorityScope} from './group-security';
import {registerGroupTimePolls} from './group-time-polls';
import {registerGroupActivityDrafts} from './group-activity-drafts';
import {registerGroupBusiness} from './group-business';
import {registerHttpResponseValidation} from './http-responses';
import {groupPollView,groupPollBallotToken} from './group-time-poll-context';
import {prepareGroupPollManagement} from './group-time-poll-command';
import {readGroupPollResult,groupPollIntentKey,recordGroupPollIntent,priorGroupPollIntent,viewGroupPollIntent} from './group-time-poll-results';
import {pollView,pollRow,pollBallotToken} from './time-poll-context';
import {registerTimePolls} from './time-polls';
import {preparePollCreation,executePollCreation,preparePollManagement,executePollVote,preparePollVote} from './time-poll-command';
import {recordCreateIntent,createIntentKey} from './create-intents';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
const groupA='g_'+'a'.repeat(32),origin='https://poll.invalid',moment=new Date('2026-12-06T08:00:00Z');
const definition=CreateTimePoll.parse({title:'本群投票',category:'约K',location:'B',description:'候選',timezone:'Asia/Taipei',capacity:8,minimum_participants:1,fee_policy:'實際費用',deadline:'2026-12-08T08:00:00Z',time_mode:'exact',duration_hours:3,options:[{starts_at:'2026-12-10T10:00:00Z'},{starts_at:'2026-12-11T10:00:00Z'}],bot_enabled:true});
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const snapshot=(db:DB,g=groupA)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(g)]);
async function setup(beforeMigration?:(db:DB,id:string)=>void){
 const db=openDatabase(':memory:');fixture(db);db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('dave',hash('fixture-dave'),'管理員',moment.toISOString());db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-dave'),'dave',moment.toISOString());
 const sourcePoll=db.transaction(()=>executePollCreation(db,preparePollCreation(definition,moment),{id:'alice',nickname:'小青'},moment,{enabled:false},work=>{work();})).immediate();
 const input={revision:1,choices:(db.prepare('SELECT id FROM time_poll_options WHERE poll_id=?').all(sourcePoll) as {id:string}[]).map(o=>({option_id:o.id,choice:'yes' as const}))};db.transaction(()=>executePollVote(db,preparePollVote(db,pollRow(db,sourcePoll),input,moment),{id:'bob',nickname:'小白'},moment)).immediate();
 beforeMigration?.(db,sourcePoll);const source=new Database(db.serialize());migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice','dave']},'offline:unit',moment);changeGroupMemberships(db,requireGroupMember(db,groupB,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},moment);
 db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','synthetic-app','synthetic-group',NULL,'active',1,?)").run(groupB,moment.toISOString());db.prepare("INSERT INTO group_bot_binding_history VALUES(?,'qq',1,'offline:unit',NULL,?,?)").run(groupB,JSON.stringify({appId:'synthetic-app',platformGroupId:'synthetic-group',status:'active',revision:1}),moment.toISOString());db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({enabled:true,groups:[{id:'synthetic-group',name:'測試',replies:true,broadcast:true}]}),groupB);
 let time=moment;const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);registerGroupBusiness(app,db,security,()=>time);app.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code,message:e.message});if(e instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:e instanceof Error?e.message:'unknown'});});registerGroupTimePolls(app,db,security,()=>time,{enabled:true,baseURL:origin,keyboard:true});registerGroupActivityDrafts(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();source.close();});
 const context=(actor='alice',g=groupB)=>requireGroupMember(db,g,actor);
 const headers=(actor='alice',g=groupB)=>{const user={kind:'member' as const,id:actor,nickname:actor,tokenHash:hash('fixture-'+actor),scope:accountScope(actor)};return {cookie:'kanban_session=fixture-'+actor,'x-account-scope':user.scope,origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,context(actor,g)),'idempotency-key':randomUUID()};};
 const base=(g=groupB)=>'/api/v2/groups/'+g+'/time-polls';
 const write=(path:string,payload:object,actor='alice',g=groupB,auth=headers(actor,g))=>app.inject({method:'POST',url:base(g)+path,headers:auth,payload});
 const create=async(patch:object={},actor='alice',g=groupB)=>{const r=await write('',{...definition,...patch},actor,g);expect(r.statusCode,r.body).toBe(200);return r.json().id as string;};
 const read=async(id:string,actor='alice',g=groupB)=>{const r=await app.inject({url:base(g)+'/'+id,headers:headers(actor,g)});expect(r.statusCode,r.body).toBe(200);return TimePoll.parse(r.json());};
 const vote=async(id:string,choice:'yes'|'maybe'|'no'='yes',actor='bob',g=groupB)=>{const p=await read(id,actor,g);return write('/'+id+'/votes',{revision:p.revision,ballot_token:p.ballot_token,choices:p.options.filter(o=>!o.expired).map(o=>({option_id:o.id,choice}))},actor,g);};
 const manage=async(id:string,patch:object,actor='alice',g=groupB)=>{const p=await read(id,actor,g);return write('/'+id+'/manage',{revision:p.revision,confirm:true,...patch},actor,g);};
 return {db,source,sourcePoll,app,groupB,headers,base,write,create,read,vote,manage,context,clock:(v:string)=>{time=new Date(v);}};
}
it('projects migrated polls with the exact original source rules and ballot token',async()=>{
 const s=await setup(),actual=groupPollView(s.db,s.context('alice',groupA),s.sourcePoll,moment),expected=pollView(s.source,pollRow(s.source,s.sourcePoll),'alice',moment,{enabled:false});expect(actual).toEqual(expected);
 const input=ManageTimePoll.parse({action:'finalize',revision:1,base_vote_revision:1,option_id:actual.options[0]!.id,registration_deadline:'2026-12-09T08:00:00Z',accept_terms:true,confirm:true});
 const legacy=preparePollManagement(s.source,pollRow(s.source,s.sourcePoll),{id:'alice',nickname:'小青'},input,moment),group=prepareGroupPollManagement(s.db,s.context('alice',groupA),s.sourcePoll,input,moment);expect(group.finalization).toEqual(legacy.finalization);
});
it('creates and changes B polls while A remains unchanged and announcements use the exact canonical group',async()=>{
 const s=await setup(),before=snapshot(s.db),id=await s.create();expect((await s.read(id)).options).toHaveLength(2);expect((await s.vote(id)).statusCode).toBe(200);expect((await s.read(id)).respondents).toMatchObject([{name:'小白'}]);
 const member=await s.read(id,'bob');expect(member).not.toHaveProperty('respondents');expect(member).not.toHaveProperty('history');expect(member.my_choices).toEqual(Object.fromEntries(member.options.map(o=>[o.id,'yes'])));
 const notice=s.db.prepare("SELECT target,payload_json FROM bot_outbox WHERE group_id=? AND poll_id=?").get(s.groupB,id) as {target:string;payload_json:string};expect(notice.target).toBe('synthetic-group');expect(notice.payload_json).toContain('/g/'+s.groupB+'/time-polls/'+id);expect(notice.payload_json).toContain('bindingRevision');expect(snapshot(s.db)).toEqual(before);
});
it('rejects foreign poll/options, group scopes, account changes and non-owner management even for group admins',async()=>{
 const s=await setup(),id=await s.create(),p=await s.read(id,'bob');expect((await s.write('/'+id+'/votes',{revision:1,ballot_token:p.ballot_token,choices:[{option_id:'foreign',choice:'yes'}]},'bob')).statusCode).toBe(409);
 expect((await s.write('/'+s.sourcePoll+'/votes',{revision:1,ballot_token:p.ballot_token,choices:p.options.map(o=>({option_id:o.id,choice:'yes'}))},'bob')).statusCode).toBe(404);expect((await s.manage(id,{action:'close'},'dave')).statusCode).toBe(403);
 const auth=s.headers();expect((await s.write('',definition,'alice',s.groupB,{...auth,'x-group-scope':s.headers('alice',groupA)['x-group-scope']})).statusCode).toBe(409);expect((await s.write('',definition,'alice',s.groupB,{...auth,'x-account-scope':accountScope('bob')})).statusCode).toBe(409);
});
it('preserves voter form tokens across other people votes but fences same-second changes away and back and exact replay',async()=>{
 const s=await setup(),id=await s.create(),p=await s.read(id,'bob'),auth=s.headers('bob'),data={revision:p.revision,ballot_token:p.ballot_token,choices:p.options.map(o=>({option_id:o.id,choice:'yes'}))};
 expect((await s.vote(id,'maybe','alice')).statusCode).toBe(200);const saved=await s.write('/'+id+'/votes',data,'bob',s.groupB,auth);expect(saved.statusCode,saved.body).toBe(200);expect((await s.write('/'+id+'/votes',data,'bob',s.groupB,auth)).body).toBe(saved.body);
 await s.vote(id,'no');await s.vote(id,'yes');expect((await s.write('/'+id+'/votes',data,'bob')).statusCode).toBe(409);expect(groupPollBallotToken(s.db,s.context('bob'),id)).not.toBe(p.ballot_token);
 const result=await s.app.inject({url:s.base()+'/operation-results/'+auth['idempotency-key'],headers:s.headers('bob')});expect(result.json()).toEqual({state:'completed',result:saved.json()});expect((await s.app.inject({url:s.base(groupA)+'/operation-results/'+auth['idempotency-key'],headers:s.headers('bob',groupA)})).json()).toEqual({state:'not_found'});
});
it('finalizes into the same-group event with owner consent/signup only and retained counts and same-group notices',async()=>{
 const s=await setup(),before=snapshot(s.db),id=await s.create();await s.vote(id);const p=await s.read(id),saved=await s.manage(id,{action:'finalize',base_vote_revision:p.vote_revision,option_id:p.options[0]!.id,accept_terms:true,registration_deadline:'2026-12-09T08:00:00Z'});expect(saved.statusCode,saved.body).toBe(200);const event=saved.json().event_id;
 expect(s.db.prepare('SELECT group_id FROM events WHERE id=?').get(event)).toEqual({group_id:s.groupB});expect(s.db.prepare('SELECT user_id,confirmation_state FROM attendees WHERE group_id=? AND event_id=?').all(s.groupB,event)).toEqual([{user_id:'alice',confirmation_state:'accepted'}]);
 expect(s.db.prepare('SELECT actor_id,decision FROM attendee_consents WHERE group_id=? AND event_id=?').all(s.groupB,event)).toEqual([{actor_id:'alice',decision:'accepted'}]);expect(s.db.prepare("SELECT user_id FROM notifications WHERE group_id=? AND event_id=? AND kind='time_poll_finalized'").all(s.groupB,event)).toEqual([{user_id:'bob'}]);expect(s.db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').get(s.groupB,event,'bob')).toBeUndefined();
 const final=await s.read(id);expect(final.status).toBe('finalized');expect(final.respondent_count).toBe(1);expect(final.event_time?.starts_at).toBe(p.options[0]!.starts_at);expect((await s.vote(id)).statusCode).toBe(409);expect(snapshot(s.db)).toEqual(before);
});
it('validates date finalization, vote revision, lower-support reason and preserves expired candidate votes',async()=>{
 const s=await setup(),id=await s.create({time_mode:'date',duration_hours:undefined,options:[{date:'2026-12-07'},{date:'2026-12-10'}],deadline:'2026-12-09T08:00:00Z'});await s.vote(id);s.clock('2026-12-08T08:00:00Z');const p=await s.read(id,'bob');expect(p.options[0]!.expired).toBe(true);expect((await s.vote(id,'no')).statusCode).toBe(200);expect((await s.read(id,'bob')).my_choices[p.options[0]!.id]).toBe('yes');
 const current=await s.read(id);const final={action:'finalize',base_vote_revision:current.vote_revision,option_id:current.options[1]!.id,accept_terms:true,registration_deadline:'2026-12-09T08:00:00Z',starts_at:'2026-12-10T10:00:00Z',duration_hours:3};expect((await s.manage(id,final)).statusCode).toBe(400);expect((await s.manage(id,{...final,base_vote_revision:0,reason:'仍舉行'})).statusCode).toBe(409);expect((await s.manage(id,{...final,reason:'仍舉行'})).statusCode).toBe(200);
});
it('rechecks current membership and ownership before replay and result recovery',async()=>{
 const s=await setup(),auth=s.headers(),saved=await s.write('',definition,'alice',s.groupB,auth);expect(saved.statusCode).toBe(200);const id=saved.json().id;
 s.db.prepare("UPDATE time_polls SET owner_id='bob' WHERE group_id=? AND id=?").run(s.groupB,id);expect((await s.write('',definition,'alice',s.groupB,auth)).statusCode).toBe(403);expect((await s.app.inject({url:s.base()+'/operation-results/'+auth['idempotency-key'],headers:s.headers()})).statusCode).toBe(403);
 const voteAuth=s.headers('bob'),p=await s.read(id,'bob'),data={revision:p.revision,ballot_token:p.ballot_token,choices:p.options.map(o=>({option_id:o.id,choice:'yes'}))};expect((await s.write('/'+id+'/votes',data,'bob',s.groupB,voteAuth)).statusCode).toBe(200);
 changeGroupMemberships(s.db,s.context('alice'),{members:[{userId:'bob',role:'member',status:'suspended',revision:1}]},moment);expect((await s.write('/'+id+'/votes',data,'bob',s.groupB,voteAuth)).statusCode).toBe(404);expect((await s.app.inject({url:s.base()+'/operation-results/'+voteAuth['idempotency-key'],headers:voteAuth})).statusCode).toBe(404);
});
it('preserves create intent outcomes after different request keys and rejects changed authoring content',async()=>{
 const s=await setup(),intent=randomUUID(),input={...definition,client_intent:intent},saved=await s.write('',input);expect(saved.statusCode).toBe(200);expect((await s.write('',input)).json()).toEqual(saved.json());expect((await s.write('',{...input,title:'改稿'})).statusCode).toBe(409);expect(s.db.prepare('SELECT id FROM time_polls WHERE group_id=?').all(s.groupB)).toHaveLength(1);
 const view=await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.groupB+'/me/create-intents/view',headers:s.headers(),payload:{kind:'poll',intent}});expect(view.json()).toMatchObject({state:'existing',id:saved.json().id,kind:'poll',route:'poll'});
 expect((await s.app.inject({method:'POST',url:'/api/v2/groups/'+groupA+'/me/create-intents/view',headers:s.headers('alice',groupA),payload:{kind:'poll',intent}})).json()).toEqual({state:'missing'});
});
it('permits public projections only by explicit group policy and never grants voting to activity-only guests',async()=>{
 const s=await setup(),id=await s.create();expect((await s.app.inject({url:s.base()+'/'+id})).statusCode).toBe(404);const policy=GroupPolicy.parse({publicActivities:true});s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(policy),s.groupB);const publicView=await s.app.inject({url:s.base()+'/'+id});expect(publicView.statusCode,publicView.body).toBe(200);expect(publicView.json().can_vote).toBe(false);expect(publicView.json()).not.toHaveProperty('history');
 const event=s.db.prepare("SELECT id FROM events WHERE group_id=? AND status!='deleted' AND lifecycle!='draft' ORDER BY id LIMIT 1").get(groupA) as {id:string};s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id=?").run(groupA,'dave');s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'dave',?)").run(groupA,event.id,moment.toISOString());expect(()=>requireActivityGrantGroup(s.db,groupA,event.id,'dave')).not.toThrow();
 const guest={...s.headers('dave'),'x-group-scope':'irrelevant'};expect((await s.write('/'+s.sourcePoll+'/votes',{revision:1,choices:[]},'dave',groupA,guest)).statusCode).toBe(404);
});
it('keeps close/extend/cancel/remove and retry policy local, preserving sent and simulated jobs',async()=>{
 const s=await setup(),before=snapshot(s.db),id=await s.create();expect((await s.manage(id,{action:'close'})).statusCode).toBe(200);expect((await s.read(id)).status).toBe('closed');expect((await s.manage(id,{action:'extend',deadline:'2026-12-09T08:00:00Z'})).statusCode).toBe(200);
 const row=s.db.prepare('SELECT id FROM bot_outbox WHERE group_id=? AND poll_id=?').get(s.groupB,id) as {id:number};s.db.prepare("UPDATE bot_outbox SET status='sent',sent_at='before' WHERE group_id=? AND id=?").run(s.groupB,row.id);expect((await s.manage(id,{action:'bot_retry',outbox_id:row.id})).statusCode).toBe(409);
 s.db.prepare("UPDATE bot_outbox SET status='failed',sent_at=NULL,simulated_at='before' WHERE group_id=? AND id=?").run(s.groupB,row.id);expect((await s.manage(id,{action:'bot_retry',outbox_id:row.id})).statusCode).toBe(200);expect(s.db.prepare('SELECT simulated_at FROM bot_outbox WHERE group_id=? AND id=?').get(s.groupB,row.id)).toEqual({simulated_at:'before'});
 const second=await s.create(),job=s.db.prepare('SELECT id FROM bot_outbox WHERE group_id=? AND poll_id=?').get(s.groupB,second) as {id:number};s.db.prepare("UPDATE bot_outbox SET status='failed',last_error='uncertain' WHERE group_id=? AND id=?").run(s.groupB,job.id);expect((await s.manage(second,{action:'bot_retry',outbox_id:job.id})).statusCode).toBe(409);s.db.prepare("UPDATE bot_outbox SET last_error='temporary' WHERE group_id=? AND id=?").run(s.groupB,job.id);expect((await s.manage(second,{action:'bot_retry',outbox_id:job.id})).statusCode).toBe(200);
 expect((await s.manage(id,{action:'cancel',reason:'取消'})).statusCode).toBe(200);expect((await s.manage(id,{action:'remove'})).statusCode).toBe(200);expect((await s.app.inject({url:s.base()+'/'+id,headers:s.headers()})).statusCode).toBe(404);expect(snapshot(s.db)).toEqual(before);
});
it('rolls back required poll/history/event/receipt/linkage writes while optional bot failures preserve business',async()=>{
 const s=await setup();for(const table of ['time_poll_options','time_poll_history','group_request_results','group_poll_operations']){s.db.exec("CREATE TRIGGER synthetic BEFORE INSERT ON "+table+" BEGIN SELECT RAISE(ABORT,'synthetic'); END");const r=await s.write('',definition);expect(r.statusCode,table+': '+r.body).toBe(500);expect(s.db.prepare('SELECT 1 FROM time_polls WHERE group_id=?').get(s.groupB)).toBeUndefined();s.db.exec('DROP TRIGGER synthetic');}
 s.db.exec("CREATE TRIGGER synthetic BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'synthetic'); END");const id=await s.create();s.db.exec('DROP TRIGGER synthetic');await s.vote(id);const p=await s.read(id);
 for(const table of ['event_conditions','event_audit','attendee_consents','notifications']){s.db.exec("CREATE TRIGGER synthetic BEFORE INSERT ON "+table+" BEGIN SELECT RAISE(ABORT,'synthetic'); END");const r=await s.manage(id,{action:'finalize',base_vote_revision:p.vote_revision,option_id:p.options[0]!.id,accept_terms:true,registration_deadline:'2026-12-09T08:00:00Z'});expect(r.statusCode,table+': '+r.body).toBe(500);expect(s.db.prepare('SELECT 1 FROM events WHERE group_id=?').get(s.groupB)).toBeUndefined();expect((await s.read(id)).status).toBe('open');s.db.exec('DROP TRIGGER synthetic');}
});
it('recovers proven original creation intents without changing receipt bytes and leaves opaque operations unresolved',async()=>{
 const db=openDatabase(':memory:');fixture(db);cleanup.push(async()=>{db.close();});const intent=randomUUID(),input=CreateTimePoll.parse({...definition,client_intent:intent}),id=db.transaction(()=>executePollCreation(db,preparePollCreation(input,moment),{id:'alice',nickname:'小青'},moment,{enabled:false},work=>work())).immediate(),poll=pollRow(db,id),result={id,revision:poll.revision,vote_revision:poll.vote_revision,event_id:null,removed:false};
 db.transaction(()=>recordCreateIntent(db,'alice','poll',intent,input,result,moment.toISOString())).immediate();const key=randomUUID();db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice',key,'time-poll:'+hash('opaque'),JSON.stringify(result),moment.toISOString());migrateGroupIsolation(db,{sourceId:'receipt',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const ctx=requireGroupMember(db,groupA,'alice');expect(readGroupPollResult(db,ctx,groupPollIntentKey(groupA,intent))).toEqual(result);expect(readGroupPollResult(db,ctx,key)).toBeUndefined();expect((db.prepare('SELECT response_json FROM group_request_results WHERE request_key=?').get(groupPollIntentKey(groupA,intent)) as {response_json:string}).response_json).toBe((db.prepare('SELECT response_json FROM request_results WHERE request_key=?').get(createIntentKey('poll',intent)) as {response_json:string}).response_json);
});

it('locates old poll links by ownership before returning the canonical group, hiding unauthorized and removed resources',async()=>{
 const s=await setup(),id=await s.create(),auth=s.headers('bob');
 const allowed=await s.app.inject({url:'/api/v2/navigation/resource?kind=poll&id='+id,headers:auth});expect(allowed.statusCode,allowed.body).toBe(200);expect(allowed.json()).toEqual({groupId:s.groupB,path:'/g/'+s.groupB+'/time-polls/'+id});
 changeGroupMemberships(s.db,s.context('alice'),{members:[{userId:'bob',role:'member',status:'suspended',revision:1}]},moment);
 const denied=await s.app.inject({url:'/api/v2/navigation/resource?kind=poll&id='+id,headers:auth}),missing=await s.app.inject({url:'/api/v2/navigation/resource?kind=poll&id=missing',headers:auth});expect(denied.statusCode).toBe(404);expect(denied.json()).toEqual(missing.json());
 await s.manage(id,{action:'remove'});expect((await s.app.inject({url:'/api/v2/navigation/resource?kind=poll&id='+id,headers:s.headers()})).statusCode).toBe(404);
});

it('retains frozen opaque ballot receipts without adopting them and rejects altered source bytes',async()=>{
 const key=randomUUID(),s=await setup((db,id)=>{db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('bob',key,'time-poll:'+hash('original opaque vote'),JSON.stringify({id,revision:1,vote_revision:1,event_id:null,removed:false}),moment.toISOString());});
 expect(groupPollBallotToken(s.db,s.context('bob',groupA),s.sourcePoll)).toBe(pollBallotToken(s.source,s.sourcePoll,'bob'));
 expect(readGroupPollResult(s.db,s.context('bob',groupA),key)).toBeUndefined();
 expect((s.db.prepare('SELECT scope_kind FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get('bob',key) as {scope_kind:string}).scope_kind).toBe('unresolved');
 s.db.prepare("UPDATE request_results SET signature='changed' WHERE user_id='bob' AND request_key=?").run(key);
 const response=await s.app.inject({url:s.base(groupA)+'/'+s.sourcePoll,headers:s.headers('bob',groupA)});expect(response.statusCode).toBe(409);expect(response.json().code).toBe('LEGACY_SOURCE_UNAVAILABLE');
});
it('continues an original unsubmitted ballot with exact HTTP replies, replay and same-second conflict detection',async()=>{
 const s=await setup(),old=Fastify(),security=createSecurity(s.source,origin,()=>moment,'unit-secret');
 await old.register(cookie);old.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code,message:e.message});throw e;});registerTimePolls(old,s.source,security,()=>moment,{enabled:false});await old.ready();cleanup.push(()=>old.close());
 const readOld=async(actor='bob')=>(await old.inject({url:'/api/v2/time-polls/'+s.sourcePoll,headers:s.headers(actor,groupA)})).json();
 const initial=await readOld(),input={revision:initial.revision,ballot_token:initial.ballot_token,choices:initial.options.map((o:{id:string})=>({option_id:o.id,choice:'maybe'}))},auth=s.headers('bob',groupA);
 async function save(actor:string,payload:object,headers=s.headers(actor,groupA)){
  const before=await old.inject({method:'POST',url:'/api/v2/time-polls/'+s.sourcePoll+'/votes',headers,payload}),after=await s.write('/'+s.sourcePoll+'/votes',payload,actor,groupA,headers);
  expect(after.statusCode).toBe(before.statusCode);expect(after.json()).toEqual(before.json());
  const key=headers['idempotency-key'];
  expect(s.db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupA,actor,key)).toEqual(s.source.prepare('SELECT * FROM request_results WHERE user_id=? AND request_key=?').get(actor,key));
  expect(await s.read(s.sourcePoll,actor,groupA)).toEqual(await readOld(actor));return after;
 }
 const other=await readOld('alice');await save('alice',{revision:other.revision,ballot_token:other.ballot_token,choices:other.options.map((o:{id:string})=>({option_id:o.id,choice:'yes'}))});
 expect((await readOld()).ballot_token).toBe(initial.ballot_token);
 expect((await save('bob',input,auth)).statusCode).toBe(200);expect((await save('bob',input,auth)).statusCode).toBe(200);
 for(const choice of ['no','maybe']){const p=await readOld();await save('bob',{revision:p.revision,ballot_token:p.ballot_token,choices:p.options.map((o:{id:string})=>({option_id:o.id,choice}))});}
 expect((await save('bob',input)).statusCode).toBe(409);
});
it('keeps original create-intent keys in new original-group ballot projections and recovers them without duplication',async()=>{
 const s=await setup(),intent=randomUUID(),input=CreateTimePoll.parse({...definition,client_intent:intent}),poll=pollRow(s.source,s.sourcePoll),result={id:poll.id,revision:poll.revision,vote_revision:poll.vote_revision,event_id:poll.event_id,removed:false},context=s.context('alice',groupA);
 s.source.transaction(()=>recordCreateIntent(s.source,'alice','poll',intent,input,result,moment.toISOString())).immediate();recordGroupPollIntent(s.db,context,intent,input,result,moment.toISOString());
 expect(groupPollBallotToken(s.db,context,poll.id)).toBe(pollBallotToken(s.source,poll.id,'alice'));
 expect(priorGroupPollIntent(s.db,context,intent,input)).toEqual(result);expect(viewGroupPollIntent(s.db,context,intent)).toMatchObject({state:'existing',id:poll.id});
 expect(priorGroupPollIntent(s.db,s.context('alice'),intent,input)).toBeUndefined();
 expect(()=>priorGroupPollIntent(s.db,context,intent,{...input,title:'改稿'})).toThrow();
});

it('does not double-count migrated canonical and group create-intent aliases in the original ballot token',async()=>{
 const intent=randomUUID(),input=CreateTimePoll.parse({...definition,client_intent:intent}),s=await setup((db,id)=>{const poll=pollRow(db,id),result={id,revision:poll.revision,vote_revision:poll.vote_revision,event_id:null,removed:false};db.transaction(()=>recordCreateIntent(db,'alice','poll',intent,input,result,moment.toISOString())).immediate();});
 const context=s.context('alice',groupA);expect(groupPollBallotToken(s.db,context,s.sourcePoll)).toBe(pollBallotToken(s.source,s.sourcePoll,'alice'));
 expect(priorGroupPollIntent(s.db,context,intent,input)).toMatchObject({id:s.sourcePoll});expect(readGroupPollResult(s.db,context,groupPollIntentKey(groupA,intent))).toMatchObject({id:s.sourcePoll});
});
