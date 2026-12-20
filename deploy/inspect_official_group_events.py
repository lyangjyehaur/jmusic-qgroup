#!/usr/bin/env python3
"""Read-only, bounded official membership observations; never export QQ identities."""
import argparse
import hashlib
import hmac
import json
import os
from pathlib import Path
import sqlite3
from urllib.parse import quote


def identity_group(current, meta):
    if not current.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").fetchone():
        return None
    versions = current.execute('SELECT version,baseline FROM rebuild_schema').fetchall()
    if versions != [(22, '8da877857f163853c449474e168534e2e493121b')]:
        raise ValueError('Unsupported grouped observation source')
    def matches(platform):
        message = json.dumps([meta['app_id'], meta['client_id'], platform], ensure_ascii=False, separators=(',', ':')).encode()
        return hmac.new(meta['salt'].encode(), message, hashlib.sha256).hexdigest()[:24] == meta['group_ref']
    originals = current.execute("SELECT g.id FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id JOIN groups g ON g.id=s.group_id WHERE b.namespace='rebuild_v2' AND g.status='active'").fetchall()
    if current.execute('SELECT count(*) FROM groups').fetchone()[0] == 1 and len(originals) == 1:
        binding = current.execute("SELECT app_id,platform_group_id,status FROM group_bot_bindings WHERE group_id=? AND provider='qq'", (originals[0][0],)).fetchone()
        if not binding or binding[0] == meta['app_id'] and binding[2] == 'active' and matches(binding[1]):
            return None
    bindings = current.execute("SELECT b.group_id,b.platform_group_id FROM group_bot_bindings b JOIN groups g ON g.id=b.group_id WHERE b.provider='qq' AND b.app_id=? AND b.status='active' AND g.status='active'", (meta['app_id'],)).fetchall()
    groups = [row[0] for row in bindings if matches(row[1])]
    if len(groups) != 1:
        raise ValueError('Observation source requires its own active binding')
    return groups[0]


def inspect(path, limit=100, before=None, site=None):
    path = Path(path)
    stat = path.lstat()
    if not path.is_absolute() or not path.is_file() or path.is_symlink() or stat.st_mode & 0o077 or stat.st_uid != os.getuid():
        raise ValueError('Observation database must be an existing private absolute regular file')
    if not 1 <= limit <= 200 or before is not None and before < 1:
        raise ValueError('Invalid observation page')
    db = sqlite3.connect('file:' + quote(str(path)) + '?mode=ro', uri=True, timeout=0.1)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA query_only=ON')
    try:
        db.execute('BEGIN')
        meta = db.execute('SELECT version,app_id,client_id,group_ref,salt FROM observation_meta WHERE id=1').fetchone()
        if not meta or meta['version'] != 1:
            raise ValueError('Unsupported observation schema')
        source = dict(db.execute('SELECT connected,gap,reconciliation_required,sequence,updated_at,failures FROM observation_source WHERE id=1').fetchone())
        events = [dict(row) for row in db.execute('SELECT id,event_type,group_ref,member_ref,event_at,first_at,last_at,receipts,conflicting_receipts,outcome,reason,identity_present FROM observation_events WHERE id<? ORDER BY id DESC LIMIT ?', (before or 9223372036854775807, limit))]
        counts = dict(db.execute('SELECT count(*) total,coalesce(sum(conflict),0) conflicts FROM observation_identities').fetchone())
        counts.update(matched=None, pending=None, lookup_unavailable=bool(site))
        if site:
            current = sqlite3.connect('file:' + quote(str(Path(site))) + '?mode=ro', uri=True, timeout=0.1)
            try:
                current.execute('PRAGMA query_only=ON')
                current.execute('BEGIN')
                group = identity_group(current, meta)
                # Mirrors site identity scoping; no UnionID/nickname matching.
                counts['matched'] = counts['pending'] = 0
                for row in db.execute('SELECT subject FROM observation_identities WHERE conflict=0'):
                    user = current.execute("SELECT user_id FROM external_identities WHERE provider='qq' AND client_id=? AND subject=?", (meta['client_id'], row['subject'])).fetchone()
                    member = user and (group is None or current.execute("SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=? AND status='active'", (group, user[0])).fetchone())
                    matched = bool(member and not current.execute('SELECT 1 FROM privacy_requests WHERE user_id=?', (user[0],)).fetchone())
                    counts['matched' if matched else 'pending'] += 1
                counts['lookup_unavailable'] = False
            except (sqlite3.Error, ValueError):
                counts.update(matched=None, pending=None, lookup_unavailable=True)
            finally:
                current.close()
        probes = [dict(row) for row in db.execute('SELECT * FROM observation_probes ORDER BY kind')]
        return dict(read_only=True, enforcement=False, source=source, probes=probes, events=events, identities=counts, next_before=events[-1]['id'] if len(events) == limit else None)
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database', required=True)
    parser.add_argument('--site-database')
    parser.add_argument('--limit', type=int, default=100)
    parser.add_argument('--before', type=int)
    args = parser.parse_args()
    try:
        print(json.dumps(inspect(args.database, args.limit, args.before, args.site_database), ensure_ascii=False))
    except (OSError, ValueError, sqlite3.Error):
        print(json.dumps({'read_only': True, 'available': False, 'error': 'Observation lookup unavailable'}))
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
