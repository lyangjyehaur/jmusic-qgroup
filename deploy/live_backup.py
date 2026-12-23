"""Consistent, verified snapshots for the independent live-monitor database."""
import hashlib
import os
from pathlib import Path
import sqlite3
import stat


def digest(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def inspect(path):
    with sqlite3.connect(Path(path).as_uri() + '?mode=ro', uri=True, timeout=10) as db:
        db.execute('PRAGMA query_only=ON')
        if db.execute('PRAGMA integrity_check').fetchone() != ('ok',) or db.execute('PRAGMA foreign_key_check').fetchone():
            raise ValueError('Live snapshot integrity failed')
        if db.execute('SELECT version FROM live_schema').fetchall() != [(2,)]:
            raise ValueError('Unsupported live snapshot schema')
        tables = ('live_rooms', 'live_receipts', 'live_notifications', 'live_bot_outbox', 'live_lease')
        counts = {table: db.execute('SELECT count(*) FROM ' + table).fetchone()[0] for table in tables}
        delivery = [list(row) for row in db.execute('SELECT status,request_started,count(*) FROM live_bot_outbox GROUP BY status,request_started ORDER BY status,request_started')]
        return {'schema': 2, 'counts': counts, 'deliveryStates': delivery}


def capture(source, target, owner):
    source, target = Path(source), Path(target)
    info = source.lstat()
    if source.resolve() != source or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != owner or stat.S_IMODE(info.st_mode) != 0o600:
        raise ValueError('Private independent live storage required')
    if target.exists() or target.resolve() == source:
        raise ValueError('New independent live snapshot required')
    fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(fd)
    with sqlite3.connect(source.as_uri() + '?mode=ro', uri=True, timeout=10) as live, sqlite3.connect(target) as copy:
        live.execute('PRAGMA query_only=ON')
        live.backup(copy)
        if copy.execute('PRAGMA journal_mode=DELETE').fetchone() != ('delete',):
            raise ValueError('Live snapshot contains an external journal')
    target.chmod(0o600)
    result = inspect(target)
    return {'state': 'captured', 'file': target.name, 'sha256': digest(target), **result}


def verify(folder, record, stem):
    if record.get('state') != 'captured' or record.get('file') != stem + '.live.sqlite3':
        raise ValueError('Live snapshot member differs')
    path = Path(folder) / record['file']
    info = path.lstat()
    if path.resolve() != path or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or stat.S_IMODE(info.st_mode) != 0o600 or digest(path) != record.get('sha256'):
        raise ValueError('Live snapshot bytes or permissions differ')
    actual = inspect(path)
    if any(actual[key] != record.get(key) for key in ('schema', 'counts', 'deliveryStates')):
        raise ValueError('Live snapshot state differs')
    return path
