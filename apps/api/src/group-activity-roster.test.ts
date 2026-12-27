import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, changeGroupMemberships, updateGroupNickname, type DB } from '@qgroup/database';
import { ActivityArrangementInput, PreviewRegistration } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { fixture } from '../testsupport/fixture';
import { createSecurity, accountScope } from './security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupActivityRoster, groupActivityRoster, groupAttendeeMusic } from './group-activity-roster';
import { activityRoster, attendeeMusic } from './activity-roster';
import { createGroupActivity } from './group-activity-commands';
import { previewGroupRegistration, submitGroupRegistration } from './group-activity-registration';
import { sharedActivities } from './group-connections';
import { groupMusicProfileCard } from './group-music-matches';
import { saveGroupProfile } from './group-music-repository';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA = 'g_' + 'a'.repeat(32), moment = new Date('2026-12-06T08:00:00Z');
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const capture = (db: DB, groupId: string) => groupOwnedTables.map(table => [table, db.prepare('SELECT * FROM "' + table + '" WHERE group_id=?').all(groupId)]);
async function setup() {
  const db = openDatabase(':memory:'); fixture(db);
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const b = provisionGroup(db, { name:'B', adminUserIds:['alice'] }, 'offline:unit', moment).id;
  changeGroupMemberships(db, requireGroupAdmin(db, b, 'alice'), { members:[{ userId:'bob', role:'member', status:'active', revision:0 }] }, moment);
  const alice = requireGroupMember(db, b, 'alice'), bob = requireGroupMember(db, b, 'bob');
  const activity = createGroupActivity(db, alice, { values:ActivityArrangementInput.parse({ title:'B 活動', category:'其他', location:'地點',
    startsAt:'2099-12-12T06:00:00Z', deadline:'2099-12-11T06:00:00Z', capacity:2 }), publish:true, confirm:true, acceptConditions:true }, moment);
  const input = PreviewRegistration.parse({ revision:activity.revision, people:[{ isSelf:true, payerKind:'self' }, { isSelf:false, name:'小白', payerKind:'manager' }], queueMode:'individual', intent:'registered' });
  const preview = previewGroupRegistration(db, bob, activity.id, input, moment);
  submitGroupRegistration(db, bob, activity.id, { ...input, previewToken:preview.token, conditionsVersion:preview.conditionsVersion, acceptConditions:true, acceptPartial:true, confirm:true }, moment);
  const app = Fastify(); await app.register(cookie); registerHttpResponseValidation(app);
  const security = createSecurity(db, 'https://roster.invalid', () => moment, 'unit-secret');
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.status).send({ code:error.code, message:error.message });
    if (error instanceof z.ZodError) return reply.code(400).send({ code:'INVALID_INPUT' });
    return reply.code(500).send({ code:'INTERNAL_ERROR' });
  });
  registerGroupActivityRoster(app, db, security); await app.ready();
  cleanup.push(async () => { await app.close(); db.close(); });
  const headers = (id = 'alice') => ({ cookie:'kanban_session=fixture-' + id, 'x-account-scope':accountScope(id) });
  return { db, app, b, alice, bob, id:activity.id, headers, base:'/api/v2/groups/' + b + '/activities/' + activity.id };
}

it('matches original roster order, payment origin and participant music projections after migration', () => {
  const source = openDatabase(':memory:'), db = openDatabase(':memory:'); fixture(source); fixture(db);
  cleanup.push(async () => { source.close(); db.close(); });
  for (const conn of [source, db]) conn.exec(`
    INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party','listen','bob','individual','before');
    INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at)
      VALUES('self','listen','bob','bob','party','舊稱呼','備註','self','confirmed','before','before');
    INSERT INTO attendees(id,event_id,manager_id,party_id,name,payer_kind,status,created_at,updated_at)
      VALUES('guest','listen','bob','party','小白','manager','waiting','before','before');
    INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('alice-music','alice',1,'before'),('bob-music','bob',1,'before');
    INSERT INTO music_selections VALUES('alice-music','main-0',4,0),('bob-music','main-0',4,0),('bob-music','sub-0',3,1);
  `);
  migrateGroupIsolation(db, { sourceId:'unit', groupId:groupA, name:'A', membershipBasis:'existing_site_accounts', actorRef:'offline:unit' }, moment);
  const context = requireGroupMember(db, groupA, 'alice');
  expect(groupActivityRoster(db, context, 'listen')).toEqual(activityRoster(source, 'listen', 'alice'));
  expect(groupAttendeeMusic(db, context, 'listen', 'self')).toEqual(attendeeMusic(source, 'listen', 'self', 'alice'));
  expect(groupAttendeeMusic(db, context, 'listen', 'guest')).toEqual({ state:'unlinked' });
});

it('uses only group nicknames and actual attendee links; B profiles and ordering never change A', async () => {
  const { db, app, b, alice, bob, id, headers, base } = await setup(), before = capture(db, groupA);
  for (const group of [groupA, b]) {
    const key = group === b ? 'b-entry' : 'a-entry';
    db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(group, key, '同名詞條', 'main');
    for (const userId of ['alice','bob']) saveGroupProfile(db, requireGroupMember(db, group, userId), { profileId:null, revision:0, musicEpoch:0,
      selections:[{ entryId:key, level:group === b ? 4 : 1 }] }, moment);
  }
  const aWithProfiles = capture(db, groupA);
  updateGroupNickname(db, bob, { nickname:'B 群稱呼', revision:1 }, moment);
  const roster = await app.inject({ url:base + '/roster', headers:headers() }); expect(roster.statusCode, roster.body).toBe(200);
  expect(roster.json().participants.map((p: { name:string; status:string; waitingPosition:number|null }) => [p.name,p.status,p.waitingPosition]))
    .toEqual([['小青','confirmed',null],['B 群稱呼','confirmed',null],['小白','waiting',1]]);
  const self = (db.prepare('SELECT id FROM attendees WHERE group_id=? AND event_id=? AND user_id=?').get(b, id, 'bob') as { id:string }).id;
  const guest = (db.prepare('SELECT id FROM attendees WHERE group_id=? AND event_id=? AND user_id IS NULL').get(b, id) as { id:string }).id;
  const music = await app.inject({ url:base + '/attendees/' + self + '/music', headers:headers() }); expect(music.statusCode, music.body).toBe(200);
  expect(roster.json().participants.every((p:{connection?:unknown})=>!p.connection)).toBe(true);
  const linked=await app.inject({url:base+'/roster?includeAccess=1&connections=1',headers:headers()});
  expect(linked.statusCode,linked.body).toBe(200);
  const profileId=music.json().profileId;
  expect(linked.json().participants.map((p:{connection?:unknown})=>p.connection)).toEqual([undefined,{profileId,shared:['同名詞條']},undefined]);
  expect(groupMusicProfileCard(db,alice,profileId,undefined,{excludeRemoved:true},moment).sharedActivities)
    .toEqual([{id,title:'B 活動',timezone:expect.any(String),startsAt:expect.stringContaining('2099-12-12'),past:false,attendeeId:self}]);
  expect(sharedActivities(db,alice,moment).has(profileId)).toBe(true);
  expect(sharedActivities(db,alice,new Date('2100-01-01')).size).toBe(0);
  expect(sharedActivities(db,alice,new Date('2100-01-01'),undefined,profileId).get(profileId)?.[0]?.past).toBe(true);
  db.prepare("UPDATE events SET visibility='invitation' WHERE group_id=? AND id=?").run(b,id);
  expect(sharedActivities(db,alice,moment,undefined,profileId).size).toBe(0);
  db.prepare("UPDATE events SET visibility='public' WHERE group_id=? AND id=?").run(b,id);
  db.prepare("UPDATE attendees SET attendance='absent' WHERE group_id=? AND id=?").run(b,self);
  expect(sharedActivities(db,alice,moment,undefined,profileId).size).toBe(0);
  expect(music.json().picks).toEqual([{ entryId:'b-entry', name:'同名詞條', kind:'main', level:4, shared:true }]);
  expect((await app.inject({ url:base + '/attendees/' + guest + '/music', headers:headers() })).json()).toEqual({ state:'unlinked' });
  expect(groupActivityRoster(db, alice, id).participants[1]!.managerName).toBe('B 群稱呼');
  expect(capture(db, groupA)).toEqual(aWithProfiles); expect(before).not.toEqual(aWithProfiles); expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rejects foreign IDs and revoked group music access; a retained activity grant only permits its roster', async () => {
  const { db, app, b, id, headers, base } = await setup();
  const person = (db.prepare('SELECT id FROM attendees WHERE group_id=? AND event_id=? LIMIT 1').get(b, id) as { id:string }).id;
  expect((await app.inject({ url:base.replace(b, groupA) + '/roster', headers:headers() })).statusCode).toBe(404);
  expect((await app.inject({ url:base.replace(id, 'listen') + '/attendees/' + person + '/music', headers:headers() })).statusCode).toBe(404);
  expect((await app.inject({ url:base + '/attendees/missing/music', headers:headers() })).statusCode).toBe(404);
  expect((await app.inject({ url:base + '/roster' })).statusCode).toBe(404);
  expect((await app.inject({ url:base + '/attendees/' + person + '/music' })).statusCode).toBe(401);
  changeGroupMemberships(db, requireGroupAdmin(db, b, 'alice'), { members:[{ userId:'bob', role:'member', status:'suspended', revision:1 }] }, moment);
  expect((await app.inject({ url:base + '/roster', headers:headers('bob') })).statusCode).toBe(200);
  expect((await app.inject({ url:base + '/attendees/' + person + '/music', headers:headers('bob') })).statusCode).toBe(404);
  db.prepare('DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').run(b, id, 'bob');
  expect((await app.inject({ url:base + '/roster', headers:headers('bob') })).statusCode).toBe(404);
});

it.each(['suspended','left'] as const)('retains %s attendees and payment responsibility while denying their music, then restores access', async status => {
  const { db, app, b, alice, bob, id, headers, base } = await setup();
  db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b, 'entry', '詞條', 'main');
  for (const context of [alice,bob]) saveGroupProfile(db, context, {profileId:null,revision:0,musicEpoch:0,selections:[{entryId:'entry',level:4}]}, moment);
  const before = groupActivityRoster(db, alice, id), kept = capture(db, b);
  const person = before.participants.find(p => p.name === '小白' && !p.isGuest) ?? before.participants[1]!;
  changeGroupMemberships(db, requireGroupAdmin(db, b, 'alice'), {members:[{userId:'bob',role:'member',status,revision:1}]}, moment);
  const result = await app.inject({url:base+'/roster',headers:headers()}); expect(result.statusCode,result.body).toBe(200);
  const roster = result.json();
  expect(roster.participants.map(({accessState,...row}:Record<string,unknown>) => row)).toEqual(before.participants);
  expect(roster.participants.find((p:{id:string}) => p.id === person.id).accessState).toBe(status === 'left' ? 'removed' : 'restricted');
  expect(roster.participants.find((p:{isGuest:boolean}) => p.isGuest)).not.toHaveProperty('accessState');
  const retained=await app.inject({url:base+'/roster',headers:headers('bob')});
  expect(retained.statusCode).toBe(200);
  expect(retained.body).not.toContain('accessState');
  expect(retained.json().participants.find((p:{id:string})=>p.id===person.id)).toMatchObject({participationNeedsReview:true});
  const denied = await app.inject({url:base+'/attendees/'+person.id+'/music',headers:headers()});
  expect(denied.statusCode).toBe(404); expect(denied.body).not.toMatch(/profileId|picks|詞條/);
  for (const table of ['attendees','events','roster_parties','attendee_payment_origins','finance_entries','bot_outbox'])
    expect(capture(db,b).find(([name]) => name === table)).toEqual(kept.find(([name]) => name === table));
  changeGroupMemberships(db, requireGroupAdmin(db,b,'alice'), {members:[{userId:'bob',role:'member',status:'active',revision:2}]}, moment);
  expect(groupActivityRoster(db, requireGroupMember(db,b,'alice'), id)).toEqual(before);
  expect((await app.inject({url:base+'/attendees/'+person.id+'/music',headers:headers()})).json().state).toBe('ready');
  expect(groupActivityRoster(db,requireGroupMember(db,groupA,'alice'),'listen').participants.every(p => !p.accessState)).toBe(true);
});

it.each(['retired','erased','privacy'] as const)('does not expose %s participant profiles', async kind => {
  const { db, b, alice, bob, id } = await setup();
  const person = (db.prepare('SELECT id FROM attendees WHERE group_id=? AND event_id=? AND user_id=?').get(b, id, 'bob') as { id:string }).id;
  expect(groupAttendeeMusic(db, alice, id, person)).toEqual({ state:'viewer_unlinked' });
  db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b, 'entry', '詞條', 'main');
  const profile = saveGroupProfile(db, bob, { profileId:null, revision:0, musicEpoch:0, selections:[{ entryId:'entry', level:4 }] }, moment);
  saveGroupProfile(db, alice, { profileId:null, revision:0, musicEpoch:0, selections:[{ entryId:'entry', level:4 }] }, moment);
  expect(groupAttendeeMusic(db, alice, id, person).state).toBe('ready');
  if (kind === 'retired') db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'profile_retirement',0,?)").run(b, JSON.stringify({ profileId:profile.id }));
  if (kind === 'erased') db.prepare('UPDATE music_profiles SET erased_at=?,user_id=NULL WHERE group_id=? AND id=?').run(moment.toISOString(), b, profile.id);
  if (kind === 'privacy') db.prepare("INSERT INTO privacy_requests VALUES('privacy','bob','requested',?,?, '')").run(moment.toISOString(), moment.toISOString());
  expect(groupAttendeeMusic(db, alice, id, person)).toEqual({ state:'unlinked' });
});
