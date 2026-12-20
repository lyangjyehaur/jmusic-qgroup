import { createHash, randomBytes } from 'node:crypto';
import {originalBackupTemplate} from './group-original-backup-template';
import { z } from 'zod';
import { assertDatabaseUsable, type DB } from './index';
import { GroupId, GroupPolicy, StoredOnboarding } from '@qgroup/contracts';
import { groupSchema, groupDeliveryGuards, groupActivityAuthoritySchema, groupAppendOnlyTables, groupMusicShoutsErasureTrigger, groupMusicCatalogGuards,groupMusicErasureGuards,groupAppearanceGuards, GROUP_SCHEMA_VERSION } from './group-schema';
import { globalTables, groupOwnedTables } from './group-tables';
import {assertPanelBlacklistSchema,panelBlacklistSchemaSQL} from './schema-v20';
import {assertBlockedVisitsSchema,blockedVisitsSchemaSQL} from './schema-v21';
import {legacyReceiptDigest} from './legacy-request-source';
import {retainOriginalMusicClaimAuthorities} from './group-original-claims';
import {retainOriginalLogins} from './group-original-login';
import {originalPrivacyIdentityDigest,type OriginalPrivacyIdentity} from './group-original-privacy-source';
import {retainMigratedOriginalErasureReceipts} from './group-original-erasure-receipt-source';
import {originalOutboxIdentitySQL,originalOutboxSourceTrigger,originalOutboxAppendOnlyTables} from './group-original-outbox-schema';

export const GroupMigrationInput = z.object({
  sourceId: z.string().min(1).max(128), groupId: GroupId,
  name: z.string().trim().min(1).max(80),
  membershipBasis: z.literal('existing_site_accounts'),
  actorRef: z.string().min(1).max(256),
}).strict();
type SchemaRow = { name: string; sql: string; type: string; tbl_name: string };
type Column = { name: string; type: string; pk: number };
type FK = { id: number; seq: number; table: string; from: string; to: string; on_update: string; on_delete: string };
type Index = { name: string; unique: number; origin: string };
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const owned = new Set<string>(groupOwnedTables);
const ident = (value: string) => '"' + value.replaceAll('"', '""') + '"';

/** Split frozen DDL definitions, preserving commas inside CHECKs and quoted literals. */
function definitions(sql: string) {
  const body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')'));
  const parts: string[] = []; let depth = 0, quote = '', start = 0;
  for (let index = 0; index < body.length; index++) {
    const char = body[index]!;
    if (quote) {
      if (char === quote) { if (body[index + 1] === quote) index++; else quote = ''; }
    } else if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '[') quote = ']';
    else if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && depth === 0) { parts.push(body.slice(start, index).trim()); start = index + 1; }
  }
  if (quote || depth !== 0) throw Error('Unsupported source table definition');
  parts.push(body.slice(start).trim()); return parts;
}
function columns(db: DB, table: string) { return db.prepare('PRAGMA table_info(' + ident(table) + ')').all() as Column[]; }
function projectionDigest(db: DB, table: string, names: string[], includeRowid=false) {
  const hash = createHash('sha256');
  const statement=db.prepare('SELECT ' + (includeRowid?'rowid AS __original_rowid,':'') + names.map(ident).join(',') + ' FROM ' + ident(table) + ' ORDER BY rowid');
  if(includeRowid)statement.safeIntegers(true);
  for (const row of statement.iterate())
    hash.update(JSON.stringify(row,(_key,value)=>typeof value==='bigint'?{$sqliteInteger:value.toString()}:value) + '\n');
  return hash.digest('hex');
}
function rebuildTable(db: DB, table: SchemaRow, groupId: string) {
  const cols = columns(db, table.name), names = cols.map(column => column.name);
  if (names.includes('group_id')) throw Error('Source table already contains group ownership');
  const pk = cols.filter(column => column.pk).sort((a, b) => a.pk - b.pk).map(column => column.name);
  const stablePK = pk.length === 1 && ['id', 'seq'].includes(pk[0]!) && !['bot_settings', 'site_settings', 'wallpaper_config'].includes(table.name);
  const defs = definitions(table.sql).filter(def => !/^(?:PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY)\s*\(/i.test(def)).map(def => {
    if (/^CHECK\s*\(/i.test(def)) return def;
    const stripped = def.replace(/\s+REFERENCES\s+(?:"[^"]+"|[a-z_]+)\s*\([^)]*\)(?:\s+ON\s+(?:DELETE|UPDATE)\s+(?:CASCADE|RESTRICT|NO\s+ACTION|SET\s+(?:NULL|DEFAULT)))*/gi, '')
      .replace(/\s+UNIQUE\b/gi, '');
    return stablePK ? stripped : stripped.replace(/\s+PRIMARY\s+KEY(?:\s+AUTOINCREMENT)?/gi, '');
  });
  defs.unshift('group_id TEXT NOT NULL REFERENCES groups(id)');
  if (!stablePK) defs.push('PRIMARY KEY(group_id' + (pk.length ? ',' + pk.map(ident).join(',') : '') + ')');
  else defs.push('UNIQUE(group_id,' + pk.map(ident).join(',') + ')');
  for (const index of db.prepare('PRAGMA index_list(' + ident(table.name) + ')').all() as Index[]) {
    if (!index.unique || index.origin === 'pk') continue;
    const row = db.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(index.name) as { sql: string | null };
    // Partial indexes are rebuilt independently with their original predicate.
    if (row.sql) continue;
    const indexed = (db.prepare('PRAGMA index_info(' + ident(index.name) + ')').all() as { name: string }[]).map(column => column.name);
    defs.push('UNIQUE(group_id,' + indexed.map(ident).join(',') + ')');
    if (indexed.length === 1 && ['id', 'token', 'invitation_token', 'invite_token'].includes(indexed[0]!))
      defs.push('UNIQUE(' + indexed.map(ident).join(',') + ')');
  }
  const foreignKeys = db.prepare('PRAGMA foreign_key_list(' + ident(table.name) + ')').all() as FK[];
  for (const id of new Set(foreignKeys.map(fk => fk.id))) {
    const fks = foreignKeys.filter(fk => fk.id === id).sort((a, b) => a.seq - b.seq), first = fks[0]!;
    const target = table.name === 'music_profile_receipts' && first.table === 'request_results' ? 'group_request_results' : first.table;
    const group = owned.has(target) || target === 'group_request_results' ? ['group_id'] : [];
    defs.push('FOREIGN KEY(' + [...group, ...fks.map(fk => fk.from)].map(ident).join(',') + ') REFERENCES ' + ident(target) +
      '(' + [...group, ...fks.map(fk => fk.to)].map(ident).join(',') + ') ON UPDATE ' + first.on_update + ' ON DELETE ' + first.on_delete);
  }
  const next = table.name + '_group_migration';
  db.exec('CREATE TABLE ' + ident(next) + '(' + defs.join(',') + ')');
  // Replacing an INTEGER primary key with a composite group key removes its
  // rowid alias. Preserve zero values and holes instead of allocating new IDs.
  db.prepare('INSERT INTO ' + ident(next) + '(rowid,' + [...names, 'group_id'].map(ident).join(',') + ') SELECT rowid,' +
    names.map(ident).join(',') + ',? FROM ' + ident(table.name)).run(groupId);
  db.exec('DROP TABLE ' + ident(table.name));
  db.exec('ALTER TABLE ' + ident(next) + ' RENAME TO ' + ident(table.name));
}

/** Explicit offline isolation from reviewed single-group schema 19/20/21.
 * Existing unscoped runtimes never migrate an isolation candidate in place. */
export function migrateGroupIsolation(db: DB, rawInput: z.input<typeof GroupMigrationInput>, now = new Date()) {
  const input = GroupMigrationInput.parse(rawInput), stamp = now.toISOString();
  if (db.inTransaction) throw Error('Group migration requires its own offline transaction');
  const version = db.prepare('SELECT version FROM rebuild_schema').get() as { version: number } | undefined;
  if (!version || ![19,20,21].includes(version.version) || db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get()) throw Error('Group migration requires reviewed single-group schema 19, 20 or 21');
  const schema = db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY type,name").all() as SchemaRow[];
  const tables = schema.filter(row => row.type === 'table');
  const hasBlacklist=tables.some(table=>table.name==='panel_blacklist');
  if(version.version>=20||hasBlacklist)assertPanelBlacklistSchema(db);
  const hasBlockedVisits=tables.some(table=>table.name==='panel_blocked_visits');
  if(version.version===21||hasBlockedVisits||schema.some(row=>row.name.startsWith('panel_blocked_visits')))assertBlockedVisitsSchema(db);
  const classified = new Set<string>([...globalTables.filter(table=>(version.version>=20||hasBlacklist||!table.startsWith('panel_blacklist'))&&(version.version===21||hasBlockedVisits||table!=='panel_blocked_visits')), ...groupOwnedTables]);
  if (tables.some(table => !classified.has(table.name)) || classified.size !== tables.length)
    throw Error('Unclassified or missing source table; migration refused');
  assertDatabaseUsable(db);
  if ((db.pragma('foreign_key_check') as unknown[]).length) throw Error('Source foreign key check failed');
  if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw Error('Source integrity check failed');
  const before = tables.map(table => {
    const names = columns(db, table.name).map(column => column.name);
    return { table: table.name, columns: names, rows: (db.prepare('SELECT count(*) AS n FROM ' + ident(table.name)).get() as { n: number }).n,
      digest: projectionDigest(db, table.name, names) };
  });
  const rowidDigests=new Map(before.map(table=>[table.table,projectionDigest(db,table.table,table.columns,true)]));
  const originalImage=db.serialize(),sourceDigest = digest(originalImage);
  const originalBackupSource=originalBackupTemplate(originalImage,sourceDigest);
  // sqlite_sequence has no INTEGER affinity: binding a JS number changes an
  // integer to REAL and can round large historical counters. Keep the exact storage value.
  const sequences = db.prepare('SELECT name,seq FROM sqlite_sequence').safeIntegers(true).all() as { name: string; seq: bigint | number | string | null }[];
  const foreignKeysEnabled = db.pragma('foreign_keys', { simple: true });
  const legacyAlter = db.pragma('legacy_alter_table', { simple: true });
  db.pragma('foreign_keys = OFF'); db.pragma('legacy_alter_table = ON');
  try {
    return db.transaction(() => {
      // Remove triggers only inside the transaction so copying never fires erasure or notification effects.
      for (const trigger of schema.filter(row => row.type === 'trigger')) db.exec('DROP TRIGGER ' + ident(trigger.name));
      // A historical schema 19 source gets only the additive restriction tables.
      // Its original marker is retained until the final isolation update.
      if(!hasBlacklist)db.exec(panelBlacklistSchemaSQL);
      if(!hasBlockedVisits)db.exec(blockedVisitsSchemaSQL);
      db.exec(groupSchema);
      db.prepare('INSERT INTO group_operation_security VALUES(1,?)').run(randomBytes(32).toString('hex'));
      db.prepare("INSERT INTO groups VALUES(?,?,'active',1,?,?)").run(input.groupId, input.name, stamp, stamp);
      db.prepare('INSERT INTO group_history VALUES(?,1,?,NULL,?,?)').run(input.groupId, input.actorRef,
        JSON.stringify({ name: input.name, status: 'active', revision: 1 }), stamp);
      for (const table of tables.filter(table => owned.has(table.name))) rebuildTable(db, table, input.groupId);
      db.prepare("INSERT INTO group_music_claim_attempts SELECT ?,bucket,created FROM music_claim_attempts WHERE bucket LIKE 'qq:%'").run(input.groupId);
      // Original progress is an account audit projection, explicitly assigned
      // once to this source group. Runtime never consults unscoped audit rows.
      for(const row of db.prepare("SELECT id,user_id,details_json,created_at FROM account_audit WHERE action='music_onboarding' AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=account_audit.user_id) ORDER BY id").all() as {id:number;user_id:string;details_json:string;created_at:string}[]){
        const state=StoredOnboarding.parse(JSON.parse(row.details_json));
        db.prepare('INSERT INTO group_onboarding_progress VALUES(?,?,?,?,?,?,?,?,?)').run(input.groupId,row.user_id,row.id,state.profileId,state.musicEpoch,row.details_json,row.created_at,input.sourceId,row.id);
      }
      db.exec('CREATE UNIQUE INDEX attendees_group_event_identity ON attendees(group_id,event_id,id)');
      db.exec('CREATE UNIQUE INDEX group_playlist_song_event ON activity_songs(group_id,event_id,id)');
      db.exec(groupActivityAuthoritySchema);
      db.exec(groupDeliveryGuards);
      // Carry the original administrative status and pacing into its own namespace.
      // A deployment ID is status data here; it never creates a verified bot binding.
      db.prepare(`INSERT INTO group_bot_runtime(group_id,last_attempt_at,applied_revision,checked_at,deployment_group)
       SELECT ?,last_attempt_at,applied_revision,checked_at,deployment_group FROM bot_runtime WHERE id=1`).run(input.groupId);
      db.prepare(`INSERT INTO group_bot_observations
       SELECT ?,group_id,first_seen,last_seen,last_event,membership FROM bot_groups ORDER BY rowid`).run(input.groupId);
      db.prepare(`INSERT INTO group_bot_ignore_history(id,group_id,platform_group_id,reason,created_at)
       SELECT id,?,group_id,reason,created_at FROM bot_group_ignores ORDER BY id`).run(input.groupId);
      const botConfig = db.prepare('SELECT config_json FROM bot_settings WHERE group_id=? AND id=1').get(input.groupId) as { config_json: string };
      const interval = JSON.parse(botConfig.config_json).min_interval_seconds ?? 0;
      if (!Number.isInteger(interval) || interval < 0 || interval > 3600) throw Error('Invalid platform pacing source');
      db.prepare('INSERT INTO bot_platform_pacing VALUES(1,?)').run(interval);
      for (const index of schema.filter(row => row.type === 'index' && owned.has(row.tbl_name))) {
        const sql = index.sql.replace(/(\bON\s+(?:"[^"]+"|[a-z_]+)\s*\()/i, '$1group_id,'); db.exec(sql);
      }
      for (const trigger of schema.filter(row => row.type === 'trigger')) {
        const sql = trigger.name === 'music_creation_insert'
          ? trigger.sql.replace('INSERT INTO music_profile_creation VALUES(NEW.id,NEW.updated_at)',
            'INSERT INTO music_profile_creation(profile_id,created_at,group_id) VALUES(NEW.id,NEW.updated_at,NEW.group_id)')
          : trigger.name === 'music_shouts_erasure' ? groupMusicShoutsErasureTrigger : trigger.sql;
        db.exec(sql);
      }
      db.exec(groupMusicCatalogGuards);
      db.exec(groupMusicErasureGuards);
      db.exec(groupAppearanceGuards);
      for (const table of groupOwnedTables) db.exec('CREATE TRIGGER ' + ident(table + '_group_immutable') + ' BEFORE UPDATE OF group_id ON ' + ident(table) +
        " WHEN NEW.group_id IS NOT OLD.group_id BEGIN SELECT RAISE(ABORT,'Group ownership is immutable'); END");
      for (const table of groupOwnedTables) {
        const pk = columns(db, table).filter(column => column.pk);
        if (pk.length !== 1 || !['id', 'seq'].includes(pk[0]!.name)) continue;
        const key = ident(pk[0]!.name);
        db.prepare('INSERT INTO group_resource_ownership SELECT ?,CAST('+key+' AS TEXT),group_id FROM '+ident(table)).run(table);
        db.exec('CREATE TRIGGER ' + ident(table + '_group_replacement_guard') + ' BEFORE INSERT ON ' + ident(table) +
          ' WHEN EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name=\''+table+'\' AND resource_id=CAST(NEW.'+key+' AS TEXT) AND group_id IS NOT NEW.group_id)' +
          " BEGIN SELECT RAISE(ABORT,'Group ownership is immutable'); END");
        db.exec('CREATE TRIGGER '+ident(table+'_root_identity_guard')+' BEFORE UPDATE OF '+key+' ON '+ident(table)+
          ' WHEN NEW.'+key+' IS NOT OLD.'+key+" BEGIN SELECT RAISE(ABORT,'Resource identity is immutable'); END");
        db.exec('CREATE TRIGGER '+ident(table+'_root_ownership_insert')+' AFTER INSERT ON '+ident(table)+
          ' BEGIN INSERT INTO group_resource_ownership SELECT \''+table+'\',CAST(NEW.'+key+' AS TEXT),NEW.group_id'+
          ' WHERE NOT EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name=\''+table+'\' AND resource_id=CAST(NEW.'+key+' AS TEXT)); END');
      }
      for (const table of groupAppendOnlyTables) for (const action of ['UPDATE', 'DELETE']) db.exec('CREATE TRIGGER ' + ident(table + '_no_' + action.toLowerCase()) +
        ' BEFORE ' + action + ' ON ' + ident(table) + " BEGIN SELECT RAISE(ABORT,'Group history is append-only'); END");
      for (const sequence of sequences.filter(sequence => owned.has(sequence.name))) {
        db.prepare('UPDATE sqlite_sequence SET seq=? WHERE name=?').run(sequence.seq, sequence.name);
      }
      // An empty INSERT SELECT can create a zero counter while rebuilding an
      // unused AUTOINCREMENT table. Preserve absence as well as existing values.
      const originalSequenceNames=new Set(sequences.map(sequence=>sequence.name));
      for(const table of groupOwnedTables)if(!originalSequenceNames.has(table))
        db.prepare('DELETE FROM sqlite_sequence WHERE name=?').run(table);
      const nameRegistration = db.prepare('SELECT allow_name_registration FROM site_settings WHERE group_id=? AND id=1').get(input.groupId) as { allow_name_registration: number };
      const musicGate = db.prepare("SELECT after_value FROM admin_audit WHERE group_id=? AND action='music_access_required' ORDER BY id DESC LIMIT 1").get(input.groupId) as { after_value: number } | undefined;
      const policy = GroupPolicy.parse({ admission: 'self_join', publicActivities: true, publicMusicCatalog: true, publicAnimeCatalog: true,publicAppearance:true,
        nameRegistrationAllowed: !!nameRegistration.allow_name_registration, musicAccessRequired: musicGate?.after_value === 1 });
      db.prepare('INSERT INTO group_settings VALUES(?,1,?,?)').run(input.groupId, JSON.stringify(policy), stamp);
      db.prepare('INSERT INTO group_settings_history VALUES(?,1,?,?,?)').run(input.groupId, JSON.stringify(policy), input.actorRef, stamp);
      const members = db.prepare('SELECT u.id,u.nickname,COALESCE(a.is_admin,0) AS is_admin FROM users u LEFT JOIN user_admin_roles a ON a.user_id=u.id WHERE NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').all() as { id: string; nickname: string; is_admin: number }[];
      for (const member of members) {
        const role = member.is_admin ? 'admin' : 'member';
        db.prepare("INSERT INTO group_memberships VALUES(?,?,?,'active',1,?,?,?)").run(input.groupId, member.id, role, 'migration:' + input.sourceId, stamp, stamp);
        db.prepare('INSERT INTO group_member_profiles VALUES(?,?,?,1,?)').run(input.groupId, member.id, member.nickname, stamp);
        db.prepare('INSERT INTO group_member_profile_history VALUES(?,?,1,?,NULL,?,?)').run(input.groupId,member.id,input.actorRef,JSON.stringify({nickname:member.nickname,revision:1}),stamp);
        db.prepare('INSERT INTO group_membership_history(group_id,user_id,revision,actor_ref,before_json,after_json,created_at) VALUES(?,?,1,?,NULL,?,?)')
          .run(input.groupId, member.id, input.actorRef, JSON.stringify({ role, status: 'active', revision: 1 }), stamp);
      }
      // Receipt signatures are opaque. Only a verified relational link proves a group receipt.
      db.prepare(`INSERT INTO group_request_result_scopes SELECT r.user_id,r.request_key,
        CASE WHEN p.profile_id IS NULL THEN 'unresolved' ELSE 'group' END,
        CASE WHEN p.profile_id IS NULL THEN NULL ELSE ? END
        FROM request_results r LEFT JOIN music_profile_receipts p ON p.user_id=r.user_id AND p.request_key=r.request_key`).run(input.groupId);
      db.prepare(`INSERT INTO group_request_results SELECT s.group_id,r.user_id,r.request_key,r.signature,r.response_json,r.response_status,r.created_at
        FROM request_results r JOIN group_request_result_scopes s ON s.user_id=r.user_id AND s.request_key=r.request_key WHERE s.scope_kind='group'`).run();
      // Typed authoring receipts contain a resource identity; opaque signatures from
      // other protocols remain unresolved. Preserve the source receipt byte-for-byte.
      const activityResult = z.object({ id: z.string().min(1).max(80), revision: z.number().int().nonnegative(), removed: z.boolean() }).strict();
      const authoring = db.prepare(`SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results
        WHERE signature LIKE 'activity-draft:%' OR signature LIKE 'activity-create-intent:%'`).all() as
        { user_id: string; request_key: string; signature: string; response_json: string; response_status: number; created_at: string }[];
      for (const receipt of authoring) {
        if (!/^(activity-draft|activity-create-intent):[a-f0-9]{64}$/.test(receipt.signature)) continue;
        let parsed: ReturnType<typeof activityResult.safeParse>; try { parsed = activityResult.safeParse(JSON.parse(receipt.response_json)); } catch { continue; }
        if (receipt.response_status !== 200 || !parsed.success || !db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId, parsed.data.id)) continue;
        const operation = receipt.signature.startsWith('activity-create-intent:') ? 'create' : 'legacy_draft';
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'")
          .run(input.groupId, receipt.user_id, receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId, receipt.user_id, receipt.request_key,
          receipt.signature, receipt.response_json, receipt.response_status, receipt.created_at);
        db.prepare('INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation) VALUES(?,?,?,?,?)').run(input.groupId, receipt.user_id, receipt.request_key, parsed.data.id, operation);
        if (operation === 'create' && /^[a-f0-9]{64}$/.test(receipt.request_key)) {
          const alias = 'intent:activity:' + createHash('sha256').update(input.groupId + ':' + receipt.request_key).digest('hex');
          db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId, receipt.user_id, alias,
            receipt.signature, receipt.response_json, receipt.response_status, receipt.created_at);
          db.prepare('INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation) VALUES(?,?,?,?,?)').run(input.groupId, receipt.user_id, alias, parsed.data.id, 'create');
        }
      }
      const registrationReceipts = db.prepare("SELECT * FROM request_results WHERE signature LIKE 'activity-registration:%'").all() as
        { user_id:string; request_key:string; signature:string; response_json:string; response_status:number; created_at:string }[];
      for (const receipt of registrationReceipts) {
        const parts = receipt.signature.split(':');
        if (parts.length !== 5 || !/^[a-f0-9]{64}$/.test(parts[4]!) || !['signup','edit','confirm','split','withdraw','approve','reject'].includes(parts[3]!)) continue;
        let result: ReturnType<typeof activityResult.safeParse>, eventId: string, personId: string;
        try { result = activityResult.safeParse(JSON.parse(receipt.response_json)); eventId = decodeURIComponent(parts[1]!); personId = decodeURIComponent(parts[2]!); } catch { continue; }
        if (receipt.response_status !== 200 || !result.success || result.data.id !== eventId || !db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId, eventId)) continue;
        const action = parts[3]!;
        if ((action === 'signup' && personId) || (action !== 'signup' && (!personId || !db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(input.groupId, eventId, personId)))) continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'")
          .run(input.groupId, receipt.user_id, receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId, receipt.user_id, receipt.request_key,
          receipt.signature, receipt.response_json, receipt.response_status, receipt.created_at);
        db.prepare('INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation,person_id,action) VALUES(?,?,?,? ,\'registration\',?,?)')
          .run(input.groupId, receipt.user_id, receipt.request_key, eventId, personId || null, action);
      }
      const managementReceipts = db.prepare("SELECT * FROM request_results WHERE signature LIKE 'activity-management:%' OR signature LIKE 'activity-lifecycle:%'").all() as
        { user_id:string; request_key:string; signature:string; response_json:string; response_status:number; created_at:string }[];
      for (const receipt of managementReceipts) {
        const parts = receipt.signature.split(':');
        let operation: 'arrangement' | 'consent' | 'lifecycle', encodedEvent: string, encodedPerson = '', action: string | null = null;
        if (parts[0] === 'activity-lifecycle' && parts.length === 4
          && ['pause','resume','formation','start','finish','cancel','archive','unarchive','remove'].includes(parts[2]!) && /^[a-f0-9]{64}$/.test(parts[3]!)) {
          operation = 'lifecycle'; encodedEvent = parts[1]!; action = parts[2]!;
        } else if (parts[0] === 'activity-management' && parts[1] === 'arrangement' && parts.length === 4 && /^[a-f0-9]{64}$/.test(parts[3]!)) {
          operation = 'arrangement'; encodedEvent = parts[2]!;
        } else if (parts[0] === 'activity-management' && parts[1] === 'consent' && parts.length === 5 && /^[a-f0-9]{64}$/.test(parts[4]!)) {
          operation = 'consent'; encodedEvent = parts[2]!; encodedPerson = parts[3]!;
          // The old protocol proves a consent response, but its digest does not
          // disclose the decision. Recovery needs current person-management rights.
          action = 'respond';
        } else continue;
        let result: ReturnType<typeof activityResult.safeParse>, eventId: string, personId: string;
        try { result = activityResult.safeParse(JSON.parse(receipt.response_json)); eventId = decodeURIComponent(encodedEvent); personId = decodeURIComponent(encodedPerson); } catch { continue; }
        if (receipt.response_status !== 200 || !result.success || result.data.id !== eventId
          || !db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId, eventId)) continue;
        if (operation === 'consent' && (!personId || !db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(input.groupId, eventId, personId))) continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'")
          .run(input.groupId, receipt.user_id, receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId, receipt.user_id, receipt.request_key,
          receipt.signature, receipt.response_json, receipt.response_status, receipt.created_at);
        db.prepare('INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation,person_id,action) VALUES(?,?,?,?,?,?,?)')
          .run(input.groupId, receipt.user_id, receipt.request_key, eventId, operation, personId || null, action);
      }
      const attendanceResult = z.object({ id:z.string().min(1).max(80), revision:z.number().int().nonnegative() }).strict();
      const attendanceReceipts = db.prepare("SELECT * FROM request_results WHERE signature LIKE 'activity-attendance:%'").all() as
        { user_id:string; request_key:string; signature:string; response_json:string; response_status:number; created_at:string }[];
      for (const receipt of attendanceReceipts) {
        const parts=receipt.signature.split(':');
        if(parts.length!==4||!/^[a-f0-9]{64}$/.test(parts[3]!))continue;
        let result:ReturnType<typeof attendanceResult.safeParse>,eventId:string,personId:string;
        try{result=attendanceResult.safeParse(JSON.parse(receipt.response_json));eventId=decodeURIComponent(parts[1]!);personId=decodeURIComponent(parts[2]!);}catch{continue;}
        if(receipt.response_status!==200||!result.success||result.data.id!==eventId||!db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId,eventId))continue;
        const onsite=personId==='onsite';
        if(!onsite&&(!personId||!db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(input.groupId,eventId,personId)))continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare('INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation,person_id,action) VALUES(?,?,?,?,?,?,?)')
          .run(input.groupId,receipt.user_id,receipt.request_key,eventId,onsite?'onsite':'attendance',onsite?null:personId,onsite?'add':'change');
      }
      const roomResult=z.object({id:z.string().min(1).max(80),revision:z.number().int().nonnegative(),version:z.number().int().nonnegative(),changed:z.boolean()}).strict();
      const roomReceipts=db.prepare("SELECT * FROM request_results WHERE signature LIKE 'rooms:%'").all() as
        {user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}[];
      for(const receipt of roomReceipts){
        const parts=receipt.signature.split(':');if(parts.length!==3||!/^[a-f0-9]{64}$/.test(parts[2]!))continue;
        let result:ReturnType<typeof roomResult.safeParse>,eventId:string;
        try{result=roomResult.safeParse(JSON.parse(receipt.response_json));eventId=decodeURIComponent(parts[1]!);}catch{continue;}
        if(receipt.response_status!==200||!result.success||result.data.id!==eventId||!db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId,eventId))continue;
        if(result.data.version>0&&!db.prepare('SELECT 1 FROM event_room_plans WHERE group_id=? AND event_id=? AND version=?').get(input.groupId,eventId,result.data.version))continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare("INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation) VALUES(?,?,?,?,'rooms')").run(input.groupId,receipt.user_id,receipt.request_key,eventId);
      }
      const delegationResult=z.object({id:z.string().min(1).max(80),revision:z.number().int().nonnegative(),operationId:z.string().regex(/^[a-f0-9]{16}$/)}).strict();
      const delegationReceipts=db.prepare("SELECT * FROM request_results WHERE signature LIKE 'activity-delegation:%'").all() as
        {user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}[];
      for(const receipt of delegationReceipts){
        const parts=receipt.signature.split(':');
        if(parts.length!==5||!['invite','accept','revoke-invitation','revoke-role'].includes(parts[2]!)||!parts.slice(3).every(p=>/^[a-f0-9]{64}$/.test(p)))continue;
        let result:ReturnType<typeof delegationResult.safeParse>,eventId:string;
        try{result=delegationResult.safeParse(JSON.parse(receipt.response_json));eventId=decodeURIComponent(parts[1]!);}catch{continue;}
        if(receipt.response_status!==200||!result.success||result.data.id!==eventId||!db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId,eventId))continue;
        const action=parts[2]!,itemId=result.data.operationId,hashText=(text:string)=>createHash('sha256').update(text).digest('hex');
        let proven=false;
        if(action==='revoke-role'){
          proven=parts[3]===hashText(itemId)&&!!db.prepare(`SELECT 1 FROM event_audit a WHERE a.group_id=? AND a.event_id=? AND a.version=? AND a.actor_id=? AND a.action='cohost_removed'
            AND EXISTS(SELECT 1 FROM json_each(a.before_json,'$.roles') WHERE json_extract(value,'$.id')=?)`).get(input.groupId,eventId,result.data.revision,receipt.user_id,itemId);
        }else{
          const invitation=db.prepare('SELECT token,initiator_id,status,accepted_by FROM management_invitations WHERE group_id=? AND event_id=? AND id=?')
            .get(input.groupId,eventId,itemId) as {token:string;initiator_id:string;status:string;accepted_by:string|null}|undefined;
          if(invitation){
            if(action==='invite')proven=parts[3]===hashText('')&&invitation.initiator_id===receipt.user_id;
            else if(action==='accept')proven=parts[3]===hashText(invitation.token)&&invitation.status==='accepted'&&invitation.accepted_by===receipt.user_id;
            else proven=parts[3]===hashText(itemId)&&invitation.status==='revoked'&&invitation.initiator_id===receipt.user_id;
          }
        }
        if(!proven)continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        // Legacy clients had no group scope. This marker is not a write authority;
        // current resource authorization is required for result lookup.
        db.prepare('INSERT INTO group_activity_authority_operations VALUES(?,?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,eventId,'delegation',action,itemId,hashText('legacy-receipt:'+receipt.signature+':'+receipt.request_key));
      }
      const invitationResult=z.object({id:z.string().min(1).max(80),revision:z.number().int().nonnegative(),attendeeId:z.string().min(1).max(80).nullable()}).strict();
      const invitationReceipts=db.prepare("SELECT * FROM request_results WHERE signature LIKE 'activity-invitation:%'").all() as
        {user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}[];
      for(const receipt of invitationReceipts){
        const parts=receipt.signature.split(':');if(parts.length!==5||!['issue','accept'].includes(parts[2]!)||!parts.slice(3).every(p=>/^[a-f0-9]{64}$/.test(p)))continue;
        let result:ReturnType<typeof invitationResult.safeParse>,eventId:string;
        try{result=invitationResult.safeParse(JSON.parse(receipt.response_json));eventId=decodeURIComponent(parts[1]!);}catch{continue;}
        if(receipt.response_status!==200||!result.success||result.data.id!==eventId||!db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId,eventId))continue;
        const action=parts[2]!,itemId=result.data.attendeeId,hashText=(text:string)=>createHash('sha256').update(text).digest('hex');
        if(action==='issue'&&(itemId!==null||parts[3]!==hashText('')))continue;
        if(action==='accept'&&(!itemId||!db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND id=? AND user_id=? AND manager_id=?').get(input.groupId,eventId,itemId,receipt.user_id,receipt.user_id)))continue;
        // Accepted attendee tokens were removed by the original command. Its
        // exact resource, actor and audit transition prove receipt lookup, never a fresh token acceptance.
        const audit=db.prepare('SELECT before_json FROM event_audit WHERE group_id=? AND event_id=? AND version=? AND actor_id=? AND action=?')
          .get(input.groupId,eventId,result.data.revision,receipt.user_id,action==='issue'?'invite':'invitation_accepted') as {before_json:string}|undefined;
        if(!audit)continue;
        if(action==='accept'&&!db.prepare("SELECT 1 FROM json_each(?,'$.participants') WHERE json_extract(value,'$.id')=? AND json_extract(value,'$.status')='invited'").get(audit.before_json,itemId))continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare('INSERT INTO group_activity_authority_operations VALUES(?,?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,eventId,'invitation',action,itemId,hashText('legacy-receipt:'+receipt.signature+':'+receipt.request_key));
      }
      const claimResult=z.object({id:z.string().min(1).max(80),revision:z.number().int().nonnegative(),claimId:z.string().regex(/^[a-f0-9]{16}$/)}).strict();
      const claimReceipts=db.prepare("SELECT * FROM request_results WHERE signature LIKE 'attendee-claim:%'").all() as
        {user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}[];
      for(const receipt of claimReceipts){
        const parts=receipt.signature.split(':');if(parts.length!==5||!['issue','request','approve','reject','revoke'].includes(parts[2]!)||!parts.slice(3).every(p=>/^[a-f0-9]{64}$/.test(p)))continue;
        let result:ReturnType<typeof claimResult.safeParse>,eventId:string;
        try{result=claimResult.safeParse(JSON.parse(receipt.response_json));eventId=decodeURIComponent(parts[1]!);}catch{continue;}
        if(receipt.response_status!==200||!result.success||result.data.id!==eventId)continue;
        const claim=db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND event_id=? AND id=?').get(input.groupId,eventId,result.data.claimId) as
          {id:string;attendee_id:string;token:string;issuer_id:string;requester_id:string|null;status:string}|undefined;
        if(!claim)continue;
        const action=parts[2]!,hashText=(value:string)=>createHash('sha256').update(value).digest('hex');
        const target=action==='issue'?claim.attendee_id:action==='request'?claim.token:claim.id;
        if(parts[3]!==hashText(target)||(action==='issue'&&claim.issuer_id!==receipt.user_id)||(action==='request'&&claim.requester_id!==receipt.user_id)||(action==='approve'&&claim.status!=='approved'))continue;
        const auditAction=action==='issue'?'claim_invited':action==='request'?'claim_requested':action==='approve'?'claim_approved':'claim_'+action;
        const audit=db.prepare('SELECT before_json,after_json FROM event_audit WHERE group_id=? AND event_id=? AND version=? AND actor_id=? AND action=?')
          .get(input.groupId,eventId,result.data.revision,receipt.user_id,auditAction) as {before_json:string;after_json:string}|undefined;
        if(!audit)continue;
        let reference:{claim_id?:string}|null;
        try{reference=JSON.parse(action==='reject'||action==='revoke'?audit.before_json:audit.after_json) as {claim_id?:string}|null;}catch{continue;}
        if(!reference||reference.claim_id!==claim.id)continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare('INSERT INTO group_activity_authority_operations VALUES(?,?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,eventId,'claim',action,claim.id,hashText('legacy-receipt:'+receipt.signature+':'+receipt.request_key));
      }
      const financeResult=z.object({id:z.string().min(1).max(80),revision:z.number().int().nonnegative()}).strict();
      const financeReceipts=db.prepare("SELECT * FROM request_results WHERE signature LIKE 'finance:%'").all() as
        {user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}[];
      const financeCommands=new Set(['record','report','accept','reject','withdraw','reverse','close','reopen']);
      for(const receipt of financeReceipts){
        const parts=receipt.signature.split(':');if(parts.length!==3||!/^[a-f0-9]{64}$/.test(parts[2]!))continue;
        let result:ReturnType<typeof financeResult.safeParse>,eventId:string;
        try{result=financeResult.safeParse(JSON.parse(receipt.response_json));eventId=decodeURIComponent(parts[1]!);}catch{continue;}
        if(receipt.response_status!==200||!result.success||result.data.id!==eventId)continue;
        const audit=db.prepare("SELECT action,after_json FROM event_audit WHERE group_id=? AND event_id=? AND version=? AND actor_id=? AND action LIKE 'finance_%'")
          .get(input.groupId,eventId,result.data.revision,receipt.user_id) as {action:string;after_json:string}|undefined;
        if(!audit)continue;
        let operation:{command?:string;id?:string;report_id?:string;entry_id?:string}|undefined;
        try{operation=(JSON.parse(audit.after_json) as {operation?:typeof operation}|null)?.operation;}catch{continue;}
        const command=operation?.command;if(!command||!financeCommands.has(command)||audit.action!=='finance_'+command)continue;
        const targetId=command==='record'||command==='report'?operation!.id:command==='reverse'?operation!.entry_id:command==='close'||command==='reopen'?null:operation!.report_id;
        if(targetId!==null&&(typeof targetId!=='string'||!/^[a-f0-9]{16}$/.test(targetId)))continue;
        if(command==='record'||command==='reverse'){
          const entry=db.prepare('SELECT actor_id,kind FROM finance_entries WHERE group_id=? AND event_id=? AND id=?').get(input.groupId,eventId,targetId) as {actor_id:string;kind:string}|undefined;
          if(!entry||!['collection','refund','reimbursement','expense','merchant_refund','deposit','deposit_return','deposit_apply','credit_transfer','cash_transfer'].includes(entry.kind)||(command==='record'&&entry.actor_id!==receipt.user_id))continue;
        }else if(targetId!==null){
          const report=db.prepare('SELECT reporter_id FROM finance_reports WHERE group_id=? AND event_id=? AND id=?').get(input.groupId,eventId,targetId) as {reporter_id:string}|undefined;
          if(!report||(command==='report'&&report.reporter_id!==receipt.user_id))continue;
          if(command!=='report'){
            const action=db.prepare('SELECT decision,actor_id FROM finance_report_actions WHERE group_id=? AND event_id=? AND report_id=?').get(input.groupId,eventId,targetId) as {decision:string;actor_id:string}|undefined;
            const expected={accept:'accepted',reject:'rejected',withdraw:'withdrawn'}[command];
            if(!action||action.decision!==expected||action.actor_id!==receipt.user_id||(command==='withdraw'&&report.reporter_id!==receipt.user_id))continue;
            if(command==='accept'&&!db.prepare('SELECT 1 FROM finance_entries WHERE group_id=? AND event_id=? AND id=? AND source_report_id=? AND actor_id=?').get(input.groupId,eventId,targetId,targetId,receipt.user_id))continue;
          }
        }
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare('INSERT INTO group_finance_operations VALUES(?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,eventId,command,targetId);
      }
      const settlementResult=z.object({id:z.string().min(1).max(80),revision:z.number().int().nonnegative(),version:z.number().int().positive(),changed:z.boolean()}).strict();
      const settlementReceipts=db.prepare("SELECT * FROM request_results WHERE signature LIKE 'settlement:%'").all() as
        {user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}[];
      for(const receipt of settlementReceipts){
        const parts=receipt.signature.split(':');if(parts.length!==3||!/^[a-f0-9]{64}$/.test(parts[2]!))continue;
        let result:ReturnType<typeof settlementResult.safeParse>,eventId:string;
        try{result=settlementResult.safeParse(JSON.parse(receipt.response_json));eventId=decodeURIComponent(parts[1]!);}catch{continue;}
        if(receipt.response_status!==200||!result.success||result.data.id!==eventId||!db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(input.groupId,eventId,result.data.version))continue;
        if(result.data.changed){
          const audit=db.prepare("SELECT after_json FROM event_audit WHERE group_id=? AND event_id=? AND version=? AND actor_id=? AND action='settlement_saved'").get(input.groupId,eventId,result.data.revision,receipt.user_id) as {after_json:string}|undefined;
          if(!audit)continue;let after:{version?:number;mode?:string}|null;
          try{after=JSON.parse(audit.after_json) as typeof after;}catch{continue;}
          if(!after||after.version!==result.data.version||after.mode!=='detailed')continue;
        }
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare('INSERT INTO group_settlement_operations VALUES(?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,eventId,result.data.version);
      }
      // Only typed creation intents with same-group creation history establish poll identity.
      // Opaque native vote/manage and original request hashes stay unresolved until their inputs are inspected.
      const pollResult=z.object({id:z.string().min(1).max(80),revision:z.number().int().nonnegative(),vote_revision:z.number().int().nonnegative(),event_id:z.string().min(1).max(80).nullable(),removed:z.boolean()}).strict();
      const pollIntents=db.prepare("SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE signature LIKE 'poll-create-intent:%'").all() as {user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}[];
      for(const receipt of pollIntents){
        if(!/^poll-create-intent:[a-f0-9]{64}$/.test(receipt.signature)||receipt.response_status!==200)continue;
        let result:ReturnType<typeof pollResult.safeParse>;try{result=pollResult.safeParse(JSON.parse(receipt.response_json));}catch{continue;}if(!result.success)continue;
        const poll=db.prepare("SELECT p.revision,p.vote_revision,p.event_id,p.status FROM time_polls p WHERE p.group_id=? AND p.id=? AND EXISTS(SELECT 1 FROM time_poll_history h WHERE h.group_id=p.group_id AND h.poll_id=p.id AND h.action='created' AND h.actor_id=? AND h.created_at=p.created_at)").get(input.groupId,result.data.id,receipt.user_id) as {revision:number;vote_revision:number;event_id:string|null;status:string}|undefined;
        if(!poll||result.data.revision>poll.revision||result.data.vote_revision>poll.vote_revision||result.data.removed&&poll.status!=='deleted')continue;
        if(result.data.event_id&&(result.data.event_id!==poll.event_id||!db.prepare('SELECT 1 FROM events WHERE group_id=? AND id=?').get(input.groupId,result.data.event_id)))continue;
        db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(input.groupId,receipt.user_id,receipt.request_key);
        db.prepare('INSERT OR IGNORE INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,receipt.request_key,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare("INSERT INTO group_poll_operations VALUES(?,?,?,?,'create',NULL)").run(input.groupId,receipt.user_id,receipt.request_key,result.data.id);
        const alias='intent:poll:'+digest(input.groupId+':'+receipt.request_key);
        db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(input.groupId,receipt.user_id,alias,receipt.signature,receipt.response_json,receipt.response_status,receipt.created_at);
        db.prepare("INSERT INTO group_poll_operations VALUES(?,?,?,?,'create',NULL)").run(input.groupId,receipt.user_id,alias,result.data.id);
      }
      db.prepare('INSERT INTO group_migration_sources VALUES(?,?,?,?)').run(input.sourceId, input.groupId, sourceDigest, stamp);
      db.prepare('INSERT INTO group_original_import_sources SELECT ?,?,source_digest,manifest_json FROM migration_runs').run(input.groupId,input.sourceId);
      for(const namespace of ['rebuild_v2','python_board_v1'])db.prepare('INSERT INTO group_legacy_browser_sources VALUES(?,?,?)').run(namespace,input.sourceId,input.groupId);
      // Original policy and jobs can exist before a worker has recorded runtime.
      // Preserve their source without inventing runtime or a delivery binding.
      db.prepare(`INSERT INTO group_original_bot_sources SELECT ?,?,?,s.config_json,COALESCE(r.deployment_group,'')
       FROM bot_settings s LEFT JOIN group_bot_runtime r ON r.group_id=s.group_id WHERE s.group_id=? AND s.id=1`)
       .run(input.groupId,input.sourceId,sourceDigest,input.groupId);
      db.prepare(`INSERT INTO group_original_outbox_sources SELECT group_id,id,?,${originalOutboxIdentitySQL('o')}
       FROM bot_outbox o WHERE group_id=?`).run(input.sourceId,input.groupId);
      db.exec(originalOutboxSourceTrigger);
      for(const table of originalOutboxAppendOnlyTables)db.exec(`CREATE TRIGGER "${table}_no_replace" BEFORE INSERT ON "${table}"
       WHEN EXISTS(SELECT 1 FROM "${table}" WHERE group_id=NEW.group_id${table.endsWith('sources')&&table!=='group_original_bot_sources'||table==='group_original_delivery_adoptions'?' AND outbox_id=NEW.outbox_id':''})
       BEGIN SELECT RAISE(ABORT,'Original outbox proof is append-only'); END`);
      db.prepare("INSERT INTO group_original_music_map_sources SELECT ?,?,entity_type,source_id,target_id,payload_digest FROM migration_map WHERE source='music' AND entity_type IN ('shouts','shoutHistory','trend')").run(input.groupId,input.sourceId);
      retainOriginalLogins(db,input.groupId,now);
      retainOriginalMusicClaimAuthorities(db,input.groupId,now);
      for(const row of db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results').all() as Parameters<typeof legacyReceiptDigest>[0][])
        db.prepare('INSERT INTO group_legacy_request_sources VALUES(?,?,?,?,?)').run(row.user_id,row.request_key,input.sourceId,input.groupId,legacyReceiptDigest(row));
      db.prepare(`INSERT INTO group_music_profile_sources(group_id,profile_id,legacy_key,map_target_id,map_payload_digest)
       SELECT p.group_id,p.profile_id,p.legacy_key,m.target_id,m.payload_digest FROM music_legacy_profiles p
       LEFT JOIN migration_map m ON m.source='music' AND m.entity_type='profile' AND m.target_id=p.profile_id AND m.source_id=p.legacy_key
       WHERE p.group_id=?`).run(input.groupId);
      db.prepare('INSERT INTO group_wallpaper_legacy_sources SELECT source,group_id,id FROM wallpaper_items WHERE group_id=?').run(input.groupId);
      const identities=db.prepare(`SELECT i.*,m.target_id,m.payload_digest AS map_digest FROM music_legacy_identity i
        JOIN migration_map m ON m.source='music-identity' AND m.entity_type=i.table_name AND m.source_id=CAST(i.row_number AS TEXT)
        WHERE i.group_id=?`).all(input.groupId) as {group_id:string;table_name:string;row_number:number;payload_json:string;target_id:string;map_digest:string}[];
      for(const row of identities)db.prepare('INSERT INTO group_music_identity_sources VALUES(?,?,?,?,?,?,?)')
        .run(row.group_id,row.table_name,row.row_number,input.sourceId,row.target_id,row.map_digest,digest(row.payload_json));
      db.prepare(`INSERT INTO group_music_document_sources
        SELECT d.group_id,d.kind,d.position,?,m.target_id,m.payload_digest,
          CASE WHEN d.kind IN ('shouts','shoutHistory') THEN COALESCE(json_extract(d.payload_json,'$.id'),'') ELSE '' END FROM music_documents d
        JOIN migration_map m ON m.source='music' AND m.entity_type=d.kind AND m.source_id=CAST(d.position AS TEXT)
        WHERE d.group_id=?`).run(input.sourceId,input.groupId);
      for (const original of before) {
        if (projectionDigest(db, original.table, original.columns) !== original.digest) throw Error('Source data changed during group migration: ' + original.table);
        if (projectionDigest(db,original.table,original.columns,true)!==rowidDigests.get(original.table))throw Error('Source rowids changed during group migration: '+original.table);
      }
      if ((db.pragma('foreign_key_check') as unknown[]).length) throw Error('Group migration foreign key check failed');
      if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw Error('Group migration integrity check failed');
      const report = { sourceId: input.sourceId, sourceDigest, groupId: input.groupId, schema: GROUP_SCHEMA_VERSION,
        originalBackupSource,
        migratedTables: groupOwnedTables.length, members: members.length, tables: before.map(({ columns: _columns, ...table }) => table),
        unresolvedReceipts: (db.prepare("SELECT count(*) AS n FROM group_request_result_scopes WHERE scope_kind='unresolved'").get() as { n: number }).n,
        releaseEligible: false, remaining: ['scoped_business_api', 'frontend_and_drafts', 'bot_and_external_services', 'acceptance_and_safe_rollback'] };
      db.prepare('INSERT INTO group_isolation_migration VALUES(1,?,?,?)').run(sourceDigest, JSON.stringify(report), stamp);
      retainMigratedOriginalErasureReceipts(db,{sourceId:input.sourceId,groupId:input.groupId,sourceDigest});
      db.prepare('UPDATE rebuild_schema SET version=?').run(GROUP_SCHEMA_VERSION);
      for(const row of db.prepare('SELECT id,user_id,created_at FROM privacy_requests ORDER BY rowid').all() as OriginalPrivacyIdentity[]){
        const identity=originalPrivacyIdentityDigest({sourceId:input.sourceId,groupId:input.groupId,sourceDigest},row);
        db.prepare('INSERT INTO group_original_privacy_sources VALUES(?,?,?,?,?,?)').run(row.id,row.user_id,row.created_at,input.sourceId,input.groupId,identity);
        if(!db.prepare('SELECT 1 FROM group_original_privacy_sources WHERE request_id=? AND identity_digest=?').get(row.id,identity))throw Error('Original privacy source was not preserved');
      }
      if((db.pragma('foreign_key_check') as unknown[]).length)throw Error('Original privacy source foreign key check failed');
      return report;
    }).immediate();
  } finally {
    db.pragma('legacy_alter_table = ' + (legacyAlter ? 'ON' : 'OFF'));
    db.pragma('foreign_keys = ' + (foreignKeysEnabled ? 'ON' : 'OFF'));
  }
}
