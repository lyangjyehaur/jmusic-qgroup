import {originalOutboxSchema,originalOutboxAppendOnlyTables} from './group-original-outbox-schema';
/** Installed only by the explicit offline isolation migration. */
export const GROUP_SCHEMA_VERSION = 21;
const revisionTables = {
  groups: ['id'], group_memberships: ['group_id','user_id'], group_member_profiles: ['group_id','user_id'],
  group_settings: ['group_id'], group_bot_bindings: ['group_id','provider'],
  platform_roles: ['user_id','role'], group_service_grants: ['credential_hash','group_id','purpose'],
};
const revisionGuards = Object.entries(revisionTables).map(([table, keys]) => `
CREATE TRIGGER ${table}_revision_monotonic BEFORE UPDATE ON ${table}
  WHEN NEW.revision<=OLD.revision BEGIN SELECT RAISE(ABORT,'Authority revision must increase'); END;
CREATE TRIGGER ${table}_no_replace BEFORE INSERT ON ${table}
  WHEN EXISTS(SELECT 1 FROM ${table} WHERE ${keys.map(key=>key+'=NEW.'+key).join(' AND ')})
  BEGIN SELECT RAISE(ABORT,'Authority replacement is forbidden'); END;
CREATE TRIGGER ${table}_identity_guard BEFORE UPDATE OF ${keys.join(',')} ON ${table}
  WHEN ${keys.map(key=>'NEW.'+key+' IS NOT OLD.'+key).join(' OR ')}
  BEGIN SELECT RAISE(ABORT,'Authority identity is immutable'); END;
`).join('');
export const groupSchema = `
CREATE TABLE account_erasure_authorities(
 request_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,signature TEXT NOT NULL,intent_digest TEXT NOT NULL
);
CREATE TRIGGER account_erasure_authority_no_replace BEFORE INSERT ON account_erasure_authorities
 WHEN EXISTS(SELECT 1 FROM account_erasure_authorities WHERE request_id=NEW.request_id)
 BEGIN SELECT RAISE(ABORT,'Account erasure authority replacement is forbidden'); END;
CREATE TRIGGER scoped_erasure_marker_no_update BEFORE UPDATE ON erasure_applied
 WHEN OLD.request_id LIKE 'group:%' OR OLD.request_id LIKE 'account:%'
 BEGIN SELECT RAISE(ABORT,'Erasure marker is immutable'); END;
CREATE TRIGGER scoped_erasure_marker_no_delete BEFORE DELETE ON erasure_applied
 WHEN OLD.request_id LIKE 'group:%' OR OLD.request_id LIKE 'account:%'
 BEGIN SELECT RAISE(ABORT,'Erasure marker is immutable'); END;
CREATE TRIGGER account_erasure_receipt_no_update BEFORE UPDATE ON privacy_receipts
 WHEN OLD.request_id LIKE 'account:%'
 BEGIN SELECT RAISE(ABORT,'Account erasure receipt is immutable'); END;
CREATE TRIGGER account_erasure_receipt_no_delete BEFORE DELETE ON privacy_receipts
 WHEN OLD.request_id LIKE 'account:%'
 BEGIN SELECT RAISE(ABORT,'Account erasure receipt is immutable'); END;
CREATE TRIGGER account_erasure_receipt_no_replace BEFORE INSERT ON privacy_receipts
 WHEN NEW.request_id LIKE 'account:%' AND EXISTS(SELECT 1 FROM privacy_receipts WHERE request_id=NEW.request_id)
 BEGIN SELECT RAISE(ABORT,'Account erasure receipt replacement is forbidden'); END;
CREATE TRIGGER closed_account_root_insert BEFORE INSERT ON users
 WHEN NEW.nickname!='已注销用户' AND EXISTS(SELECT 1 FROM account_erasure_authorities WHERE user_id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Closed account cannot be restored'); END;
CREATE TRIGGER closed_account_root_update BEFORE UPDATE ON users
 WHEN NEW.nickname!='已注销用户' AND EXISTS(SELECT 1 FROM account_erasure_authorities WHERE user_id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Closed account cannot be restored'); END;
CREATE TRIGGER closed_account_root_delete BEFORE DELETE ON users
 WHEN EXISTS(SELECT 1 FROM account_erasure_authorities WHERE user_id=OLD.id)
 BEGIN SELECT RAISE(ABORT,'Closed account tombstone is immutable'); END;
CREATE TRIGGER account_erasure_request_no_delete BEFORE DELETE ON privacy_requests
 WHEN EXISTS(SELECT 1 FROM account_erasure_authorities WHERE user_id=OLD.user_id)
 BEGIN SELECT RAISE(ABORT,'Account erasure request is immutable'); END;
CREATE TRIGGER account_erasure_request_no_update BEFORE UPDATE ON privacy_requests
 WHEN EXISTS(SELECT 1 FROM account_erasure_authorities WHERE user_id=OLD.user_id)
 BEGIN SELECT RAISE(ABORT,'Account erasure request is immutable'); END;
CREATE TRIGGER account_erasure_request_no_replace BEFORE INSERT ON privacy_requests
 WHEN EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=NEW.user_id) AND EXISTS(SELECT 1 FROM account_erasure_authorities WHERE user_id=NEW.user_id)
 BEGIN SELECT RAISE(ABORT,'Account erasure request replacement is forbidden'); END;
CREATE TABLE group_music_profile_sources(
 group_id TEXT NOT NULL,profile_id TEXT NOT NULL,legacy_key TEXT NOT NULL,map_target_id TEXT,map_payload_digest TEXT,
 table_name TEXT NOT NULL DEFAULT 'music_profiles' CHECK(table_name='music_profiles'),
 PRIMARY KEY(group_id,profile_id),UNIQUE(group_id,legacy_key),
 FOREIGN KEY(table_name,profile_id,group_id) REFERENCES group_resource_ownership(table_name,resource_id,group_id)
);
CREATE TRIGGER group_profile_source_no_replace BEFORE INSERT ON group_music_profile_sources
 WHEN EXISTS(SELECT 1 FROM group_music_profile_sources WHERE group_id=NEW.group_id AND (profile_id=NEW.profile_id OR legacy_key=NEW.legacy_key))
 BEGIN SELECT RAISE(ABORT,'Profile source replacement is forbidden'); END;
CREATE TABLE group_erasure_authorities(
 group_id TEXT NOT NULL REFERENCES groups(id),request_id TEXT NOT NULL,signature TEXT NOT NULL,intent_digest TEXT NOT NULL,
 actor_ref TEXT NOT NULL,audience TEXT NOT NULL CHECK(audience IN ('owner','admin')),PRIMARY KEY(group_id,request_id)
);
CREATE TABLE group_erasure_resources(
 group_id TEXT NOT NULL,request_id TEXT NOT NULL,table_name TEXT NOT NULL CHECK(table_name IN ('music_profiles','music_entries','music_shouts')),resource_id TEXT NOT NULL,
 PRIMARY KEY(group_id,request_id,table_name,resource_id),
 FOREIGN KEY(group_id,request_id) REFERENCES group_erasure_authorities(group_id,request_id),
 FOREIGN KEY(table_name,resource_id,group_id) REFERENCES group_resource_ownership(table_name,resource_id,group_id)
);
CREATE TABLE group_erasure_results(
 group_id TEXT NOT NULL,request_id TEXT NOT NULL,secret_hash TEXT NOT NULL,signature TEXT NOT NULL,result_json TEXT NOT NULL,
 PRIMARY KEY(group_id,request_id),FOREIGN KEY(group_id,request_id) REFERENCES group_erasure_authorities(group_id,request_id)
);
CREATE TRIGGER group_erasure_authority_no_replace BEFORE INSERT ON group_erasure_authorities
 WHEN EXISTS(SELECT 1 FROM group_erasure_authorities WHERE group_id=NEW.group_id AND request_id=NEW.request_id)
 BEGIN SELECT RAISE(ABORT,'Erasure authority replacement is forbidden'); END;
CREATE TRIGGER group_erasure_resource_no_replace BEFORE INSERT ON group_erasure_resources
 WHEN EXISTS(SELECT 1 FROM group_erasure_resources WHERE group_id=NEW.group_id AND request_id=NEW.request_id AND table_name=NEW.table_name AND resource_id=NEW.resource_id)
 BEGIN SELECT RAISE(ABORT,'Erasure resource replacement is forbidden'); END;
CREATE TRIGGER group_erasure_result_no_replace BEFORE INSERT ON group_erasure_results
 WHEN EXISTS(SELECT 1 FROM group_erasure_results WHERE group_id=NEW.group_id AND request_id=NEW.request_id)
 BEGIN SELECT RAISE(ABORT,'Erasure result replacement is forbidden'); END;
CREATE TABLE group_login_admissions(
 attempt_id TEXT PRIMARY KEY REFERENCES login_attempts(id) ON DELETE CASCADE,
 group_id TEXT NOT NULL REFERENCES groups(id),token_hash TEXT NOT NULL,user_id TEXT REFERENCES users(id),
 group_revision INTEGER NOT NULL,policy_revision INTEGER NOT NULL,authority TEXT NOT NULL CHECK(authority IN ('member','admission')),
 authority_revision INTEGER NOT NULL,actor_id TEXT NOT NULL,role TEXT NOT NULL,
 verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),target_user_id TEXT REFERENCES users(id),
 target_authority TEXT CHECK(target_authority IN ('member','admission')),target_revision INTEGER,target_role TEXT
);
CREATE TRIGGER group_login_admission_no_replace BEFORE INSERT ON group_login_admissions
 WHEN EXISTS(SELECT 1 FROM group_login_admissions WHERE attempt_id=NEW.attempt_id)
 BEGIN SELECT RAISE(ABORT,'Admission proof replacement is forbidden'); END;
CREATE TRIGGER group_login_admission_no_delete BEFORE DELETE ON group_login_admissions
 WHEN EXISTS(SELECT 1 FROM login_attempts WHERE id=OLD.attempt_id)
 BEGIN SELECT RAISE(ABORT,'Admission proof requires its OAuth attempt'); END;
CREATE TRIGGER group_login_admission_identity BEFORE UPDATE ON group_login_admissions
 WHEN NEW.attempt_id IS NOT OLD.attempt_id OR NEW.group_id IS NOT OLD.group_id OR NEW.token_hash IS NOT OLD.token_hash
 OR NEW.user_id IS NOT OLD.user_id OR NEW.group_revision IS NOT OLD.group_revision OR NEW.policy_revision IS NOT OLD.policy_revision
 OR NEW.authority IS NOT OLD.authority OR NEW.authority_revision IS NOT OLD.authority_revision OR NEW.actor_id IS NOT OLD.actor_id OR NEW.role IS NOT OLD.role
 OR OLD.verified=1 OR NEW.verified!=1
 BEGIN SELECT RAISE(ABORT,'Admission proof identity is immutable'); END;
CREATE TABLE group_operation_security(
 id INTEGER PRIMARY KEY CHECK(id=1),secret TEXT NOT NULL CHECK(length(secret)=64 AND secret NOT GLOB '*[^a-f0-9]*')
);
CREATE TABLE group_wallpaper_legacy_sources(
 source TEXT PRIMARY KEY,group_id TEXT NOT NULL REFERENCES groups(id),item_id TEXT NOT NULL
);
CREATE TRIGGER group_wallpaper_legacy_source_no_replace BEFORE INSERT ON group_wallpaper_legacy_sources
 WHEN EXISTS(SELECT 1 FROM group_wallpaper_legacy_sources WHERE source=NEW.source)
 BEGIN SELECT RAISE(ABORT,'Wallpaper source replacement is forbidden'); END;
CREATE TABLE group_appearance_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,action_id INTEGER NOT NULL,result_revision TEXT NOT NULL,
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,action_id) REFERENCES appearance_actions(group_id,id)
);
CREATE TRIGGER group_appearance_operation_no_replace BEFORE INSERT ON group_appearance_operations
 WHEN EXISTS(SELECT 1 FROM group_appearance_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Appearance result replacement is forbidden'); END;
CREATE TRIGGER group_appearance_operation_no_update BEFORE UPDATE ON group_appearance_operations
 BEGIN SELECT RAISE(ABORT,'Appearance result identity is immutable'); END;
CREATE TRIGGER group_operation_security_no_replace BEFORE INSERT ON group_operation_security WHEN EXISTS(SELECT 1 FROM group_operation_security WHERE id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Operation security replacement is forbidden'); END;
CREATE TABLE groups(
  id TEXT PRIMARY KEY CHECK(length(id)=34 AND substr(id,1,2)='g_' AND substr(id,3) NOT GLOB '*[^a-f0-9]*'),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
  status TEXT NOT NULL CHECK(status IN ('active','disabled')),
  revision INTEGER NOT NULL CHECK(revision>0),created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE TABLE group_memberships(
  group_id TEXT NOT NULL REFERENCES groups(id),user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK(role IN ('member','admin')),
  status TEXT NOT NULL CHECK(status IN ('active','suspended','left')),
  revision INTEGER NOT NULL CHECK(revision>0),source TEXT NOT NULL,
  created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(group_id,user_id)
);
CREATE TABLE group_history(
  group_id TEXT NOT NULL REFERENCES groups(id),revision INTEGER NOT NULL CHECK(revision>0),
  actor_ref TEXT NOT NULL,before_json TEXT,after_json TEXT NOT NULL,created_at TEXT NOT NULL,
  PRIMARY KEY(group_id,revision)
);
CREATE INDEX group_memberships_account ON group_memberships(user_id,status,group_id);
CREATE TABLE group_member_profiles(
  group_id TEXT NOT NULL,user_id TEXT NOT NULL,nickname TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>0),updated_at TEXT NOT NULL,
  PRIMARY KEY(group_id,user_id),FOREIGN KEY(group_id,user_id) REFERENCES group_memberships(group_id,user_id)
);
CREATE TABLE group_membership_history(
  id INTEGER PRIMARY KEY AUTOINCREMENT,group_id TEXT NOT NULL,user_id TEXT NOT NULL,
  revision INTEGER NOT NULL,actor_ref TEXT NOT NULL,before_json TEXT,after_json TEXT NOT NULL,created_at TEXT NOT NULL,
  UNIQUE(group_id,user_id,revision),
  FOREIGN KEY(group_id,user_id) REFERENCES group_memberships(group_id,user_id)
);
CREATE TABLE group_member_profile_history(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),actor_ref TEXT NOT NULL,
 before_json TEXT,after_json TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(group_id,user_id,revision),FOREIGN KEY(group_id,user_id) REFERENCES group_memberships(group_id,user_id)
);
CREATE TRIGGER group_profile_history_no_replace BEFORE INSERT ON group_member_profile_history
 WHEN EXISTS(SELECT 1 FROM group_member_profile_history WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND revision=NEW.revision)
 BEGIN SELECT RAISE(ABORT,'Group profile history is append-only'); END;
CREATE TRIGGER group_profile_history_no_update BEFORE UPDATE ON group_member_profile_history
 BEGIN SELECT RAISE(ABORT,'Group profile history is append-only'); END;
CREATE TRIGGER group_profile_history_no_delete BEFORE DELETE ON group_member_profile_history
 WHEN NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=OLD.user_id)
 BEGIN SELECT RAISE(ABORT,'Group profile history is append-only'); END;
CREATE TRIGGER group_profile_history_closed_account BEFORE INSERT ON group_member_profile_history
 WHEN EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=NEW.user_id)
 BEGIN SELECT RAISE(ABORT,'Account is closed'); END;
CREATE TABLE group_settings(
  group_id TEXT PRIMARY KEY REFERENCES groups(id),revision INTEGER NOT NULL CHECK(revision>0),
  policy_json TEXT NOT NULL CHECK(json_valid(policy_json)),updated_at TEXT NOT NULL
);
CREATE TABLE group_settings_history(
  group_id TEXT NOT NULL REFERENCES groups(id),revision INTEGER NOT NULL CHECK(revision>0),
  policy_json TEXT NOT NULL CHECK(json_valid(policy_json)),actor_ref TEXT NOT NULL,created_at TEXT NOT NULL,
  PRIMARY KEY(group_id,revision)
);
CREATE TABLE group_bot_bindings(
  group_id TEXT NOT NULL REFERENCES groups(id),provider TEXT NOT NULL CHECK(provider='qq'),
  app_id TEXT NOT NULL,platform_group_id TEXT NOT NULL,qq_group_number TEXT,
  status TEXT NOT NULL CHECK(status IN ('active','disabled')),revision INTEGER NOT NULL CHECK(revision>0),
  updated_at TEXT NOT NULL,PRIMARY KEY(group_id,provider),UNIQUE(provider,app_id,platform_group_id),
  CHECK(length(app_id) BETWEEN 1 AND 128),CHECK(length(platform_group_id) BETWEEN 1 AND 128),
  CHECK(qq_group_number IS NULL OR (length(qq_group_number) BETWEEN 5 AND 20 AND qq_group_number NOT GLOB '*[^0-9]*'))
);
CREATE TABLE group_bot_binding_history(
  group_id TEXT NOT NULL REFERENCES groups(id),provider TEXT NOT NULL,revision INTEGER NOT NULL,
  actor_ref TEXT NOT NULL,before_json TEXT,after_json TEXT NOT NULL,created_at TEXT NOT NULL,
  PRIMARY KEY(group_id,provider,revision)
);
CREATE TABLE group_delivery_contracts(
  group_id TEXT NOT NULL,outbox_id INTEGER NOT NULL,
  provider TEXT NOT NULL CHECK(provider='qq'),app_id TEXT NOT NULL,platform_group_id TEXT NOT NULL,
  binding_revision INTEGER NOT NULL CHECK(binding_revision>0),payload_version INTEGER NOT NULL CHECK(payload_version=1),
  created_at TEXT NOT NULL,PRIMARY KEY(group_id,outbox_id),
  FOREIGN KEY(group_id,outbox_id) REFERENCES bot_outbox(group_id,id),
  FOREIGN KEY(group_id,provider,binding_revision) REFERENCES group_bot_binding_history(group_id,provider,revision)
);
CREATE TABLE group_onboarding_sequence(
 group_id TEXT PRIMARY KEY REFERENCES groups(id),last_id INTEGER NOT NULL CHECK(last_id>0)
);
CREATE TRIGGER group_onboarding_sequence_no_delete BEFORE DELETE ON group_onboarding_sequence
 BEGIN SELECT RAISE(ABORT,'Onboarding sequence is permanent'); END;
CREATE TRIGGER group_onboarding_sequence_monotonic BEFORE UPDATE ON group_onboarding_sequence
 WHEN NEW.group_id IS NOT OLD.group_id OR NEW.last_id<=OLD.last_id
 BEGIN SELECT RAISE(ABORT,'Onboarding sequence must increase'); END;
CREATE TRIGGER group_onboarding_sequence_no_replace BEFORE INSERT ON group_onboarding_sequence
 WHEN EXISTS(SELECT 1 FROM group_onboarding_sequence WHERE group_id=NEW.group_id)
 BEGIN SELECT RAISE(ABORT,'Onboarding sequence replacement is forbidden'); END;
CREATE TABLE group_onboarding_progress(
 group_id TEXT NOT NULL REFERENCES groups(id),user_id TEXT NOT NULL REFERENCES users(id),
 id INTEGER NOT NULL CHECK(id>0),profile_id TEXT,music_epoch INTEGER NOT NULL CHECK(music_epoch>=0),
 details_json TEXT NOT NULL CHECK(json_valid(details_json)),created_at TEXT NOT NULL,
 source_id TEXT,source_audit_id INTEGER,
 PRIMARY KEY(group_id,id),CHECK((source_id IS NULL)=(source_audit_id IS NULL))
);
CREATE INDEX group_onboarding_user ON group_onboarding_progress(group_id,user_id,id DESC);
CREATE TRIGGER group_onboarding_no_update BEFORE UPDATE ON group_onboarding_progress
 BEGIN SELECT RAISE(ABORT,'Onboarding history is immutable'); END;
CREATE TRIGGER group_onboarding_no_replace BEFORE INSERT ON group_onboarding_progress
 WHEN EXISTS(SELECT 1 FROM group_onboarding_progress WHERE group_id=NEW.group_id AND id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Onboarding history replacement is forbidden'); END;
CREATE TRIGGER group_onboarding_id_monotonic BEFORE INSERT ON group_onboarding_progress
 WHEN EXISTS(SELECT 1 FROM group_onboarding_sequence WHERE group_id=NEW.group_id AND last_id>=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Onboarding history ID cannot be reused'); END;
CREATE TRIGGER group_onboarding_sequence_after_insert AFTER INSERT ON group_onboarding_progress BEGIN
 INSERT INTO group_onboarding_sequence SELECT NEW.group_id,NEW.id WHERE NOT EXISTS(SELECT 1 FROM group_onboarding_sequence WHERE group_id=NEW.group_id);
 UPDATE group_onboarding_sequence SET last_id=NEW.id WHERE group_id=NEW.group_id AND last_id<NEW.id;
END;
CREATE TABLE group_bot_runtime(
  group_id TEXT PRIMARY KEY REFERENCES groups(id),last_attempt_at TEXT,
  applied_revision INTEGER,checked_at TEXT,
  deployment_group TEXT NOT NULL DEFAULT '',
  claim_sequence INTEGER NOT NULL DEFAULT 0 CHECK(claim_sequence>=0)
);
CREATE TABLE group_bot_observations(
 group_id TEXT NOT NULL REFERENCES groups(id),platform_group_id TEXT NOT NULL,
 first_seen TEXT,last_seen TEXT,last_event TEXT NOT NULL DEFAULT '',membership TEXT NOT NULL DEFAULT 'unknown',
 PRIMARY KEY(group_id,platform_group_id)
);
CREATE TRIGGER group_bot_observations_no_move BEFORE UPDATE OF group_id,platform_group_id ON group_bot_observations
 WHEN NEW.group_id IS NOT OLD.group_id OR NEW.platform_group_id IS NOT OLD.platform_group_id
 BEGIN SELECT RAISE(ABORT,'Bot observation source is immutable'); END;
CREATE TABLE group_bot_ignore_history(
 id INTEGER PRIMARY KEY AUTOINCREMENT,group_id TEXT NOT NULL REFERENCES groups(id),
 platform_group_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL
);
CREATE INDEX group_bot_ignore_history_group ON group_bot_ignore_history(group_id,id DESC);
CREATE TRIGGER group_bot_ignore_history_no_move BEFORE UPDATE ON group_bot_ignore_history
 BEGIN SELECT RAISE(ABORT,'Bot ignore history is immutable'); END;
CREATE TRIGGER group_bot_claim_sequence_monotonic BEFORE UPDATE OF claim_sequence ON group_bot_runtime
  WHEN NEW.claim_sequence<=OLD.claim_sequence
  BEGIN SELECT RAISE(ABORT,'Group claim turn must increase'); END;
CREATE TRIGGER group_bot_runtime_no_move BEFORE UPDATE OF group_id ON group_bot_runtime
  WHEN NEW.group_id IS NOT OLD.group_id BEGIN SELECT RAISE(ABORT,'Group runtime identity is immutable'); END;
CREATE TRIGGER group_bot_runtime_no_replace BEFORE INSERT ON group_bot_runtime
  WHEN EXISTS(SELECT 1 FROM group_bot_runtime WHERE group_id=NEW.group_id)
  BEGIN SELECT RAISE(ABORT,'Group runtime replacement is forbidden'); END;
CREATE TABLE bot_platform_pacing(
  id INTEGER PRIMARY KEY CHECK(id=1),min_interval_seconds INTEGER NOT NULL CHECK(min_interval_seconds BETWEEN 0 AND 3600)
);
CREATE TABLE platform_roles(
  user_id TEXT NOT NULL REFERENCES users(id),role TEXT NOT NULL CHECK(role IN ('group_operations','maintenance')),
  revision INTEGER NOT NULL CHECK(revision>0),active INTEGER NOT NULL CHECK(active IN (0,1)),
  updated_at TEXT NOT NULL,PRIMARY KEY(user_id,role)
);
CREATE TABLE group_service_grants(
  credential_hash TEXT NOT NULL CHECK(length(credential_hash)=64 AND credential_hash NOT GLOB '*[^a-f0-9]*'),
  group_id TEXT NOT NULL REFERENCES groups(id),purpose TEXT NOT NULL CHECK(purpose IN ('partner_read','group_name')),
  active INTEGER NOT NULL CHECK(active IN (0,1)),revision INTEGER NOT NULL CHECK(revision>0),
  updated_at TEXT NOT NULL,PRIMARY KEY(credential_hash,group_id,purpose)
);
CREATE TABLE group_migration_sources(
  source_id TEXT PRIMARY KEY,group_id TEXT NOT NULL REFERENCES groups(id),
  source_digest TEXT NOT NULL CHECK(length(source_digest)=64),created_at TEXT NOT NULL,
  UNIQUE(group_id,source_id)
);
CREATE TABLE group_legacy_browser_sources(
 namespace TEXT PRIMARY KEY CHECK(namespace IN ('rebuild_v2','python_board_v1')),
 source_id TEXT NOT NULL,group_id TEXT NOT NULL,
 FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TABLE group_original_privacy_sources(
 request_id TEXT PRIMARY KEY REFERENCES privacy_requests(id),user_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,
 source_id TEXT NOT NULL,group_id TEXT NOT NULL,identity_digest TEXT NOT NULL CHECK(length(identity_digest)=64),
 FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TABLE group_original_erasure_receipt_sources(
 request_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,group_id TEXT NOT NULL,
 identity_digest TEXT NOT NULL CHECK(length(identity_digest)=64),
 FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TRIGGER group_original_erasure_receipt_source_no_replace BEFORE INSERT ON group_original_erasure_receipt_sources
 WHEN EXISTS(SELECT 1 FROM group_original_erasure_receipt_sources WHERE request_id=NEW.request_id)
 BEGIN SELECT RAISE(ABORT,'Original erasure receipt source replacement is forbidden'); END;
CREATE TABLE group_original_music_map_sources(
 group_id TEXT NOT NULL,source_id TEXT NOT NULL,entity_type TEXT NOT NULL CHECK(entity_type IN ('shouts','shoutHistory','trend')),
 source_row_id TEXT NOT NULL,map_target_id TEXT NOT NULL,map_payload_digest TEXT NOT NULL,
 PRIMARY KEY(group_id,source_id,entity_type,source_row_id),
 FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TABLE group_original_privacy_reviews(
 request_id TEXT NOT NULL REFERENCES group_original_privacy_sources(request_id),
 receipt_scope TEXT NOT NULL,request_key TEXT NOT NULL,receipt_signature TEXT NOT NULL,
 note TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('completed','shared_review')),updated_at TEXT NOT NULL,
 PRIMARY KEY(request_id,receipt_scope,request_key)
);
CREATE TABLE group_original_import_sources(
 group_id TEXT NOT NULL,source_id TEXT NOT NULL,source_digest TEXT NOT NULL,manifest_json TEXT NOT NULL,
 PRIMARY KEY(group_id,source_digest),
 FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TRIGGER group_original_import_no_replace BEFORE INSERT ON group_original_import_sources
 WHEN EXISTS(SELECT 1 FROM group_original_import_sources WHERE group_id=NEW.group_id AND source_digest=NEW.source_digest)
 BEGIN SELECT RAISE(ABORT,'Original import source is immutable'); END;
CREATE TABLE group_original_login_sources(
 attempt_id TEXT PRIMARY KEY REFERENCES login_attempts(id) ON DELETE CASCADE,
 source_id TEXT NOT NULL,group_id TEXT NOT NULL,identity_digest TEXT NOT NULL CHECK(length(identity_digest)=64),
 FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TRIGGER group_original_login_no_replace BEFORE INSERT ON group_original_login_sources
 WHEN EXISTS(SELECT 1 FROM group_original_login_sources WHERE attempt_id=NEW.attempt_id)
 BEGIN SELECT RAISE(ABORT,'Original login source is immutable'); END;
CREATE TRIGGER group_original_login_no_update BEFORE UPDATE ON group_original_login_sources
 BEGIN SELECT RAISE(ABORT,'Original login source is immutable'); END;
CREATE TRIGGER group_original_login_no_delete BEFORE DELETE ON group_original_login_sources
 WHEN EXISTS(SELECT 1 FROM login_attempts WHERE id=OLD.attempt_id)
 BEGIN SELECT RAISE(ABORT,'Original login source requires its OAuth attempt'); END;
CREATE TABLE group_legacy_request_sources(
 user_id TEXT NOT NULL REFERENCES users(id),request_key TEXT NOT NULL,source_id TEXT NOT NULL,group_id TEXT NOT NULL,
 receipt_digest TEXT NOT NULL CHECK(length(receipt_digest)=64),
 PRIMARY KEY(user_id,request_key),
 FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TRIGGER group_legacy_browser_source_no_replace BEFORE INSERT ON group_legacy_browser_sources
 WHEN EXISTS(SELECT 1 FROM group_legacy_browser_sources WHERE namespace=NEW.namespace)
 BEGIN SELECT RAISE(ABORT,'Legacy browser source is immutable'); END;
CREATE TRIGGER group_legacy_request_source_no_replace BEFORE INSERT ON group_legacy_request_sources
 WHEN EXISTS(SELECT 1 FROM group_legacy_request_sources WHERE user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Legacy request source is immutable'); END;
CREATE TABLE group_music_document_sources(
  group_id TEXT NOT NULL,kind TEXT NOT NULL,position INTEGER NOT NULL,source_id TEXT NOT NULL,
  map_target_id TEXT NOT NULL,map_payload_digest TEXT NOT NULL,resource_id TEXT NOT NULL,
  PRIMARY KEY(group_id,kind,position),UNIQUE(kind,position),
  FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TABLE group_music_identity_sources(
  group_id TEXT NOT NULL,table_name TEXT NOT NULL,row_number INTEGER NOT NULL,source_id TEXT NOT NULL,
  map_target_id TEXT NOT NULL,map_payload_digest TEXT NOT NULL,payload_digest TEXT NOT NULL,
  PRIMARY KEY(group_id,table_name,row_number),UNIQUE(table_name,row_number),
  FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TRIGGER group_music_identity_source_no_replace BEFORE INSERT ON group_music_identity_sources
  WHEN EXISTS(SELECT 1 FROM group_music_identity_sources WHERE table_name=NEW.table_name AND row_number=NEW.row_number)
  BEGIN SELECT RAISE(ABORT,'Identity source replacement is forbidden'); END;
CREATE TABLE group_music_admin_operations(
  group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN('link','pin')),profile_id TEXT NOT NULL,
  history_id INTEGER,profile_revision INTEGER NOT NULL CHECK(profile_revision>=0),
  PRIMARY KEY(group_id,user_id,request_key),
  FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
  FOREIGN KEY(group_id,profile_id) REFERENCES music_profiles(group_id,id),
  CHECK(operation!='pin' OR history_id IS NOT NULL)
);
CREATE TABLE group_music_claim_authorities(
 group_id TEXT NOT NULL,claim_id TEXT NOT NULL,group_revision INTEGER NOT NULL,policy_revision INTEGER NOT NULL,
 authority TEXT NOT NULL CHECK(authority IN('member','admission')),authority_revision INTEGER NOT NULL,actor_id TEXT NOT NULL,role TEXT NOT NULL,
 PRIMARY KEY(group_id,claim_id),FOREIGN KEY(group_id,claim_id) REFERENCES music_claim_intents(group_id,id) ON DELETE CASCADE
);
CREATE TRIGGER group_music_claim_authority_identity BEFORE UPDATE OF group_id,claim_id ON group_music_claim_authorities
 WHEN NEW.group_id IS NOT OLD.group_id OR NEW.claim_id IS NOT OLD.claim_id BEGIN SELECT RAISE(ABORT,'Claim authority identity is immutable'); END;
CREATE TRIGGER group_music_claim_authority_no_replace BEFORE INSERT ON group_music_claim_authorities
 WHEN EXISTS(SELECT 1 FROM group_music_claim_authorities WHERE group_id=NEW.group_id AND claim_id=NEW.claim_id) BEGIN SELECT RAISE(ABORT,'Claim authority replacement is forbidden'); END;
CREATE TABLE group_music_claim_attempts(
 group_id TEXT NOT NULL REFERENCES groups(id),bucket TEXT NOT NULL CHECK(length(bucket)=67 AND substr(bucket,1,3)='qq:' AND substr(bucket,4) NOT GLOB '*[^a-f0-9]*'),
 created REAL NOT NULL CHECK(typeof(created) IN('real','integer') AND created>=0 AND created<=9007199254740991)
);
CREATE INDEX group_music_claim_attempt_bucket ON group_music_claim_attempts(group_id,bucket,created);
CREATE TRIGGER group_music_admin_operation_no_replace BEFORE INSERT ON group_music_admin_operations
  WHEN EXISTS(SELECT 1 FROM group_music_admin_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
  BEGIN SELECT RAISE(ABORT,'Music administration result replacement is forbidden'); END;
CREATE TRIGGER group_music_admin_operation_no_update BEFORE UPDATE ON group_music_admin_operations
  BEGIN SELECT RAISE(ABORT,'Music administration result identity is immutable'); END;
CREATE TRIGGER group_music_admin_operation_history_insert BEFORE INSERT ON group_music_admin_operations WHEN NEW.history_id IS NOT NULL AND
  ((NEW.operation='link' AND NOT EXISTS(SELECT 1 FROM music_ownership_history h WHERE h.group_id=NEW.group_id AND h.id=NEW.history_id AND h.profile_id=NEW.profile_id AND h.revision=NEW.profile_revision AND h.actor_ref='account:'||NEW.user_id)) OR
   (NEW.operation='pin' AND NOT EXISTS(SELECT 1 FROM music_pin_history h WHERE h.group_id=NEW.group_id AND h.id=NEW.history_id AND h.profile_id=NEW.profile_id AND h.revision=NEW.profile_revision AND h.actor_ref='account:'||NEW.user_id)))
  BEGIN SELECT RAISE(ABORT,'Music administration history must belong to the same group'); END;
CREATE TRIGGER group_music_document_source_no_replace BEFORE INSERT ON group_music_document_sources
  WHEN EXISTS(SELECT 1 FROM group_music_document_sources WHERE kind=NEW.kind AND position=NEW.position)
  BEGIN SELECT RAISE(ABORT,'Document source replacement is forbidden'); END;
CREATE TABLE group_shout_moderation_operations(
  group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,deletion_id INTEGER NOT NULL,
  PRIMARY KEY(group_id,user_id,request_key),
  FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
  FOREIGN KEY(group_id,deletion_id) REFERENCES music_shout_deletions(group_id,id)
);
CREATE TRIGGER group_shout_moderation_no_replace BEFORE INSERT ON group_shout_moderation_operations
 WHEN EXISTS(SELECT 1 FROM group_shout_moderation_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Moderation result replacement is forbidden'); END;
CREATE TRIGGER group_shout_moderation_no_update BEFORE UPDATE ON group_shout_moderation_operations
 BEGIN SELECT RAISE(ABORT,'Moderation result identity is immutable'); END;
CREATE TABLE group_catalog_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,action_id INTEGER NOT NULL,
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,action_id) REFERENCES music_catalog_actions(group_id,id)
);
CREATE TRIGGER group_catalog_operation_no_replace BEFORE INSERT ON group_catalog_operations
 WHEN EXISTS(SELECT 1 FROM group_catalog_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Catalog result replacement is forbidden'); END;
CREATE TRIGGER group_catalog_operation_no_update BEFORE UPDATE ON group_catalog_operations
 BEGIN SELECT RAISE(ABORT,'Catalog result identity is immutable'); END;
CREATE TABLE group_resource_ownership(
 table_name TEXT NOT NULL,resource_id TEXT NOT NULL,group_id TEXT NOT NULL REFERENCES groups(id),
 PRIMARY KEY(table_name,resource_id),UNIQUE(table_name,resource_id,group_id)
);
CREATE TRIGGER group_resource_owner_no_replace BEFORE INSERT ON group_resource_ownership
 WHEN EXISTS(SELECT 1 FROM group_resource_ownership WHERE table_name=NEW.table_name AND resource_id=NEW.resource_id)
 BEGIN SELECT RAISE(ABORT,'Resource ownership replacement is forbidden'); END;
CREATE TABLE group_anime_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN('create','edit','personal')),command TEXT NOT NULL,
 root_table TEXT,root_id TEXT,response_id TEXT NOT NULL,response_revision INTEGER NOT NULL CHECK(response_revision>=0),
 duplicate INTEGER NOT NULL CHECK(duplicate IN(0,1)),source_complete INTEGER NOT NULL CHECK(source_complete IN(0,1)),
 PRIMARY KEY(group_id,user_id,request_key),
 CHECK((operation='personal' AND command='sharing' AND root_table IS NULL AND root_id IS NULL) OR (root_table IS NOT NULL AND root_id IS NOT NULL)),
 CHECK((operation='create' AND command IN('import','manual') AND root_table='anime_entries' AND root_id=response_id)
  OR (operation='edit' AND command IN('source','metadata','song','remove-song','themes','link-music') AND root_table='anime_entries' AND root_id=response_id)
  OR (operation='personal' AND ((command='sharing' AND root_table IS NULL AND root_id IS NULL AND response_id=user_id)
    OR (command='watch' AND root_table='anime_entries' AND root_id=response_id) OR (command='skill' AND root_table='anime_songs' AND root_id=response_id)))),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(root_table,root_id,group_id) REFERENCES group_resource_ownership(table_name,resource_id,group_id)
);
CREATE TRIGGER group_anime_operation_no_replace BEFORE INSERT ON group_anime_operations
 WHEN EXISTS(SELECT 1 FROM group_anime_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Anime result replacement is forbidden'); END;
CREATE TRIGGER group_anime_operation_no_update BEFORE UPDATE ON group_anime_operations
 BEGIN SELECT RAISE(ABORT,'Anime result identity is immutable'); END;
CREATE TABLE group_request_result_scopes(
  user_id TEXT NOT NULL,request_key TEXT NOT NULL,
  scope_kind TEXT NOT NULL CHECK(scope_kind IN ('group','account','unresolved')),group_id TEXT REFERENCES groups(id),
  PRIMARY KEY(user_id,request_key),
  FOREIGN KEY(user_id,request_key) REFERENCES request_results(user_id,request_key) ON DELETE CASCADE,
  CHECK((scope_kind='group' AND group_id IS NOT NULL) OR (scope_kind!='group' AND group_id IS NULL))
);
CREATE TABLE group_request_results(
  group_id TEXT NOT NULL REFERENCES groups(id),user_id TEXT NOT NULL REFERENCES users(id),request_key TEXT NOT NULL,
  signature TEXT NOT NULL,response_json TEXT NOT NULL,response_status INTEGER NOT NULL,created_at TEXT NOT NULL,
  PRIMARY KEY(group_id,user_id,request_key)
);
CREATE TABLE group_bot_policy_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,result_revision INTEGER NOT NULL CHECK(result_revision>=0),
 command TEXT NOT NULL CHECK(command IN ('save','revert')),changed INTEGER NOT NULL CHECK(changed IN (0,1)),
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key)
);
CREATE TRIGGER group_bot_policy_operation_no_replace BEFORE INSERT ON group_bot_policy_operations
 WHEN EXISTS(SELECT 1 FROM group_bot_policy_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Bot policy result replacement is forbidden'); END;
CREATE TRIGGER group_bot_policy_operation_no_update BEFORE UPDATE ON group_bot_policy_operations
 BEGIN SELECT RAISE(ABORT,'Bot policy result identity is immutable'); END;
CREATE TABLE group_bot_retry_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,original_id INTEGER NOT NULL,queued_id INTEGER NOT NULL,
 PRIMARY KEY(group_id,user_id,request_key),CHECK(original_id!=queued_id),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,original_id) REFERENCES bot_outbox(group_id,id),
 FOREIGN KEY(group_id,queued_id) REFERENCES bot_outbox(group_id,id)
);
CREATE TRIGGER group_bot_retry_operation_no_replace BEFORE INSERT ON group_bot_retry_operations
 WHEN EXISTS(SELECT 1 FROM group_bot_retry_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Bot retry result replacement is forbidden'); END;
CREATE TRIGGER group_bot_retry_operation_no_update BEFORE UPDATE ON group_bot_retry_operations
 BEGIN SELECT RAISE(ABORT,'Bot retry result identity is immutable'); END;
CREATE TABLE group_activity_operations(
  group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,event_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('create','draft','arrangement','publish','remove','legacy_draft','registration','consent','lifecycle','attendance','onsite','rooms')),
  person_id TEXT,action TEXT,
  PRIMARY KEY(group_id,user_id,request_key),
  FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
  FOREIGN KEY(group_id,event_id) REFERENCES events(group_id,id),
  FOREIGN KEY(group_id,event_id,person_id) REFERENCES attendees(group_id,event_id,id),
  CHECK((operation='registration' AND action IS NOT NULL AND action IN ('signup','edit','confirm','split','withdraw','approve','reject')
      AND ((action='signup' AND person_id IS NULL) OR (action!='signup' AND person_id IS NOT NULL)))
    OR (operation='consent' AND action IS NOT NULL AND action IN ('accepted','declined','respond') AND person_id IS NOT NULL)
    OR (operation='lifecycle' AND action IS NOT NULL AND action IN ('pause','resume','formation','start','finish','cancel','archive','unarchive','remove') AND person_id IS NULL)
    OR (operation='attendance' AND action='change' AND person_id IS NOT NULL)
    OR (operation='onsite' AND action='add' AND person_id IS NULL)
    OR (operation NOT IN ('registration','consent','lifecycle','attendance','onsite') AND action IS NULL AND person_id IS NULL))
);
CREATE TABLE group_music_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,profile_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('selection','fields','contact','entries','shout')),music_epoch INTEGER NOT NULL CHECK(music_epoch>=0),
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,profile_id) REFERENCES music_profiles(group_id,id)
);
CREATE TRIGGER group_music_operation_no_replace BEFORE INSERT ON group_music_operations
 WHEN EXISTS(SELECT 1 FROM group_music_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Music result replacement is forbidden'); END;
CREATE TRIGGER group_music_operation_no_update BEFORE UPDATE ON group_music_operations
 BEGIN SELECT RAISE(ABORT,'Music result identity is immutable'); END;
CREATE TABLE group_playlist_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,event_id TEXT NOT NULL,
 command TEXT NOT NULL CHECK(command IN ('settings','add','import','edit','decide','remove','move','reply','copy')),
 song_id TEXT,attendee_id TEXT,source_event_id TEXT,
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,event_id) REFERENCES events(group_id,id),
 FOREIGN KEY(group_id,event_id,song_id) REFERENCES activity_songs(group_id,event_id,id),
 FOREIGN KEY(group_id,event_id,attendee_id) REFERENCES attendees(group_id,event_id,id),
 FOREIGN KEY(group_id,source_event_id) REFERENCES events(group_id,id),
 CHECK((command IN ('settings','copy') AND song_id IS NULL) OR (command NOT IN ('settings','copy') AND song_id IS NOT NULL)),
 CHECK((command='reply' AND attendee_id IS NOT NULL) OR (command!='reply' AND attendee_id IS NULL)),
 CHECK((command='copy' AND source_event_id IS NOT NULL AND source_event_id!=event_id) OR (command!='copy' AND source_event_id IS NULL))
);
CREATE TRIGGER group_playlist_operation_no_replace BEFORE INSERT ON group_playlist_operations
 WHEN EXISTS(SELECT 1 FROM group_playlist_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Playlist result replacement is forbidden'); END;
CREATE TRIGGER group_playlist_operation_no_update BEFORE UPDATE ON group_playlist_operations
 BEGIN SELECT RAISE(ABORT,'Playlist result identity is immutable'); END;
CREATE TABLE group_poll_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,poll_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('create','vote','manage')),action TEXT,
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,poll_id) REFERENCES time_polls(group_id,id),
 CHECK((operation='manage' AND action IS NOT NULL AND action IN ('close','extend','cancel','remove','bot_sync','bot_retry','finalize')) OR (operation!='manage' AND action IS NULL))
);
CREATE TRIGGER group_poll_operation_no_replace BEFORE INSERT ON group_poll_operations
 WHEN EXISTS(SELECT 1 FROM group_poll_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Poll result replacement is forbidden'); END;
CREATE TRIGGER group_poll_operation_no_update BEFORE UPDATE ON group_poll_operations
 BEGIN SELECT RAISE(ABORT,'Poll result identity is immutable'); END;
CREATE TRIGGER group_activity_operation_no_replace BEFORE INSERT ON group_activity_operations
  WHEN EXISTS(SELECT 1 FROM group_activity_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
  BEGIN SELECT RAISE(ABORT,'Activity result replacement is forbidden'); END;
CREATE TRIGGER group_activity_operation_no_update BEFORE UPDATE ON group_activity_operations
  BEGIN SELECT RAISE(ABORT,'Activity result identity is immutable'); END;
CREATE TABLE group_settlement_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,event_id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,event_id,version) REFERENCES settlement_history(group_id,event_id,version)
);
CREATE TRIGGER group_settlement_operation_no_replace BEFORE INSERT ON group_settlement_operations
 WHEN EXISTS(SELECT 1 FROM group_settlement_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Settlement result replacement is forbidden'); END;
CREATE TRIGGER group_settlement_operation_no_update BEFORE UPDATE ON group_settlement_operations
 BEGIN SELECT RAISE(ABORT,'Settlement result identity is immutable'); END;
CREATE TABLE group_finance_operations(
 group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,event_id TEXT NOT NULL,
 command TEXT NOT NULL CHECK(command IN ('record','report','accept','reject','withdraw','reverse','close','reopen')),target_id TEXT,
 PRIMARY KEY(group_id,user_id,request_key),
 FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
 FOREIGN KEY(group_id,event_id) REFERENCES events(group_id,id),
 CHECK((command IN ('close','reopen') AND target_id IS NULL) OR (command NOT IN ('close','reopen') AND target_id IS NOT NULL))
);
CREATE TRIGGER group_finance_operation_no_replace BEFORE INSERT ON group_finance_operations
 WHEN EXISTS(SELECT 1 FROM group_finance_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
 BEGIN SELECT RAISE(ABORT,'Finance result replacement is forbidden'); END;
CREATE TRIGGER group_finance_operation_no_update BEFORE UPDATE ON group_finance_operations
 BEGIN SELECT RAISE(ABORT,'Finance result identity is immutable'); END;
CREATE TRIGGER group_finance_operation_resource_check BEFORE INSERT ON group_finance_operations
 WHEN (NEW.command IN ('record','reverse') AND NOT EXISTS(SELECT 1 FROM finance_entries WHERE group_id=NEW.group_id AND event_id=NEW.event_id AND id=NEW.target_id))
 OR (NEW.command IN ('report','accept','reject','withdraw') AND NOT EXISTS(SELECT 1 FROM finance_reports WHERE group_id=NEW.group_id AND event_id=NEW.event_id AND id=NEW.target_id))
 BEGIN SELECT RAISE(ABORT,'Finance receipt requires the same group and resource'); END;
CREATE TABLE group_activity_authority_operations(
  group_id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,event_id TEXT NOT NULL,
  protocol TEXT NOT NULL CHECK(protocol IN ('delegation','claim','invitation','access')),
  action TEXT NOT NULL,item_id TEXT,request_scope TEXT NOT NULL CHECK(length(request_scope)=64 AND request_scope NOT GLOB '*[^a-f0-9]*'),
  PRIMARY KEY(group_id,user_id,request_key),
  FOREIGN KEY(group_id,user_id,request_key) REFERENCES group_request_results(group_id,user_id,request_key),
  FOREIGN KEY(group_id,event_id) REFERENCES events(group_id,id),
  CHECK((protocol='delegation' AND action IN ('invite','accept','revoke-invitation','revoke-role') AND item_id IS NOT NULL)
    OR (protocol='claim' AND action IN ('issue','request','approve','reject','revoke') AND item_id IS NOT NULL)
    OR (protocol='invitation' AND ((action='issue' AND item_id IS NULL) OR (action='accept' AND item_id IS NOT NULL)))
    OR (protocol='access' AND action='accept' AND item_id IS NULL))
);
CREATE TRIGGER group_activity_authority_operation_no_replace BEFORE INSERT ON group_activity_authority_operations
  WHEN EXISTS(SELECT 1 FROM group_activity_authority_operations WHERE group_id=NEW.group_id AND user_id=NEW.user_id AND request_key=NEW.request_key)
  BEGIN SELECT RAISE(ABORT,'Activity authority result replacement is forbidden'); END;
CREATE TRIGGER group_activity_authority_operation_no_update BEFORE UPDATE ON group_activity_authority_operations
  BEGIN SELECT RAISE(ABORT,'Activity authority result identity is immutable'); END;
CREATE TRIGGER group_activity_authority_operation_resource_check BEFORE INSERT ON group_activity_authority_operations
  WHEN (NEW.protocol='delegation' AND NEW.action IN ('invite','accept','revoke-invitation') AND NOT EXISTS(
    SELECT 1 FROM management_invitations WHERE group_id=NEW.group_id AND event_id=NEW.event_id AND id=NEW.item_id))
  OR (NEW.protocol='delegation' AND NEW.action='revoke-role' AND NOT EXISTS(
    SELECT 1 FROM event_audit a JOIN group_request_results r ON r.group_id=a.group_id AND r.user_id=NEW.user_id AND r.request_key=NEW.request_key
    WHERE a.group_id=NEW.group_id AND a.event_id=NEW.event_id AND a.action='cohost_removed' AND a.version=json_extract(r.response_json,'$.revision')
      AND EXISTS(SELECT 1 FROM json_each(a.before_json,'$.roles') WHERE json_extract(value,'$.id')=NEW.item_id)))
  OR (NEW.protocol='claim' AND NOT EXISTS(SELECT 1 FROM attendee_claims WHERE group_id=NEW.group_id AND event_id=NEW.event_id AND id=NEW.item_id))
  OR (NEW.protocol='invitation' AND NEW.action='accept' AND NOT EXISTS(SELECT 1 FROM attendees WHERE group_id=NEW.group_id AND event_id=NEW.event_id AND id=NEW.item_id))
  OR (NEW.protocol='access' AND NOT EXISTS(SELECT 1 FROM event_access WHERE group_id=NEW.group_id AND event_id=NEW.event_id AND user_id=NEW.user_id))
  BEGIN SELECT RAISE(ABORT,'Activity authority receipt requires the same group and resource'); END;
CREATE TABLE group_isolation_migration(
  id INTEGER PRIMARY KEY CHECK(id=1),source_digest TEXT NOT NULL,report_json TEXT NOT NULL,created_at TEXT NOT NULL
);
CREATE TRIGGER group_identity_immutable BEFORE UPDATE OF id ON groups
  WHEN NEW.id IS NOT OLD.id BEGIN SELECT RAISE(ABORT,'Group identity is immutable'); END;
CREATE TRIGGER group_identity_no_delete BEFORE DELETE ON groups
  BEGIN SELECT RAISE(ABORT,'Groups require archival, not deletion'); END;
CREATE TRIGGER group_membership_no_move BEFORE UPDATE OF group_id,user_id ON group_memberships
  WHEN NEW.group_id IS NOT OLD.group_id OR NEW.user_id IS NOT OLD.user_id
  BEGIN SELECT RAISE(ABORT,'Membership identity is immutable'); END;
CREATE TRIGGER group_membership_no_delete BEFORE DELETE ON group_memberships
  BEGIN SELECT RAISE(ABORT,'Memberships require revocation, not deletion'); END;
CREATE TRIGGER group_service_grant_no_delete BEFORE DELETE ON group_service_grants
  BEGIN SELECT RAISE(ABORT,'Service grants require revocation, not deletion'); END;
CREATE TRIGGER group_member_profile_no_move BEFORE UPDATE OF group_id,user_id ON group_member_profiles
  WHEN NEW.group_id IS NOT OLD.group_id OR NEW.user_id IS NOT OLD.user_id
  BEGIN SELECT RAISE(ABORT,'Group profile identity is immutable'); END;
CREATE TRIGGER group_settings_no_move BEFORE UPDATE OF group_id ON group_settings
  WHEN NEW.group_id IS NOT OLD.group_id BEGIN SELECT RAISE(ABORT,'Group settings identity is immutable'); END;
CREATE TRIGGER group_result_no_move BEFORE UPDATE OF group_id,user_id,request_key ON group_request_results
  WHEN NEW.group_id IS NOT OLD.group_id OR NEW.user_id IS NOT OLD.user_id OR NEW.request_key IS NOT OLD.request_key
  BEGIN SELECT RAISE(ABORT,'Group result identity is immutable'); END;
CREATE TRIGGER group_membership_closed_account BEFORE INSERT ON group_memberships
  WHEN EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=NEW.user_id)
  BEGIN SELECT RAISE(ABORT,'Account is closed'); END;
CREATE TRIGGER group_membership_closed_account_update BEFORE UPDATE ON group_memberships
  WHEN NEW.status='active' AND EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=NEW.user_id)
  BEGIN SELECT RAISE(ABORT,'Account is closed'); END;
CREATE TRIGGER group_membership_account_erasure AFTER INSERT ON privacy_requests BEGIN
  INSERT INTO group_membership_history(group_id,user_id,revision,actor_ref,before_json,after_json,created_at)
    SELECT group_id,user_id,revision+1,'privacy:'||NEW.id,
      json_object('role',role,'status',status,'revision',revision),
      json_object('role',role,'status','left','revision',revision+1),NEW.created_at
    FROM group_memberships WHERE user_id=NEW.user_id AND status!='left';
  UPDATE group_memberships SET status='left',revision=revision+1,updated_at=NEW.created_at
    WHERE user_id=NEW.user_id AND status!='left';
  DELETE FROM group_member_profile_history WHERE user_id=NEW.user_id;
  DELETE FROM group_member_profiles WHERE user_id=NEW.user_id;
  UPDATE platform_roles SET active=0,revision=revision+1,updated_at=NEW.created_at WHERE user_id=NEW.user_id AND active=1;
END;
` + revisionGuards + originalOutboxSchema;

export const groupDeliveryGuards = `
CREATE TRIGGER bot_outbox_destination_immutable BEFORE UPDATE OF target,channel,recipient_user_id ON bot_outbox
  WHEN NEW.target IS NOT OLD.target OR NEW.channel IS NOT OLD.channel OR
    (NEW.recipient_user_id IS NOT OLD.recipient_user_id AND NOT(NEW.recipient_user_id IS NULL
      AND EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=OLD.recipient_user_id)))
  BEGIN SELECT RAISE(ABORT,'Delivery destination is immutable'); END;
`;

/** Installed after rebuilding the owned tables. Content revisions never revoke grants. */
export const groupActivityAuthoritySchema = `
CREATE TABLE group_activity_authority(
  group_id TEXT NOT NULL,event_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),
  PRIMARY KEY(group_id,event_id),FOREIGN KEY(group_id,event_id) REFERENCES events(group_id,id)
);
INSERT INTO group_activity_authority SELECT group_id,id,1 FROM events;
CREATE TRIGGER group_activity_authority_monotonic BEFORE UPDATE ON group_activity_authority
  WHEN NEW.revision<=OLD.revision OR NEW.group_id IS NOT OLD.group_id OR NEW.event_id IS NOT OLD.event_id
  BEGIN SELECT RAISE(ABORT,'Activity authority identity and revision are immutable'); END;
CREATE TRIGGER group_activity_authority_no_replace BEFORE INSERT ON group_activity_authority
  WHEN EXISTS(SELECT 1 FROM group_activity_authority WHERE group_id=NEW.group_id AND event_id=NEW.event_id)
  BEGIN SELECT RAISE(ABORT,'Activity authority replacement is forbidden'); END;
CREATE TRIGGER group_activity_authority_no_delete BEFORE DELETE ON group_activity_authority
  BEGIN SELECT RAISE(ABORT,'Activity authority requires revocation, not deletion'); END;
CREATE TRIGGER events_initialize_authority AFTER INSERT ON events BEGIN
  INSERT INTO group_activity_authority VALUES(NEW.group_id,NEW.id,1);
END;
CREATE TRIGGER events_owner_authority AFTER UPDATE OF owner_id ON events
  WHEN NEW.owner_id IS NOT OLD.owner_id BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=NEW.group_id AND event_id=NEW.id;
END;
CREATE TRIGGER events_access_authority AFTER UPDATE OF invite_token ON events
  WHEN NEW.invite_token IS NOT OLD.invite_token BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=NEW.group_id AND event_id=NEW.id;
END;
` + ['event_roles','event_access','management_invitations','attendee_claims'].map(table => `
CREATE TRIGGER ${table}_authority_insert AFTER INSERT ON ${table} BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=NEW.group_id AND event_id=NEW.event_id;
END;
CREATE TRIGGER ${table}_authority_update AFTER UPDATE ON ${table} BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=NEW.group_id AND event_id=NEW.event_id;
END;
CREATE TRIGGER ${table}_authority_delete AFTER DELETE ON ${table} BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=OLD.group_id AND event_id=OLD.event_id;
END;
`).join('') + `
CREATE TRIGGER attendees_invitation_authority_insert AFTER INSERT ON attendees WHEN NEW.invitation_token IS NOT NULL BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=NEW.group_id AND event_id=NEW.event_id;
END;
CREATE TRIGGER attendees_invitation_authority_update AFTER UPDATE OF invitation_token,status,manager_id ON attendees
  WHEN NEW.invitation_token IS NOT OLD.invitation_token OR
    ((NEW.invitation_token IS NOT NULL OR OLD.invitation_token IS NOT NULL) AND (NEW.status IS NOT OLD.status OR NEW.manager_id IS NOT OLD.manager_id)) BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=NEW.group_id AND event_id=NEW.event_id;
END;
CREATE TRIGGER attendees_invitation_authority_delete AFTER DELETE ON attendees WHEN OLD.invitation_token IS NOT NULL BEGIN
  UPDATE group_activity_authority SET revision=revision+1 WHERE group_id=OLD.group_id AND event_id=OLD.event_id;
END;
`;

export const groupAppendOnlyTables = [
  ...originalOutboxAppendOnlyTables,
  'group_legacy_browser_sources', 'group_legacy_request_sources', 'group_original_import_sources', 'group_original_privacy_sources', 'group_original_erasure_receipt_sources', 'group_original_music_map_sources', 'group_original_privacy_reviews',
  'group_history', 'group_membership_history', 'group_settings_history', 'group_bot_binding_history', 'group_delivery_contracts',
  'group_migration_sources', 'group_music_document_sources', 'group_music_identity_sources', 'group_music_profile_sources', 'group_operation_security', 'group_wallpaper_legacy_sources', 'account_erasure_authorities', 'group_erasure_authorities', 'group_erasure_resources', 'group_erasure_results', 'group_resource_ownership', 'music_shout_deletions', 'group_isolation_migration',
] as const;

/** Source-map rows are platform records; only frozen document provenance may update them. */
export const groupMusicShoutsErasureTrigger = `
CREATE TRIGGER group_shout_deletion_no_replace BEFORE INSERT ON music_shout_deletions
 WHEN EXISTS(SELECT 1 FROM music_shout_deletions WHERE id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Moderation audit replacement is forbidden'); END;
CREATE TRIGGER music_shouts_erasure AFTER UPDATE OF erased_at ON music_profiles
 WHEN NEW.erased_at IS NOT NULL BEGIN
  UPDATE migration_map SET status='erased' WHERE source='music' AND EXISTS(
   SELECT 1 FROM group_music_document_sources x JOIN music_documents d ON d.group_id=x.group_id AND d.kind=x.kind AND d.position=x.position
    JOIN music_shouts s ON s.group_id=d.group_id AND s.id=json_extract(d.payload_json,'$.id')
   WHERE x.group_id=NEW.group_id AND s.profile_id=NEW.id AND x.resource_id=s.id AND d.kind IN ('shouts','shoutHistory')
    AND x.kind=migration_map.entity_type AND CAST(x.position AS TEXT)=migration_map.source_id
    AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest);
  DELETE FROM music_documents WHERE group_id=NEW.group_id AND kind IN ('shouts','shoutHistory')
   AND json_extract(payload_json,'$.id') IN (SELECT id FROM music_shouts WHERE group_id=NEW.group_id AND profile_id=NEW.id);
  DELETE FROM music_shouts WHERE group_id=NEW.group_id AND profile_id=NEW.id;
  DELETE FROM music_shout_authors WHERE group_id=NEW.group_id AND profile_id=NEW.id;
 END;
`;

export const groupMusicCatalogGuards = `
CREATE TRIGGER group_catalog_action_no_replace BEFORE INSERT ON music_catalog_actions
 WHEN EXISTS(SELECT 1 FROM music_catalog_actions WHERE id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Catalog audit replacement is forbidden'); END;
`;
export const groupMusicErasureGuards = `
CREATE TRIGGER group_profile_erasure_insert BEFORE INSERT ON music_profiles
 WHEN (NEW.erased_at IS NULL OR NEW.user_id IS NOT NULL) AND (
  EXISTS(SELECT 1 FROM music_profiles WHERE group_id=NEW.group_id AND id=NEW.id AND erased_at IS NOT NULL) OR
  EXISTS(SELECT 1 FROM group_erasure_resources WHERE group_id=NEW.group_id AND table_name='music_profiles' AND resource_id=NEW.id))
 BEGIN SELECT RAISE(ABORT,'Erased profile cannot be restored'); END;
CREATE TRIGGER group_profile_erasure_update BEFORE UPDATE ON music_profiles
 WHEN (NEW.erased_at IS NULL OR NEW.user_id IS NOT NULL) AND (
  OLD.erased_at IS NOT NULL OR
  EXISTS(SELECT 1 FROM group_erasure_resources WHERE group_id=NEW.group_id AND table_name='music_profiles' AND resource_id=NEW.id))
 BEGIN SELECT RAISE(ABORT,'Erased profile cannot be restored'); END;
`;
export const groupAppearanceGuards=`
CREATE TRIGGER group_appearance_action_no_replace BEFORE INSERT ON appearance_actions
 WHEN EXISTS(SELECT 1 FROM appearance_actions WHERE id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'Appearance audit replacement is forbidden'); END;
`;
