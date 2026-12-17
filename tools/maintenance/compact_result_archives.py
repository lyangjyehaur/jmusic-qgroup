#!/usr/bin/env python3
"""Preserve inactive private result files as smaller, verified XZ archives.

The original file (including an existing gzip wrapper) is restored byte for byte.
This deliberately excludes sources, dependencies, databases and release packages.
"""
import argparse
from datetime import datetime, timezone
import json
import lzma
import os
from pathlib import Path
import re
import shlex
import stat
import subprocess
import tempfile

from auto_cleanup import runtime_cwds
from compact_fixture_archives import attributes, digest
from storage_budget import estimate_restore_bytes, require_growth_space

KIND = 'exact-private-result-file-v1'


def private_path(repository, path):
    path = path.absolute()
    if path.resolve() != path:
        raise ValueError('result paths must not contain symbolic links')
    listing = subprocess.check_output(['git', 'worktree', 'list', '--porcelain'],
                                      cwd=repository, text=True)
    roots = [Path(line[9:]).resolve() for line in listing.splitlines()
             if line.startswith('worktree ')]
    for root in roots:
        if not path.is_relative_to(root / 'artifacts/private'):
            continue
        parts = path.relative_to(root / 'artifacts/private').parts
        if any(part in {'.git', 'node_modules', '.rebuild-dist'} for part in parts):
            raise ValueError('sources, dependencies and compile output must remain untouched')
        for parent in (path, *path.parents):
            if parent == root / 'artifacts/private':
                break
            if (parent / '.git').exists():
                raise ValueError('private source checkouts must remain untouched')
        relative = path.relative_to(root).as_posix()
        if subprocess.check_output(['git', 'ls-files', '--', relative], cwd=root):
            raise ValueError('tracked files must remain untouched')
        if subprocess.run(['git', 'check-ignore', '-q', '--', relative], cwd=root).returncode:
            raise ValueError('result paths must be ignored by Git')
        return path
    raise ValueError('result paths must belong to registered private artifacts')


def idle(path):
    if any(cwd == path.parent or cwd.is_relative_to(path.parent) for cwd in runtime_cwds()):
        raise ValueError('result directory has an active runtime')
    opened = subprocess.run(['lsof', '-t', '--', str(path)], capture_output=True, timeout=20)
    if opened.returncode != 1 or opened.stdout or opened.stderr:
        raise ValueError('result is open or open-file inspection failed')


def metadata(path):
    info = path.lstat()
    compression = getattr(stat, 'UF_COMPRESSED', 0x20) if os.uname().sysname == 'Darwin' else 0
    if not stat.S_ISREG(info.st_mode) or getattr(info, 'st_flags', 0) & ~compression:
        raise ValueError('result must be a regular file without unsupported flags')
    return {'sha256': digest(path), 'bytes': info.st_size,
            'mode': stat.S_IMODE(info.st_mode), 'uid': info.st_uid, 'gid': info.st_gid,
            'mtimeNs': info.st_mtime_ns, 'xattrs': attributes(path)}


def temporary_root(repository):
    stage = os.environ.get('QGROUP_STAGE_DIR')
    if stage:
        try:
            return private_path(repository, Path(stage))
        except ValueError:
            # Isolated tests use their own temporary Git repository.
            pass
    root = repository / 'artifacts/private'
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    return private_path(repository, root)


def materialize(record, output):
    payload = Path(record['payload'])
    if digest(payload) != record['payloadSha256']:
        raise ValueError('compressed result digest differs')
    require_growth_space(output.parent, estimate_restore_bytes([record['original']['bytes']]))
    original = record['original']
    # Exclusive-open failures must never remove a pre-existing file.
    target = output.open('xb')
    try:
        size = 0
        with target, lzma.open(payload, 'rb') as stream:
            for data in iter(lambda: stream.read(1024 * 1024), b''):
                size += len(data)
                if size > original['bytes']:
                    raise ValueError('restored result exceeds original size')
                target.write(data)
        info = output.stat()
        if (info.st_uid, info.st_gid) != (original['uid'], original['gid']):
            os.chown(output, original['uid'], original['gid'])
        output.chmod(original['mode'])
        attributes(output, original['xattrs'])
        os.utime(output, ns=(original['mtimeNs'], original['mtimeNs']))
        if metadata(output) != original or output.stat().st_nlink != 1:
            raise ValueError('restored result bytes or metadata differ')
    except BaseException:
        output.unlink(missing_ok=True)
        raise


def load(repository, reference):
    private_path(repository, reference)
    record = json.loads(reference.read_text())
    if (record.get('kind') != KIND or not record.get('actualRestoreVerified')
            or not re.fullmatch('[a-f0-9]{64}', record.get('payloadSha256', ''))):
        raise ValueError('unsupported or unverified result reference')
    private_path(repository, Path(record['payload']))
    private_path(repository, Path(record['originalPath']))
    return record


def restore(repository, reference, output=None):
    record = load(repository, reference)
    output = private_path(repository, output or Path(record['originalPath']))
    materialize(record, output)
    return {'output': str(output), 'original': record['original'], 'independentInode': True}


def retire(repository, reference):
    record = load(repository, reference)
    source = Path(record['originalPath'])
    idle(source)
    if source.stat().st_nlink != 1 or metadata(source) != record['original']:
        raise ValueError('restored result changed or has additional hard links')
    # Verify that the retained payload still reconstructs the original result.
    with tempfile.TemporaryDirectory(dir=temporary_root(repository)) as temporary:
        materialize(record, Path(temporary) / 'replayed-result')
    idle(source)
    if metadata(source) != record['original']:
        raise ValueError('restored result changed before retirement')
    source.unlink()
    return {'reference': str(reference), 'originalRemoved': True, 'payloadRetained': True}


def pack(repository, source, store, purpose, remove_original=False):
    source = private_path(repository, source)
    store = private_path(repository, store)
    if (not purpose.strip() or not source.name.endswith(('.jsonl.gz', '.jsonl', '.json', '.log', '.txt'))
            or source.name.endswith('.packed.json') or source.name in {'native-release.json', 'release-source.json'}):
        raise ValueError('select an inactive result file and its concrete purpose')
    idle(source)
    if source.stat().st_nlink != 1:
        raise ValueError('shared result inodes must be reviewed together')
    reference = Path(str(source) + '.packed.json')
    if reference.exists() or reference.is_symlink():
        raise ValueError('result already has a preservation reference')
    original = metadata(source)
    allocated_before = source.stat().st_blocks * 512
    # One compressed file and one independent replay, with block/metadata margin.
    require_growth_space(store.parent, estimate_restore_bytes([original['bytes']] * 2))
    store.mkdir(parents=True, exist_ok=True, mode=0o700)
    payload = store / (original['sha256'] + '.xz')
    private_path(repository, payload)
    created, committed = False, False
    try:
        with tempfile.TemporaryDirectory(dir=temporary_root(repository)) as temporary:
            staged = Path(temporary) / 'result.xz'
            with source.open('rb') as stream, lzma.open(staged, 'wb', preset=6) as target:
                for data in iter(lambda: stream.read(1024 * 1024), b''):
                    target.write(data)
            staged.chmod(0o600)
            if staged.stat().st_blocks * 512 + 8192 >= allocated_before:
                return {'source': str(source), 'packed': False, 'reason': 'no net allocation saving'}
            record = {'kind': KIND, 'originalPath': str(source), 'original': original,
                      'payload': str(payload), 'payloadSha256': digest(staged),
                      'payloadBytes': staged.stat().st_size, 'encoding': 'xz', 'purpose': purpose,
                      'releaseScope': 'none', 'actualRestoreVerified': False,
                      'originalSuccessFailureResultUnchanged': True,
                      'retirementCondition': 'Retain until the referenced original result is explicitly retired; restore before old validators read the original path.',
                      'restoreCommand': shlex.join(['python3', '-B', 'tools/maintenance/compact_result_archives.py',
                                                    '--repository', str(repository), 'restore', '--reference', str(reference)])}
            if payload.exists():
                if digest(payload) != record['payloadSha256']:
                    raise ValueError('existing result object differs; never overwrite it')
            else:
                with payload.open('xb') as target, staged.open('rb') as stream:
                    created = True
                    for data in iter(lambda: stream.read(1024 * 1024), b''):
                        target.write(data)
                payload.chmod(0o600)
            staged.unlink()
            replayed = Path(temporary) / 'restored-result'
            materialize(record, replayed)
            replayed.unlink()
            idle(source)
            if metadata(source) != original:
                raise ValueError('original result changed during preservation')
            record.update(actualRestoreVerified=True, verifiedAt=datetime.now(timezone.utc).isoformat())
            with reference.open('x') as target:
                json.dump(record, target, ensure_ascii=False, indent=2)
                target.write('\n')
            reference.chmod(0o600)
            committed = True
            persisted = load(repository, reference)
            materialize(persisted, Path(temporary) / 'persisted-replay')
            if remove_original:
                idle(source)
                if metadata(source) != original or source.stat().st_nlink != 1:
                    raise ValueError('original result changed before retirement')
                source.unlink()
        return {'reference': str(reference), 'packed': True, 'originalRemoved': remove_original,
                'originalSha256': original['sha256'], 'allocatedBefore': allocated_before,
                'allocatedPayload': payload.stat().st_blocks * 512,
                'actualOriginalBytesAndMetadataRestored': True}
    except BaseException:
        if created and not committed:
            payload.unlink(missing_ok=True)
        raise


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repository', required=True, type=Path)
    commands = parser.add_subparsers(dest='command', required=True)
    packing = commands.add_parser('pack')
    packing.add_argument('--source', required=True, type=Path)
    packing.add_argument('--store', required=True, type=Path)
    packing.add_argument('--purpose', required=True)
    packing.add_argument('--remove-original', action='store_true')
    restoring = commands.add_parser('restore')
    restoring.add_argument('--reference', required=True, type=Path)
    restoring.add_argument('--output', type=Path)
    retiring = commands.add_parser('retire')
    retiring.add_argument('--reference', required=True, type=Path)
    args = parser.parse_args()
    repository = args.repository.resolve()
    if args.command == 'pack':
        result = pack(repository, args.source, args.store, args.purpose, args.remove_original)
    elif args.command == 'restore':
        result = restore(repository, args.reference, args.output)
    else:
        result = retire(repository, args.reference)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
