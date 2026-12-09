import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { createApp, hash } from './app';
import { eventRow, eventScopes, storedArrangement } from './activity-arrangements';

const origin='https://rebuild.example';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0))await close();});
async function setup(){
  const db=openDatabase(':memory:');fixture(db);
  db.exec("INSERT INTO user_admin_roles VALUES('bob',1,1,'before'); INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,confirmation_state,accepted_conditions_version,created_at,updated_at) VALUES('owner-person','listen','alice','alice','','self','confirmed','accepted',1,'before','before')");
  const app=createApp({db,origin,now:()=>new Date('2026-12-08T00:00:00Z'),pairedBackupScheduling:false,activityFormationScheduling:false});await app.ready();
  cleanup.push(async()=>{await app.close();db.close();});
  async function headers(user:string){const cookie='kanban_session=fixture-'+user,s=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();return {cookie,origin,'x-account-scope':s.scope,'x-csrf-token':s.csrf};}
  db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run('charlie',hash('fixture-charlie'),'第三人','2026-12-08T00:00:00Z');
  db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-charlie'),'charlie','2026-12-08T00:00:00Z');
  const alice=await headers('alice'),bob=await headers('bob'),charlie=await headers('charlie');
  const read=(path:string,h=bob)=>app.inject({url:'/api/v2/'+path,headers:h});
  const write=(path:string,payload:object,h=bob,key=randomUUID(),method:'POST'|'PUT'='POST')=>app.inject({method,url:'/api/v2/'+path,headers:{...h,'idempotency-key':key},payload});
  const revoke=()=>db.exec("UPDATE user_admin_roles SET is_admin=0,revision=revision+1 WHERE user_id='bob'");
  return {db,app,alice,bob,charlie,read,write,revoke};
}

it('matches organizer management capabilities for public, private, draft and terminal activities',async()=>{
  const s=await setup();
  for(const id of ['listen','invite','draft','past']){
    for(const suffix of ['', '/delegation','/roster','/lifecycle','/rooms/overview']){
      const owner=await s.read('activities/'+id+suffix,s.alice),admin=await s.read('activities/'+id+suffix);
      expect(admin.statusCode,id+suffix).toBe(owner.statusCode);
      if(!suffix&&owner.statusCode===200){
        const a=admin.json().capabilities,o=owner.json().capabilities;
        for(const name of ['isOwner','myScopes','canEditArrangements','canManageSettlement','lifecycle','attendance'])expect(a[name],id+':'+name).toEqual(o[name]);
        expect(a.ownerName).toBe('小青');
      }
    }
    expect(eventRow(s.db,id)!.owner_id).toBe('alice');
  }
  expect((await s.read('activities/deleted')).statusCode).toBe(404);
  expect(s.db.prepare('SELECT * FROM event_roles').all()).toEqual([]);
});

it('edits all organizer settings, keeps original consent pending, audits the administrator and revokes cached writes',async()=>{
  const s=await setup(),event=eventRow(s.db,'listen')!,key=randomUUID();
  const payload={revision:event.revision,values:{...storedArrangement(event),location:'新地點',feePolicy:'新的費用',withdrawalDeadline:event.starts_at,visibility:'invitation',botEnabled:false},reason:'重新核對安排'};
  const result=await s.write('activities/listen/arrangements',payload,s.bob,key,'PUT');expect(result.statusCode,result.body).toBe(200);
  expect(eventRow(s.db,'listen')!.owner_id).toBe('alice');
  expect(s.db.prepare("SELECT confirmation_state,accepted_conditions_version FROM attendees WHERE id='owner-person'").get()).toEqual({confirmation_state:'pending',accepted_conditions_version:1});
  expect(s.db.prepare('SELECT * FROM attendee_consents').all()).toEqual([]);
  expect(s.db.prepare("SELECT actor_id,action FROM event_audit ORDER BY version DESC LIMIT 1").get()).toEqual({actor_id:'bob',action:'event_admin_updated'});
  const consent=await s.write('activities/listen/attendees/owner-person/conditions',{revision:eventRow(s.db,'listen')!.revision,conditionsVersion:2,decision:'accepted',reason:''});expect(consent.statusCode).toBe(403);
  s.revoke();expect((await s.read('activities/listen')).statusCode).toBe(404);
  expect((await s.write('activities/listen/arrangements',payload,s.bob,key,'PUT')).statusCode).toBe(404);
  expect((await s.read('activities/management-results/'+key)).statusCode).toBe(404);
});

it('allows simple title edits without an administrator-specific reason and still validates revisions and accounts',async()=>{
  const s=await setup(),event=eventRow(s.db,'listen')!,payload={revision:event.revision,values:{...storedArrangement(event),title:'更正標題'},reason:''};
  expect((await s.write('activities/listen/arrangements',payload,s.bob,randomUUID(),'PUT')).statusCode).toBe(200);
  expect(eventRow(s.db,'listen')!.conditions_version).toBe(1);
  expect((await s.write('activities/listen/arrangements',payload,s.bob,randomUUID(),'PUT')).statusCode).toBe(409);
  for(const h of [{...s.bob,'x-account-scope':'stale'},{...s.bob,'x-csrf-token':'invalid'},{...s.bob,origin:'https://other.example'}])expect((await s.write('activities/listen/lifecycle',{revision:2,action:'pause',reason:'',confirm:true},h)).statusCode).toBeGreaterThanOrEqual(400);
});

it('lists and publishes another organizer draft using the acting account explicit personal consent',async()=>{
  const s=await setup();expect((await s.read('me/activity-drafts')).json().drafts.map((d:{id:string})=>d.id)).toContain('draft');
  const draft=(await s.read('activities/draft/draft')).json();expect(draft).toMatchObject({isOwner:true,canEdit:true,canRemove:true,ownerName:'小青'});
  const result=await s.write('activities/draft/draft/publish',{revision:draft.revision,acceptConditions:true,confirm:true});expect(result.statusCode,result.body).toBe(200);
  expect(eventRow(s.db,'draft')!.owner_id).toBe('alice');
  expect(s.db.prepare("SELECT user_id,manager_id FROM attendees WHERE event_id='draft'").all()).toEqual([{user_id:'bob',manager_id:'bob'}]);
  expect(s.db.prepare("SELECT actor_id FROM attendee_consents WHERE event_id='draft'").all()).toEqual([{actor_id:'bob'}]);
  s.revoke();expect((await s.read('me/activity-drafts')).json().drafts).toEqual([]);
});

it('allows room assignment and settlement publication while retaining ownership and current-role receipt guards',async()=>{
  const s=await setup();
  const rooms=(await s.read('activities/listen/rooms')).json();expect(rooms.can_manage).toBe(true);
  const room={id:'a'.repeat(16),name:'包間',payer_id:rooms.payers.find((p:{name:string})=>p.name==='小青').id,person_ids:['owner-person']};
  const payload={revision:eventRow(s.db,'listen')!.revision,rooms:[room],reason:'核對包間',confirm:true},key=randomUUID();
  const saved=await s.write('activities/listen/rooms',payload,s.bob,key);expect(saved.statusCode,saved.body).toBe(200);
  expect((await s.read('activities/listen/rooms/overview')).json().can_manage).toBe(true);
  expect((await s.write('activities/listen/lifecycle',{revision:eventRow(s.db,'listen')!.revision,action:'finish',reason:'',confirm:true})).statusCode).toBe(200);
  const input={revision:eventRow(s.db,'listen')!.revision,base_version:0,reviewed_roster:true,rooms:[{...room,name:'實際包間',amount:'10.00'}],people:[{id:'owner-person'}],items:[{id:'b'.repeat(16),name:'消費',amount:'10.00'}]};
  const preview=await s.write('activities/listen/settlement/preview',input);expect(preview.statusCode,preview.body).toBe(200);
  const published=await s.write('activities/listen/settlement',{...input,preview_token:preview.json().preview_token,confirm:true});expect(published.statusCode,published.body).toBe(200);
  expect(s.db.prepare("SELECT actor_id FROM settlement_history WHERE event_id='listen'").get()).toEqual({actor_id:'bob'});
  expect(eventRow(s.db,'listen')!.owner_id).toBe('alice');
  s.revoke();expect((await s.write('activities/listen/rooms',payload,s.bob,key)).statusCode).toBe(403);
});

it('allows owner lifecycle operations and rechecks administrator authority after removal',async()=>{
  const s=await setup();
  for(const action of ['pause','resume','formation','start','finish','archive','unarchive']){
    const result=await s.write('activities/invite/lifecycle',{revision:eventRow(s.db,'invite')!.revision,action,reason:'核對活動',confirm:true});expect(result.statusCode,action+result.body).toBe(200);
  }
  const payload={revision:eventRow(s.db,'invite')!.revision,action:'remove',reason:'',confirm:true},key=randomUUID();
  expect((await s.write('activities/invite/lifecycle',payload,s.bob,key)).statusCode).toBe(200);
  expect((await s.write('activities/invite/lifecycle',payload,s.bob,key)).statusCode).toBe(200);
  s.revoke();expect((await s.write('activities/invite/lifecycle',payload,s.bob,key)).statusCode).toBe(404);
});

it('accepts administrator-issued delegation, blocks self and current-organizer targets, and invalidates revoked issuers',async()=>{
  const s=await setup();
  const invite=()=>s.write('activities/listen/delegation/invitations',{revision:eventRow(s.db,'listen')!.revision,kind:'cohost',targetName:'協辦',attendeeId:null,permissions:['roster'],reason:'分擔管理',confirm:true});
  const bad=await s.write('activities/listen/delegation/invitations',{revision:eventRow(s.db,'listen')!.revision,kind:'transfer',targetName:'現任發起者',attendeeId:'owner-person',permissions:[],reason:'交接',confirm:true});expect(bad.statusCode).toBe(400);
  expect((await invite()).statusCode).toBe(200);
  const token=(await s.read('activities/listen/delegation')).json().invitations[0].token;
  const accept={revision:eventRow(s.db,'listen')!.revision,acceptResponsibility:true,confirm:true};
  expect((await s.write('activities/listen/delegation/preview/'+token+'/accept',accept)).statusCode).toBe(409);
  s.revoke();expect((await s.read('activities/listen/delegation/preview/'+token,s.alice)).statusCode).toBe(404);
  s.db.exec("UPDATE user_admin_roles SET is_admin=1 WHERE user_id='bob'");
  expect((await s.write('activities/listen/delegation/preview/'+token+'/accept',accept,s.charlie)).statusCode).toBe(200);
  expect(eventScopes(s.db,eventRow(s.db,'listen')!,'charlie')).toEqual(new Set(['roster']));
  expect(eventRow(s.db,'listen')!.owner_id).toBe('alice');
});

it('gives no administrator authority to privacy-deleted identities or rescue-only sessions',async()=>{
  const s=await setup();s.db.prepare("INSERT INTO privacy_requests VALUES('erased','bob','pending','before','before','')").run();
  expect(eventScopes(s.db,eventRow(s.db,'listen')!,'bob')).toEqual(new Set());
  expect((await s.read('activities/invite')).statusCode).toBe(401);
  expect((await s.app.inject({url:'/api/v2/activities/invite',headers:{cookie:'kanban_admin=rescue-only'}})).statusCode).toBe(404);
});
