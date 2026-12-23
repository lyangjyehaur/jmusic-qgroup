#!/usr/bin/env python3
"""Capture a native database/media/authority pair with a pinned scoped verifier.

The caller supplies a private, externally pinned configuration. Failed pairs
remain in their private stage; only a verified complete pair is published.
"""
import argparse
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import sqlite3
import stat
import subprocess
import tarfile
import tempfile
import time
from datetime import datetime, timezone
try:
    from live_backup import capture as capture_live, verify as verify_live
except ModuleNotFoundError:
    from deploy.live_backup import capture as capture_live, verify as verify_live


def digest(path):
    result = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def private_json(path, value):
    with Path(path).open('x') as stream:
        json.dump(value, stream, separators=(',', ':'))
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())
    Path(path).chmod(0o600)


def private_file(path):
    path = Path(path)
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600 or path.resolve() != path:
        raise ValueError('Private independent canonical file required')
    return path


def inventory(root):
    root = Path(root)
    if not root.is_dir() or root.is_symlink():
        raise ValueError('Independent source directory required')
    rows = {}
    for path in [root, *sorted(root.rglob('*'))]:
        info = path.lstat()
        if path.is_symlink() or not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)):
            raise ValueError('Source contains an alias or special entry')
        rows[str(path.relative_to(root))] = (info.st_mode, info.st_size if path.is_file() else 0,
                                            digest(path) if path.is_file() else None)
    return rows


def prune_complete_pairs(folder, newest, now=None):
    """Keep the existing 14-pair/14-day policy; never prune failed stages.

    Only complete pairs whose names, independent members and recorded hashes
    still agree are eligible. Preserve a small deletion receipt before removal.
    """
    now = time.time() if now is None else now
    markers = sorted(folder.glob('kanban-*.complete.json'), reverse=True)
    retired, skipped = [], []
    for index, marker in enumerate(markers):
        if marker.name == newest or (index < 14 and marker.lstat().st_mtime >= now - 14 * 86400):
            continue
        try:
            private_file(marker)
            raw = marker.read_bytes()
            record = json.loads(raw)
            stem = marker.name[:-len('.complete.json')]
            members = [folder / (stem + suffix) for suffix in ('.sqlite3', '.images.tar.gz', '.retained')]
            if [record.get(key) for key in ('database', 'images', 'retained')] != [p.name for p in members]:
                raise ValueError('Pair member names differ')
            for path, key in zip(members[:2], ('databaseSha256', 'imagesSha256')):
                private_file(path)
                if digest(path) != record.get(key):
                    raise ValueError('Pair member digest differs')
            retained = members[2]
            live_record = record.get('liveMonitoring', {'state': 'absent'})
            live_member = verify_live(folder, live_record, stem) if live_record.get('state') == 'captured' else None
            inventory(retained)
            if digest(retained / 'checkpoint.sqlite3') != record.get('checkpointSha256') or digest(retained / 'authority/authority-manifest.json') != record.get('authorityManifestSha256'):
                raise ValueError('Retained checkpoint or authority differs')
            paths = [marker, *members[:2], *([live_member] if live_member else []), *retained.rglob('*'), retained]
            before = sum(p.lstat().st_blocks * 512 for p in paths)
            receipt = {'retiredAt': datetime.fromtimestamp(now, timezone.utc).isoformat(),
                       'marker': marker.name, 'markerSha256': hashlib.sha256(raw).hexdigest(),
                       'databaseSha256': record['databaseSha256'], 'imagesSha256': record['imagesSha256'],
                       'authorityManifestSha256': record['authorityManifestSha256'],
                       'checkpointSha256': record['checkpointSha256'], 'allocatedMemberBytes': before,
                       'liveMonitoring': live_record,
                       'reason': '14 complete pairs or 14 days', 'state': 'verified retirement plan'}
            audit = folder / 'retirement.jsonl'
            audit_before = audit.lstat().st_blocks * 512 if audit.exists() else 0
            with audit.open('a') as stream:
                stream.write(json.dumps(receipt, separators=(',', ':')) + '\n')
                stream.flush()
                os.fsync(stream.fileno())
            audit.chmod(0o600)
            # Remove the marker first so an interrupted prune is never a
            # supposedly complete restore point with missing members.
            marker.unlink()
            for path in members[:2]:
                path.unlink()
            if live_member:
                live_member.unlink()
            shutil.rmtree(retained)
            receipt['state'] = 'retired'
            receipt['localPayloadRestorable'] = False
            receipt['actualAllocatedBytesReducedBeforeFinalReceipt'] = before - (audit.lstat().st_blocks * 512 - audit_before)
            with audit.open('a') as stream:
                stream.write(json.dumps(receipt, separators=(',', ':')) + '\n')
                stream.flush()
                os.fsync(stream.fileno())
            retired.append(marker.name)
        except (ValueError, OSError, KeyError, TypeError):
            skipped.append(marker.name)
    return {'retiredPairs': retired, 'preservedUnverifiedPairs': skipped}


def capture(config):
    required = {'database', 'folder', 'authorityRoot', 'authorityManifestSha256', 'checkpoint',
                'releaseManifest', 'node', 'nodeSha256', 'verifier', 'verifierSha256'}
    if set(config) - {'liveDatabase'} != required:
        raise ValueError('Unexpected native backup configuration')
    for name in required - {'authorityManifestSha256', 'nodeSha256', 'verifierSha256'}:
        path = Path(config[name])
        if not path.is_absolute() or path.resolve() != path:
            raise ValueError('Canonical backup configuration required')
    for name, pin in [('node', 'nodeSha256'), ('verifier', 'verifierSha256')]:
        if digest(config[name]) != config[pin]:
            raise ValueError('Fixed native verification runtime differs')
    source, folder = Path(config['database']), Path(config['folder'])
    if folder == source.parent or folder in source.parents or source.parent in folder.parents:
        raise ValueError('Backup storage must be independent')
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    if folder.is_symlink() or stat.S_IMODE(folder.stat().st_mode) != 0o700:
        raise ValueError('Private backup storage required')
    with (folder / '.backup.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        stage = Path(tempfile.mkdtemp(prefix='.native-pair-', dir=folder))
        stem = 'kanban-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-%f')
        try:
            database = stage / (stem + '.sqlite3')
            with sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True, timeout=10) as live, sqlite3.connect(database) as db:
                live.execute('PRAGMA query_only=ON')
                live.backup(db)
                if db.execute('PRAGMA journal_mode=DELETE').fetchone()[0] != 'delete' or db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or db.execute('PRAGMA foreign_key_check').fetchone():
                    raise ValueError('Native snapshot integrity failed')
                assets = db.execute('SELECT DISTINCT digest,size FROM image_assets ORDER BY digest').fetchall()
                posters = db.execute('SELECT DISTINCT digest,size,mime FROM anime_poster_assets ORDER BY digest').fetchall()
            database.chmod(0o600)
            live_source = Path(config.get('liveDatabase', str(source.parent / 'live-monitor.sqlite3')))
            if live_source == source or not live_source.is_absolute() or live_source.resolve() != live_source:
                raise ValueError('Independent canonical live database required')
            live_snapshot = stage / (stem + '.live.sqlite3')
            if 'liveDatabase' in config or live_source.exists():
                live_record = capture_live(live_source, live_snapshot, source.stat().st_uid)
            else:
                live_record = {'state': 'absent'}
            images = stage / (stem + '.images.tar.gz')
            with tarfile.open(images, 'x:gz', compresslevel=1) as tar:
                for digest_value, size, mime, label in [*( (d, s, 'image/png', 'images') for d, s in assets), *( (d, s, m, 'anime-posters') for d, s, m in posters)]:
                    extension = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp'}.get(mime)
                    if not extension or len(digest_value) != 64 or any(c not in '0123456789abcdef' for c in digest_value):
                        raise ValueError('Invalid native media index')
                    relative = Path(label) / digest_value[:2] / (digest_value + '.' + extension)
                    path = source.parent / relative
                    if any(p.is_symlink() for p in (source.parent / label, path.parent, path)):
                        raise ValueError('Unsafe native media path')
                    raw = path.read_bytes()
                    if len(raw) != size or hashlib.sha256(raw).hexdigest() != digest_value:
                        raise ValueError('Native media bytes differ')
                    member = tarfile.TarInfo(str(relative))
                    member.size, member.mode = size, 0o600 if label == 'images' else 0o640
                    tar.addfile(member, io.BytesIO(raw))
            images.chmod(0o600)
            retained = stage / (stem + '.retained')
            retained.mkdir(mode=0o700)
            authority = Path(config['authorityRoot'])
            before = inventory(authority)
            shutil.copytree(authority, retained / 'authority')
            if before != inventory(authority) or before != inventory(retained / 'authority'):
                raise ValueError('Authority changed during backup')
            checkpoint = retained / 'checkpoint.sqlite3'
            shutil.copyfile(config['checkpoint'], checkpoint)
            checkpoint.chmod(0o600)
            journal = retained / 'state.erasures.jsonl'
            shutil.copyfile(source.with_suffix('.erasures.jsonl'), journal)
            journal.chmod(0o600)
            spec = {'database': {'path': str(database), 'sha256': digest(database)},
                    'journal': {'path': str(journal), 'sha256': digest(journal)},
                    'checkpoint': {'path': str(checkpoint), 'sha256': digest(checkpoint)},
                    'authority': {'root': str(retained / 'authority'), 'manifestSha256': config['authorityManifestSha256']}}
            input_path = stage / 'verify-input.json'
            private_json(input_path, spec)
            process = subprocess.run([config['node'], config['verifier'], str(input_path), digest(input_path)],
                                     capture_output=True, timeout=60)
            (stage / 'verify.stdout.json').write_bytes(process.stdout)
            (stage / 'verify.stderr.log').write_bytes(process.stderr)
            if process.returncode != 0:
                raise ValueError('Scoped native backup verifier rejected the pair')
            verified = json.loads(process.stdout)
            if verified.get('passed') is not True:
                raise ValueError('Native backup verifier did not pass')
            release = json.loads(Path(config['releaseManifest']).read_bytes())
            marker = {'version': 1, 'services': release['services'], 'database': database.name,
                      'images': images.name, 'retained': retained.name, 'authorityManifestSha256': config['authorityManifestSha256'],
                      'authoritySequence': verified['authoritySequence'], 'checkpointSha256': digest(checkpoint),
                      'databaseSha256': digest(database), 'imagesSha256': digest(images), 'verification': verified,
                      'verificationRuntime': {'nodeSha256': config['nodeSha256'], 'verifierSha256': config['verifierSha256']},
                      'liveMonitoring': live_record}
            private_json(stage / (stem + '.complete.json'), marker)
            for path in (database, images, journal, checkpoint, *([live_snapshot] if live_record['state'] == 'captured' else [])):
                with path.open('rb') as stream:
                    os.fsync(stream.fileno())
            # Publish the completion marker last. An interrupted publication
            # keeps the stage and every incomplete member for later inspection.
            for path in (images, database, retained, *([live_snapshot] if live_record['state'] == 'captured' else [])):
                path.rename(folder / path.name)
            (stage / (stem + '.complete.json')).rename(folder / (stem + '.complete.json'))
            descriptor = os.open(folder, os.O_RDONLY)
            try:
                os.fsync(descriptor)
            finally:
                os.close(descriptor)
            retention = prune_complete_pairs(folder, stem + '.complete.json')
            shutil.rmtree(stage)
            return {'passed': True, 'database': database.name, 'images': len(assets), 'posters': len(posters),
                    'authoritySequence': verified['authoritySequence'], 'schema': verified['schema'], 'checkpointRetained': True,
                    'retention': retention}
        except BaseException as error:
            private_json(stage / 'failure.json', {'passed': False, 'errorType': type(error).__name__,
                         'reason': 'Native pair incomplete; preserve members, verification output and original source.',
                         'releaseEligible': False})
            raise


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', required=True)
    parser.add_argument('--config-sha256', required=True)
    args = parser.parse_args()
    path = private_file(args.config)
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != args.config_sha256:
        raise ValueError('Native backup configuration pin differs')
    print(json.dumps(capture(json.loads(raw))))


if __name__ == '__main__':
    main()
