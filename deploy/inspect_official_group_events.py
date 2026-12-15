#!/usr/bin/env python3
"""Read-only, bounded official membership observations; never export QQ identities."""
import argparse
import json
import os
from pathlib import Path
import sqlite3
from urllib.parse import quote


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
        meta = db.execute('SELECT version,client_id FROM observation_meta WHERE id=1').fetchone()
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
                # Mirrors site identity scoping; no UnionID/nickname matching.
                counts['matched'] = counts['pending'] = 0
                for row in db.execute('SELECT subject FROM observation_identities WHERE conflict=0'):
                    user = current.execute("SELECT user_id FROM external_identities WHERE provider='qq' AND client_id=? AND subject=?", (meta['client_id'], row['subject'])).fetchone()
                    matched = bool(user and not current.execute('SELECT 1 FROM privacy_requests WHERE user_id=?', (user[0],)).fetchone())
                    counts['matched' if matched else 'pending'] += 1
                counts['lookup_unavailable'] = False
            except sqlite3.Error:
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
