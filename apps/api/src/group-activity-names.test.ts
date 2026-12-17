import {afterEach,expect,it} from 'vitest';
import {ActivityArrangementInput,InviteActivityManager,AcceptActivityManager,IssueActivityInvitations,AcceptActivityInvitation,IssueAttendeeClaim,RequestAttendeeClaim} from '@qgroup/contracts';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityInvitationGroup,requireActivityGrantGroup,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createGroupActivity} from './group-activity-commands';
import {inviteGroupActivityManager,acceptGroupActivityManager,groupActivityDelegation} from './group-activity-delegation';
import {issueGroupActivityInvitations,acceptGroupActivityInvitation} from './group-activity-invitations';
import {issueGroupAttendeeClaim,requestGroupAttendeeClaim,groupActivityClaims} from './group-activity-claims';
import {groupActivityActor,groupActivityPeople} from './group-activity-arrangements';
import {groupActivityRoster} from './group-activity-roster';
import {groupActivityCapabilities} from './group-activity-capabilities';
import {groupFinanceParties} from './group-finance-context';
import {groupSettlementRoster} from './group-settlement-context';
import {groupActivityNameSQL,readGroupActivityName,groupInvitationActorName} from './group-activity-names';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
const groupA='g_'+'a'.repeat(32),time=new Date('2026-12-06T08:00:00Z');
const databases:DB[]=[];afterEach(()=>{for(const db of databases.splice(0))db.close();});
const snapshot=(db:DB,g:string)=>groupOwnedTables.map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(g));
function setup(){
 const db=openDatabase(':memory:');databases.push(db);fixture(db);migrateGroupIsolation(db,{sourceId:'names',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time),context=requireGroupMember(db,b.id,'alice');
 const values=ActivityArrangementInput.parse({title:'名稱測試',category:'其他',location:'地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:8});
 const create=()=>createGroupActivity(db,context,{values,publish:true,confirm:true,acceptConditions:true},time);
 const event=create();
 const invite=(id=event.id,kind:'cohost'|'transfer'='cohost',name='B 群協辦')=>{
  const revision=(db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(b.id,id) as {revision:number}).revision;
  const result=inviteGroupActivityManager(db,context,id,InviteActivityManager.parse({revision,kind,targetName:name,permissions:['roster','attendance','settlement','schedule'],reason:'名稱核對',confirm:true}),time);
  const token=(db.prepare('SELECT token FROM management_invitations WHERE group_id=? AND id=?').get(b.id,result.operationId) as {token:string}).token;
  return {token,context:requireActivityInvitationGroup(db,b.id,id,token,'delegation_accept','bob',()=>time),revision:result.revision};
 };
 return {db,groupB:b.id,context,event,create,invite};
}

it('keeps guest cohost labels within each event through shared-account and other-group nickname changes',()=>{
 const s=setup(),before=snapshot(s.db,groupA),invitation=s.invite();expect(groupInvitationActorName(s.db,invitation.context)).toBe('B 群協辦');
 s.db.prepare("UPDATE users SET nickname='全站私人稱呼' WHERE id='bob'").run();expect(groupInvitationActorName(s.db,invitation.context)).toBe('B 群協辦');
 acceptGroupActivityManager(s.db,invitation.context,invitation.token,AcceptActivityManager.parse({revision:invitation.revision,acceptResponsibility:true,confirm:true}),time);
 const guest=requireActivityGrantGroup(s.db,s.groupB,s.event.id,'bob');expect(groupActivityActor(s.db,guest).nickname).toBe('B 群協辦');
 expect(groupActivityDelegation(s.db,guest,s.event.id,time).roles[0]!.name).toBe('B 群協辦');expect(groupActivityCapabilities(s.db,guest,s.event.id,time).settlerName).toBe('B 群協辦');
 const next=s.create(),other=s.invite(next.id,'cohost','B 另一場協辦');acceptGroupActivityManager(s.db,other.context,other.token,AcceptActivityManager.parse({revision:other.revision,acceptResponsibility:true,confirm:true}),time);
 expect(readGroupActivityName(s.db,s.context,next.id,'bob')).toBe('B 另一場協辦');expect(readGroupActivityName(s.db,s.context,s.event.id,'bob')).toBe('B 群協辦');
 expect(()=>readGroupActivityName(s.db,guest,next.id,'bob')).toThrow();expect(snapshot(s.db,groupA)).toEqual(before);
});

it('preserves invited attendee names and manager labels without importing shared-account names',()=>{
 const s=setup(),issued=issueGroupActivityInvitations(s.db,s.context,s.event.id,IssueActivityInvitations.parse({revision:s.event.revision,people:[{isSelf:false,name:'B 受邀者',note:'保留備註',payerKind:'self'}],reason:'名稱核對',confirm:true}),time);
 const person=s.db.prepare("SELECT id,invitation_token FROM attendees WHERE group_id=? AND event_id=? AND status='invited'").get(s.groupB,s.event.id) as {id:string;invitation_token:string};
 const proof=requireActivityInvitationGroup(s.db,s.groupB,s.event.id,person.invitation_token,'roster_accept','bob',()=>time);expect(groupInvitationActorName(s.db,proof)).toBe('B 受邀者');
 s.db.prepare("UPDATE users SET nickname='他群稱呼' WHERE id='bob'").run();
 acceptGroupActivityInvitation(s.db,proof,person.invitation_token,AcceptActivityInvitation.parse({revision:issued.revision,conditionsVersion:1,acceptConditions:true,acceptWaiting:true,confirm:true}),time);
 s.db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'managed',?,'bob','B 同行','manager','confirmed','before','before')").run(s.groupB,s.event.id);
 const guest=requireActivityGrantGroup(s.db,s.groupB,s.event.id,'bob'),roster=groupActivityRoster(s.db,guest,s.event.id);expect(roster.participants.find(p=>p.id===person.id)).toMatchObject({name:'B 受邀者',managerName:'B 受邀者'});expect(roster.participants.find(p=>p.id==='managed')).toMatchObject({name:'B 同行',managerName:'B 受邀者',payerName:'B 受邀者'});
 expect(groupActivityPeople(s.db,guest,s.event.id).find(p=>p.id==='managed')!.manager_name).toBe('B 受邀者');expect(s.db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(s.groupB,'bob')).toBeUndefined();
});

it('uses the accepted transfer name for the guest owner, finance parties and collector',()=>{
 const s=setup(),invitation=s.invite(s.event.id,'transfer','B 新發起者');acceptGroupActivityManager(s.db,invitation.context,invitation.token,AcceptActivityManager.parse({revision:invitation.revision,acceptResponsibility:true,confirm:true}),time);
 const guest=requireActivityGrantGroup(s.db,s.groupB,s.event.id,'bob');s.db.prepare("UPDATE users SET nickname='不可跨群讀取' WHERE id='bob'").run();
 expect(groupActivityDelegation(s.db,guest,s.event.id,time).ownerName).toBe('B 新發起者');expect(groupActivityCapabilities(s.db,guest,s.event.id,time).ownerName).toBe('B 新發起者');
 expect([...groupFinanceParties(s.db,guest,s.event.id).parties.values()].some(p=>p.name==='B 新發起者')).toBe(true);expect(groupSettlementRoster(s.db,guest,s.event.id).collector.name).toBe('B 新發起者');
 expect(JSON.stringify(groupSettlementRoster(s.db,guest,s.event.id))).not.toContain('不可跨群讀取');
});

it('keeps the requester name saved by this claim and grants no membership or activity read',()=>{
 const s=setup();s.db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'guest',?,'alice','B 被代報者','manager','confirmed','before','before')").run(s.groupB,s.event.id);
 const issued=issueGroupAttendeeClaim(s.db,s.context,s.event.id,IssueAttendeeClaim.parse({revision:s.event.revision,attendeeId:'guest',reason:'名稱核對',confirm:true}),time);
 const token=(s.db.prepare('SELECT token FROM attendee_claims WHERE group_id=? AND id=?').get(s.groupB,issued.claimId) as {token:string}).token,proof=requireActivityInvitationGroup(s.db,s.groupB,s.event.id,token,'claim_request','bob',()=>time);
 expect(groupInvitationActorName(s.db,proof)).toBe('B 被代報者');requestGroupAttendeeClaim(s.db,proof,token,RequestAttendeeClaim.parse({revision:issued.revision,confirmIdentity:true,keepPayment:true,confirm:true}),time);
 s.db.prepare("UPDATE users SET nickname='私人改名' WHERE id='bob'").run();expect(groupActivityClaims(s.db,s.context,s.event.id,time).claims[0]!.requesterName).toBe('B 被代報者');expect(()=>requireActivityGrantGroup(s.db,s.groupB,s.event.id,'bob')).toThrow();
});

it('does not infer a name or identity from another group, event or another person with the same name',()=>{
 const s=setup();expect(readGroupActivityName(s.db,s.context,s.event.id,'bob')).toBe('參與者');
 s.db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'same-name',?,'alice','小白','self','confirmed','before','before')").run(s.groupB,s.event.id);
 expect(readGroupActivityName(s.db,s.context,s.event.id,'bob')).toBe('參與者');expect(()=>groupActivityNameSQL('e.group_id','users.nickname); DROP TABLE users;--','e.id')).toThrow('Invalid');
 expect(readGroupActivityName(s.db,requireGroupMember(s.db,groupA,'alice'),'listen','bob')).toBe('小白');expect(readGroupActivityName(s.db,s.context,s.event.id,'bob')).toBe('參與者');expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
