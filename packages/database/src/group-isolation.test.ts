import { describe, expect, it } from 'vitest';
import {
  openDatabase, migrateGroupIsolation, provisionGroup, assertDatabaseUsable,
  requireGroupMember, requireGroupAdmin, assertGroupContext, changeGroupMemberships,
  listAccountGroups, readGroupPolicy, readGroupRequestResult, requireBotGroup, requireGroupService,
  updateGroupNickname,
  type GroupContext,
} from './index';
import { createHash,randomUUID } from 'node:crypto';
import { existsSync,mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGroupMigrationCandidate } from '../../../tools/migration/migrate-groups';
import {createPrivacy} from '../../../apps/api/src/privacy';
import {decodeErasureJournal,erasureJournalPath} from '../../../apps/api/src/erasure-journal';
import {groupErasureJournal,readVerifiedGroupErasureJournal} from '../../../apps/api/src/group-erasure-journal';
import Database from 'better-sqlite3';
import {groupOwnedTables} from './group-tables';
const groupA = 'g_' + 'a'.repeat(32), stamp = '2026-12-06T00:00:00.000Z';
const input = { sourceId: 'source-test', groupId: groupA, name: '原群', membershipBasis: 'existing_site_accounts' as const, actorRef: 'offline:test' };
function source() {
  const db = openDatabase(':memory:');
  db.exec(`INSERT INTO users VALUES('admin','invalid-admin','管理者','before');
    INSERT INTO users VALUES('member','invalid-member','成員','before');
    INSERT INTO users VALUES('closed','invalid-closed','已註銷','before');
    INSERT INTO user_admin_roles VALUES('admin',1,7,'before');
    INSERT INTO privacy_requests VALUES('closed-request','closed','completed','before','before','');
    INSERT INTO events(id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at)
      VALUES('event-a','admin','活動','聚會','地點','2026-12-10T00:00:00+00:00','2026-12-09T00:00:00+00:00',10,'','before');
    INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party-a','event-a','member','together','before');
    INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,payer_kind,status,created_at,updated_at)
      VALUES('attendee-a','event-a','member','member','party-a','成員','self','confirmed','before','before');
    INSERT INTO music_entries VALUES('entry-a','同名詞條','main');
    INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('profile-a','member',2,'before');
    INSERT INTO music_selections VALUES('profile-a','entry-a',4,0);
    INSERT INTO music_profile_contacts VALUES('profile-a','12345678','self_reported',2,'before');
    INSERT INTO music_profile_audit(profile_id,revision,actor_id,before_json,after_json,created_at)
      VALUES('profile-a',2,'member','null','{"id":"profile-a"}','before');
    INSERT INTO request_results VALUES('member','saved','opaque','{"id":"profile-a"}',200,'before');
    INSERT INTO music_profile_receipts VALUES('member','saved','profile-a');
    INSERT INTO request_results VALUES('member','unknown','opaque-other','{"ok":true}',200,'before');
    INSERT INTO finance_entries(id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at)
      VALUES('finance-a','event-a','income','{"cents":12345}','before','admin','管理者','before');
    INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,status,created_at,sent_at)
      VALUES('event-a','notice','once','qq-target','{}','sent','before','before');
    INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,status,created_at,simulated_at)
      VALUES('event-a','simulation','once','qq-target','{}','skipped','before','before');
    INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,'before');`);
  return db;
}
function migrated() { const db = source(); migrateGroupIsolation(db, input, new Date(stamp)); return db; }
describe('offline group isolation migration', () => {
  it('preserves exact original rowids including zero keys and deleted gaps across every owned table', () => {
    const db=source();
    try {
      db.prepare("INSERT INTO event_roles(rowid,id,event_id,user_id,permissions_json,created_at) VALUES(19,'role-gap','event-a','member','[\"schedule\"]','before')").run();
      db.prepare("INSERT INTO event_access(rowid,event_id,user_id,created_at) VALUES(37,'event-a','member','before')").run();
      db.prepare("INSERT INTO event_access(rowid,event_id,user_id,created_at) VALUES(9223372036854775806,'event-a','admin','before')").run();
      const original=new Map(groupOwnedTables.map(table=>{
        const columns=(db.prepare('PRAGMA table_info("'+table+'")').all() as {name:string}[]).map(row=>'"'+row.name+'"').join(',');
        const sql='SELECT rowid AS __original_rowid,'+columns+' FROM "'+table+'"';
        return [table,{sql,rows:db.prepare(sql+' ORDER BY rowid').safeIntegers(true).all()}] as const;
      }));
      expect(db.prepare('SELECT rowid AS original_rowid FROM bot_settings_history').get()).toEqual({original_rowid:0});
      migrateGroupIsolation(db,input,new Date(stamp));
      for(const [table,{sql,rows}] of original)expect(db.prepare(sql+' WHERE group_id=? ORDER BY rowid').safeIntegers(true).all(groupA),table).toEqual(rows);
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
  it('maps only proven registration, arrangement, consent and lifecycle receipts without rewriting source bytes', () => {
    const db = source(), digest = 'a'.repeat(64), result = JSON.stringify({ id:'event-a', revision:1, removed:false });
    try {
      const signatures = [
        ['signup', 'activity-registration:event-a::signup:' + digest],
        ['registration', 'activity-registration:event-a:attendee-a:edit:' + digest],
        ['arrangement', 'activity-management:arrangement:event-a:' + digest],
        ['consent', 'activity-management:consent:event-a:attendee-a:' + digest],
        ['lifecycle', 'activity-lifecycle:event-a:pause:' + digest],
        ['missing-person', 'activity-management:consent:event-a:missing:' + digest],
        ['bad-action', 'activity-lifecycle:event-a:approve:' + digest],
        ['bad-encoding', 'activity-management:consent:%ZZ:attendee-a:' + digest],
        ['bad-digest', 'activity-management:arrangement:event-a:not-a-digest'],
        ['wrong-event', 'activity-registration:missing:attendee-a:edit:' + digest],
      ];
      for (const [key, signature] of signatures) db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('member', key, signature, result, stamp);
      const original = db.prepare('SELECT * FROM request_results ORDER BY request_key').all();
      migrateGroupIsolation(db, input, new Date(stamp));
      expect(db.prepare('SELECT * FROM request_results ORDER BY request_key').all()).toEqual(original);
      expect(db.prepare('SELECT request_key,operation,person_id,action FROM group_activity_operations ORDER BY request_key').all()).toEqual([
        { request_key:'arrangement', operation:'arrangement', person_id:null, action:null },
        { request_key:'consent', operation:'consent', person_id:'attendee-a', action:'respond' },
        { request_key:'lifecycle', operation:'lifecycle', person_id:null, action:'pause' },
        { request_key:'registration', operation:'registration', person_id:'attendee-a', action:'edit' },
        { request_key:'signup', operation:'registration', person_id:null, action:'signup' },
      ]);
      for (const key of ['missing-person','bad-action','bad-encoding','bad-digest','wrong-event']) {
        expect(db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE request_key=?').get(key)).toEqual({ scope_kind:'unresolved', group_id:null });
        expect(db.prepare('SELECT 1 FROM group_request_results WHERE request_key=?').get(key)).toBeUndefined();
      }
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
  it('preserves all source projections, amounts, history and delivery states; introduces non-null ownership and keeps old runtimes closed', () => {
    const db = source();
    try {
      const report = migrateGroupIsolation(db, input, new Date(stamp));
      expect(report.migratedTables).toBe(72); expect(report.releaseEligible).toBe(false);
      expect(report.unresolvedReceipts).toBe(1); expect(report.members).toBe(2);
      expect(db.pragma('foreign_key_check')).toEqual([]);
      expect(db.prepare('SELECT id,group_id FROM events').get()).toEqual({ id: 'event-a', group_id: groupA });
      expect(db.prepare('SELECT payload_json FROM finance_entries').get()).toEqual({ payload_json: '{"cents":12345}' });
      expect(db.prepare('SELECT status,sent_at,simulated_at FROM bot_outbox ORDER BY id').all()).toEqual([
        { status: 'sent', sent_at: 'before', simulated_at: null }, { status: 'skipped', sent_at: null, simulated_at: 'before' },
      ]);
      expect(() => assertDatabaseUsable(db)).toThrow('unscoped runtime refused');
      expect(() => db.prepare('UPDATE events SET group_id=? WHERE id=?').run('g_' + 'b'.repeat(32), 'event-a')).toThrow('immutable');
      expect(() => db.prepare('DELETE FROM music_profile_audit').run()).toThrow('append-only');
      expect(() => db.prepare('DELETE FROM group_membership_history').run()).toThrow('append-only');
      expect(() => db.prepare("INSERT INTO events(id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at) VALUES('missing','admin','','','','','',1,'','')").run()).toThrow('NOT NULL');
      expect(() => requireGroupMember(db, groupA, 'closed')).toThrow('沒有存取權限');
      expect(readGroupPolicy(db, requireGroupMember(db, groupA, 'member')).policy.musicAccessRequired).toBe(true);
    } finally { db.close(); }
  });
  it('rolls back all schema and data on a late migration failure', () => {
    const db = source();
    try {
      // The marker write is last, after tables, history, receipts and checks are complete.
      db.exec('CREATE TRIGGER break_group_migration BEFORE UPDATE ON rebuild_schema BEGIN SELECT RAISE(ABORT,\'forced failure\'); END');
      const original = db.serialize();
      expect(() => migrateGroupIsolation(db, input)).toThrow();
      expect(db.serialize()).toEqual(original);
      expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({ version: 20 });
      expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name='groups'").get()).toBeUndefined();
    } finally { db.close(); }
  });
  it('rejects unknown tables and invalid source relations before mutating storage', () => {
    const db = source();
    try {
      db.exec('CREATE TABLE unknown_business(id TEXT)'); const before = db.serialize();
      expect(() => migrateGroupIsolation(db, input)).toThrow('Unclassified'); expect(db.serialize()).toEqual(before);
      db.exec('DROP TABLE unknown_business'); db.pragma('foreign_keys = OFF');
      db.prepare("UPDATE music_selections SET entry_id='missing'").run(); const invalid = db.serialize();
      expect(() => migrateGroupIsolation(db, input)).toThrow('Source foreign key'); expect(db.serialize()).toEqual(invalid);
    } finally { db.close(); }
  });
});
describe('group authority and relational isolation', () => {
  it('creates an empty group with independent policy and explicit administrators; rejects cross-group child relations', () => {
    const db = migrated();
    try {
      const aBefore = db.prepare('SELECT * FROM groups WHERE id=?').get(groupA);
      const b = provisionGroup(db, { name: '新群', adminUserIds: ['member'] }, 'offline:provision', new Date(stamp));
      expect(db.prepare('SELECT * FROM groups WHERE id=?').get(groupA)).toEqual(aBefore);
      expect(db.prepare('SELECT 1 FROM music_entries WHERE group_id=?').get(b.id)).toBeUndefined();
      expect(readGroupPolicy(db, requireGroupMember(db, b.id, 'member')).policy).toEqual({ admission: 'listed', publicActivities: false, publicMusicCatalog: false, publicAnimeCatalog: false, publicAppearance: false, musicAccessRequired: false, resourceActivityMusicRequired: false, nameRegistrationAllowed: false });
      updateGroupNickname(db, requireGroupMember(db, b.id, 'member'), { nickname: '新群暱稱', revision: 1 });
      expect(db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(groupA, 'member')).toEqual({ nickname: '成員' });
      expect(db.prepare('SELECT nickname FROM users WHERE id=?').get('member')).toEqual({ nickname: '成員' });
      expect(listAccountGroups(db, 'admin').groups.map(group => group.id)).toEqual([groupA]);
      expect(() => requireGroupAdmin(db, b.id, 'admin')).toThrow('沒有存取權限');
      db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,?,?)').run(b.id, 'profile-b', 'member', 1, stamp);
      db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b.id, 'entry-b', '同名詞條', 'main');
      db.prepare('INSERT INTO music_profile_contacts(group_id,profile_id,contact_qq,source,revision,updated_at) VALUES(?,?,?,?,?,?)').run(b.id, 'profile-b', '12345678', 'self_reported', 1, stamp);
      expect(() => db.prepare('INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,?,?,?)').run(b.id, 'profile-b', 'entry-a', 1, 0)).toThrow('FOREIGN KEY');
      expect(() => db.prepare('INSERT INTO activity_playlists(group_id,event_id) VALUES(?,?)').run(b.id, 'event-a')).toThrow('FOREIGN KEY');
      expect(() => db.prepare('INSERT INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?)').run(b.id, 'member', 'saved', 'profile-b')).toThrow('FOREIGN KEY');
      expect(() => db.prepare('INSERT OR REPLACE INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b.id, 'entry-a', '覆蓋', 'main')).toThrow('immutable');
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
  it('invalidates stale/revoked contexts, rejects forged or other-database contexts, and rolls back a conflicting batch', () => {
    const db = migrated(), other = migrated();
    try {
      const admin = requireGroupAdmin(db, groupA, 'admin'), member = requireGroupMember(db, groupA, 'member');
      expect(() => assertGroupContext(db, { ...member } as GroupContext)).toThrow();
      expect(() => assertGroupContext(other, member)).toThrow();
      expect(() => changeGroupMemberships(db, admin, { members: [
        { userId: 'member', role: 'admin', status: 'active', revision: 1 },
        { userId: 'admin', role: 'member', status: 'active', revision: 9 },
      ] })).toThrow('已變更');
      expect(requireGroupMember(db, groupA, 'member').role).toBe('member');
      changeGroupMemberships(db, admin, { members: [{ userId: 'member', role: 'member', status: 'suspended', revision: 1 }] });
      expect(() => assertGroupContext(db, member)).toThrow('沒有存取權限');
      expect(() => readGroupRequestResult(db, member, 'saved')).toThrow();
    } finally { db.close(); other.close(); }
  });
  it('keeps request results in their proven group and refuses unrelated bot/service grants', () => {
    const db = migrated();
    try {
      const member = requireGroupMember(db, groupA, 'member');
      const b = provisionGroup(db, { name: '新群', adminUserIds: ['member'] }, 'offline:test');
      expect(readGroupRequestResult(db, member, 'saved')?.signature).toBe('opaque');
      expect(readGroupRequestResult(db, requireGroupMember(db, b.id, 'member'), 'saved')).toBeUndefined();
      expect(readGroupRequestResult(db, member, 'unknown')).toBeUndefined();
      db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app','platform-a',NULL,'active',1,?)").run(groupA, stamp);
      expect(requireBotGroup(db, 'app', 'platform-a').groupId).toBe(groupA);
      expect(() => requireBotGroup(db, 'other-app', 'platform-a')).toThrow();
      expect(() => requireBotGroup(db, 'app', 'unbound')).toThrow();
      const credential = 'private-unit-test-key';
      const credentialHash = createHash('sha256').update(credential).digest('hex');
      db.prepare("INSERT INTO group_service_grants VALUES(?,?,'partner_read',1,1,?)").run(credentialHash, groupA, stamp);
      expect(requireGroupService(db, groupA, credential, 'partner_read').groupId).toBe(groupA);
      expect(() => requireGroupService(db, b.id, credential, 'partner_read')).toThrow();
      expect(() => requireGroupService(db, groupA, credential, 'group_name')).toThrow();
    } finally { db.close(); }
  });
  it('cannot revive an old authority through a decreasing revision or replacement', () => {
    const db = migrated();
    try {
      const context = requireGroupMember(db, groupA, 'member');
      changeGroupMemberships(db, requireGroupAdmin(db, groupA, 'admin'), { members: [
        { userId: 'member', role: 'member', status: 'suspended', revision: 1 },
      ] });
      expect(() => db.prepare("UPDATE group_memberships SET status='active',revision=1 WHERE group_id=? AND user_id='member'").run(groupA)).toThrow('revision');
      expect(() => db.prepare("INSERT OR REPLACE INTO group_memberships VALUES(?,'member','member','active',1,'replacement','now','now')").run(groupA)).toThrow('replacement');
      changeGroupMemberships(db, requireGroupAdmin(db, groupA, 'admin'), { members: [
        { userId: 'member', role: 'member', status: 'active', revision: 2 },
      ] });
      expect(() => assertGroupContext(db, context)).toThrow('已變更');
      expect(() => db.prepare('UPDATE group_request_results SET group_id=? WHERE request_key=?').run('g_' + 'b'.repeat(32), 'saved')).toThrow('immutable');
    } finally { db.close(); }
  });
});

describe('candidate copy tool', () => {
  it('retains a nonempty completed source journal byte-for-byte and verifies its receipts and markers after migration',async()=>{
    const directory=realpathSync(mkdtempSync(join(tmpdir(),'qgroup-groups-ledger-'))),db=source();try{
      const entry={version:1 as const,kind:'music' as const,userId:'member',profileId:'profile-a',requestId:randomUUID(),createdAt:stamp,secretHash:'a'.repeat(64),signature:'b'.repeat(64)},raw=Buffer.from(JSON.stringify(entry)+'\n');
      createPrivacy(db,{read:()=>[entry],append(){throw Error('Read-only unit ledger');}});
      const snapshot=join(directory,'source.sqlite3'),mapping=join(directory,'mapping.json'),destination=join(directory,'candidate');await db.backup(snapshot);writeFileSync(erasureJournalPath(snapshot),raw,{mode:0o600});writeFileSync(mapping,JSON.stringify(input));const before=readFileSync(snapshot);
      expect(await createGroupMigrationCandidate(snapshot,destination,mapping)).toMatchObject({schema:21,releaseEligible:false});const candidate=new Database(join(destination,'candidate.sqlite3'));
      try{expect(readVerifiedGroupErasureJournal(candidate,groupErasureJournal(candidate))).toEqual(decodeErasureJournal(raw.toString()));expect(candidate.prepare('SELECT erased_at FROM music_profiles WHERE id=?').get('profile-a')).toEqual({erased_at:stamp});expect(candidate.pragma('foreign_key_check')).toEqual([]);}finally{candidate.close();}
      expect(readFileSync(erasureJournalPath(join(destination,'candidate.sqlite3')))).toEqual(raw);expect(readFileSync(snapshot)).toEqual(before);expect(readFileSync(erasureJournalPath(snapshot))).toEqual(raw);expect(existsSync(join(destination,'.incomplete'))).toBe(false);
    }finally{db.close();rmSync(directory,{recursive:true,force:true});}
  });
  it.each(['missing','pending','signature','partial'])('rejects %s source deletion evidence before creating a candidate',async kind=>{
    const directory=realpathSync(mkdtempSync(join(tmpdir(),'qgroup-groups-ledger-reject-'))),db=source();try{
      const entry={version:1 as const,kind:'music' as const,userId:'member',profileId:'profile-a',requestId:randomUUID(),createdAt:stamp,secretHash:'a'.repeat(64),signature:'b'.repeat(64)};
      if(kind!=='pending')createPrivacy(db,{read:()=>[entry],append(){throw Error('Read-only unit ledger');}});
      const snapshot=join(directory,'source.sqlite3'),mapping=join(directory,'mapping.json'),destination=join(directory,'candidate');await db.backup(snapshot);writeFileSync(mapping,JSON.stringify(input));
      if(kind!=='missing')writeFileSync(erasureJournalPath(snapshot),kind==='partial'?'{':JSON.stringify({...entry,signature:kind==='signature'?'c'.repeat(64):entry.signature})+'\n');
      await expect(createGroupMigrationCandidate(snapshot,destination,mapping)).rejects.toThrow();expect(existsSync(destination)).toBe(false);
    }finally{db.close();rmSync(directory,{recursive:true,force:true});}
  });
  it('leaves its source byte-identical, creates a private candidate and refuses overwrite', async () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'qgroup-groups-copy-'))), db = source();
    try {
      const snapshot = join(directory, 'source.sqlite3'), mapping = join(directory, 'mapping.json'), destination = join(directory, 'candidate');
      await db.backup(snapshot); writeFileSync(mapping, JSON.stringify(input));
      const before = readFileSync(snapshot);
      expect(await createGroupMigrationCandidate(snapshot, destination, mapping)).toEqual({ schema: 21, migratedTables: 72, releaseEligible: false });
      expect(readFileSync(snapshot)).toEqual(before);
      await expect(createGroupMigrationCandidate(snapshot, destination, mapping)).rejects.toThrow('new destination');
    } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
  });
  it('refuses sources containing usable session or real pending delivery data', async () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'qgroup-groups-unsafe-'))), db = source();
    try {
      db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run('live-session', 'member', stamp);
      const snapshot = join(directory, 'source.sqlite3'), mapping = join(directory, 'mapping.json');
      await db.backup(snapshot); writeFileSync(mapping, JSON.stringify(input));
      await expect(createGroupMigrationCandidate(snapshot, join(directory, 'candidate'), mapping)).rejects.toThrow('active authorization');
      db.prepare('DELETE FROM browser_sessions').run();
      db.prepare("INSERT INTO bot_outbox(event_id,kind,dedupe_key,target,payload_json,status,created_at) VALUES('event-a','pending-test','once','qq-target','{}','pending','before')").run();
      const pending = join(directory, 'pending.sqlite3'); await db.backup(pending);
      await expect(createGroupMigrationCandidate(pending, join(directory, 'pending-candidate'), mapping)).rejects.toThrow('real pending');
    } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
  });
});
