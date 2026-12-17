/** Original outbox bytes remain in bot_outbox. These records establish their
 * immutable origin and the explicitly reviewed binding used at handover. */
export const originalOutboxIdentityColumns = ['id','event_id','poll_id','kind','dedupe_key','channel','target','payload_json','due_at','recipient_user_id','created_at'] as const;
export function originalOutboxIdentitySQL(alias:string) {
 if(!/^[a-z_]+$/i.test(alias))throw Error('Invalid outbox identity alias');
 return 'json_object('+originalOutboxIdentityColumns.map(key=>"'"+key+"',"+alias+'.'+key).join(',')+')';
}
export const originalOutboxSchema = `
CREATE TABLE group_original_bot_sources(
 group_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,source_digest TEXT NOT NULL,
 config_json TEXT NOT NULL,deployment_group TEXT NOT NULL,
 UNIQUE(group_id,source_id),FOREIGN KEY(group_id,source_id) REFERENCES group_migration_sources(group_id,source_id)
);
CREATE TABLE group_original_outbox_sources(
 group_id TEXT NOT NULL,outbox_id INTEGER NOT NULL,source_id TEXT NOT NULL,intent_json TEXT NOT NULL CHECK(json_valid(intent_json)),
 PRIMARY KEY(group_id,outbox_id),FOREIGN KEY(group_id,source_id) REFERENCES group_original_bot_sources(group_id,source_id),
 FOREIGN KEY(group_id,outbox_id) REFERENCES bot_outbox(group_id,id)
);
CREATE TABLE group_original_bot_handovers(
 group_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,source_digest TEXT NOT NULL,
 provider TEXT NOT NULL DEFAULT 'qq' CHECK(provider='qq'),app_id TEXT NOT NULL,platform_group_id TEXT NOT NULL,binding_revision INTEGER NOT NULL,
 actor_ref TEXT NOT NULL,created_at TEXT NOT NULL,
 FOREIGN KEY(group_id,source_id) REFERENCES group_original_bot_sources(group_id,source_id),
 FOREIGN KEY(group_id,provider,binding_revision) REFERENCES group_bot_binding_history(group_id,provider,revision)
);
CREATE TABLE group_original_delivery_adoptions(
 group_id TEXT NOT NULL,outbox_id INTEGER NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(group_id,outbox_id),FOREIGN KEY(group_id,outbox_id) REFERENCES group_original_outbox_sources(group_id,outbox_id),
 FOREIGN KEY(group_id) REFERENCES group_original_bot_handovers(group_id),
 FOREIGN KEY(group_id,outbox_id) REFERENCES group_delivery_contracts(group_id,outbox_id)
);
`;
export const originalOutboxSourceTrigger = `
CREATE TRIGGER group_original_outbox_source_insert AFTER INSERT ON bot_outbox
 WHEN EXISTS(SELECT 1 FROM group_original_bot_sources s JOIN group_legacy_browser_sources b
  ON b.source_id=s.source_id AND b.group_id=s.group_id WHERE b.namespace='rebuild_v2' AND s.group_id=NEW.group_id)
 AND CASE WHEN json_valid(NEW.payload_json) THEN json_type(NEW.payload_json,'$._group_delivery') IS NULL ELSE 1 END
 BEGIN
  INSERT INTO group_original_outbox_sources SELECT NEW.group_id,NEW.id,s.source_id,${originalOutboxIdentitySQL('NEW')}
   FROM group_original_bot_sources s WHERE s.group_id=NEW.group_id;
 END;
`;
export const originalOutboxAppendOnlyTables = ['group_original_bot_sources','group_original_outbox_sources','group_original_bot_handovers','group_original_delivery_adoptions'] as const;
