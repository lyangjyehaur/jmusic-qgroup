"""Sanitize an isolated SQLite copy; never open production storage here."""
import json
import re
import secrets


def quote(name):
    return '"' + name.replace('"', '""') + '"'


def sanitize(db):
    db.execute('PRAGMA foreign_keys=ON')
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    # System receipt scopes are append-only too. Only the disposable copy may
    # remove credentials/receipts; restore every original trigger afterwards.
    triggers = db.execute("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND (upper(sql) LIKE '%BEFORE UPDATE%' OR upper(sql) LIKE '%BEFORE DELETE%')").fetchall()
    for name, _ in triggers:
        db.execute('DROP TRIGGER ' + quote(name))
    roots = set('browser_accounts browser_sessions visitor_sessions admin_sessions auth_requests login_attempts qq_attempts device_links music_claim_attempts music_claim_intents music_profile_receipts request_results bot_outbox bot_runtime group_login_admissions group_music_claim_authorities group_music_claim_attempts'.split()) & tables
    children = {t: set() for t in tables}
    for table in tables:
        for fk in db.execute('PRAGMA foreign_key_list(' + quote(table) + ')'):
            if fk[2] in children:
                children[fk[2]].add(table)
    selected = set()
    def select(table):
        if table in selected:
            return
        selected.add(table)
        for child in children[table]:
            select(child)
    for table in roots:
        select(table)
    # DEFERRED checks also support cycles, while the final FK check remains mandatory.
    db.execute('PRAGMA defer_foreign_keys=ON')
    removed = []
    done = set()
    def clear(table):
        if table in done:
            return
        done.add(table)
        for child in sorted(children[table] & selected):
            clear(child)
        count = db.execute('SELECT count(*) FROM ' + quote(table)).fetchone()[0]
        db.execute('DELETE FROM ' + quote(table))
        removed.append({'table': table, 'rows': count})
    for table in sorted(selected):
        clear(table)
    rotated = []
    for table, column in [('users', 'token_hash'), ('events', 'invite_token'), ('attendees', 'invitation_token'), ('attendee_claims', 'token'), ('management_invitations', 'token')]:
        if table not in tables:
            continue
        for (rowid,) in db.execute('SELECT rowid FROM ' + quote(table) + ' WHERE ' + quote(column) + ' IS NOT NULL').fetchall():
            db.execute('UPDATE ' + quote(table) + ' SET ' + quote(column) + '=? WHERE rowid=?', (secrets.token_hex(32), rowid))
        rotated.append(table + '.' + column)
    if 'music_legacy_profiles' in tables:
        db.execute("UPDATE music_legacy_profiles SET pin_hash=''")
        rotated.append('music_legacy_profiles.pin_hash')
    def redact(value):
        if isinstance(value, dict):
            return {k: '' if any(part in k.lower() for part in ('token', 'password', 'secret', 'credential')) or k.lower() in ('pin', 'pinhash', 'pin_hash', 'pinproof', 'pin_proof') else redact(v) for k, v in value.items()}
        if isinstance(value, list):
            return [redact(v) for v in value]
        if isinstance(value, str) and value.startswith(('{', '[')):
            try:
                parsed = json.loads(value)
                cleaned = redact(parsed)
                return json.dumps(cleaned, ensure_ascii=False) if parsed != cleaned else value
            except ValueError:
                pass
        return value
    # Keep exact immutable-history trigger SQL; remove only on this disposable copy.
    redacted = 0
    for table in sorted(tables - {'privacy_receipts', 'group_erasure_results'}):
        columns = [r[1] for r in db.execute('PRAGMA table_info(' + quote(table) + ')') if r[1].endswith('_json')]
        for column in columns:
            for rowid, raw in db.execute('SELECT rowid,' + quote(column) + ' FROM ' + quote(table)).fetchall():
                try:
                    parsed = json.loads(raw)
                except (ValueError, TypeError):
                    continue
                cleaned = redact(parsed)
                if cleaned != parsed:
                    db.execute('UPDATE ' + quote(table) + ' SET ' + quote(column) + '=? WHERE rowid=?', (json.dumps(cleaned, ensure_ascii=False), rowid))
                    redacted += 1
    for _, sql in triggers:
        db.execute(sql)
    disabled = []
    for table in ('events', 'time_polls'):
        if table in tables:
            db.execute('UPDATE ' + quote(table) + ' SET bot_enabled=0')
            disabled.append(table)
    db.commit()
    db.execute('VACUUM')
    if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or db.execute('PRAGMA foreign_key_check').fetchone() is not None:
        raise RuntimeError('Sanitized snapshot integrity/FK check failed')
    return {'removedTables': removed, 'credentialsReplaced': True, 'rotatedColumns': rotated, 'redactedHistoryRows': redacted, 'deliveryDisabled': True, 'disabledBotTables': disabled}
