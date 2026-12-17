#!/usr/bin/env python3
"""Retire exact Git source tar files after verifying a real reconstruction.

This keeps source archives out of the content store: Git already retains their
contents. Runtime packages and archives that differ from git archive are refused.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

from auto_cleanup import runtime_cwds
from compact_fixture_archives import attributes
from storage_budget import estimate_restore_bytes, require_growth_space

KIND = 'git-source-tar-v1'


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for data in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(data)
    return h.hexdigest()


def artifact_path(repository, path):
    path = path.absolute()
    if path != path.resolve():
        raise ValueError('archive path must not contain symbolic links')
    try:
        listing = subprocess.check_output(
            ['git', 'worktree', 'list', '--porcelain'], cwd=repository, text=True,
            stderr=subprocess.PIPE)
    except subprocess.CalledProcessError as error:
        raise ValueError('archive repository is not retained or readable') from error
    for line in listing.splitlines():
        if not line.startswith('worktree '):
            continue
        root = Path(line[9:]).resolve()
        if path.is_relative_to(root / 'artifacts'):
            relative = path.relative_to(root)
            if '.git' in relative.parts or 'node_modules' in relative.parts:
                raise ValueError('archive must be outside checkouts and dependencies')
            tracked = subprocess.check_output(
                ['git', 'ls-files', '--', relative.as_posix()], cwd=root)
            if tracked:
                raise ValueError('tracked files must not be retired')
            if subprocess.run(['git', 'check-ignore', '-q', '--', relative.as_posix()],
                              cwd=root).returncode != 0:
                raise ValueError('archive must be ignored by Git')
            return path
    raise ValueError('archive must belong to a registered project artifact directory')


def idle(repository, path):
    for cwd in runtime_cwds():
        if cwd == repository or cwd == path.parent or cwd.is_relative_to(path.parent):
            raise ValueError('archive may be used by an active runtime')
    result = subprocess.run(['lsof', '-t', str(path)], capture_output=True, timeout=20)
    if result.returncode != 1 or result.stdout or result.stderr:
        raise ValueError('archive is in use or open-file inspection failed')


def pin_commit(repository, commit):
    if not re.fullmatch('[0-9a-f]{40}', commit):
        raise ValueError('archive requires a complete commit SHA')
    result = subprocess.run(['git', 'cat-file', '-e', commit + '^{commit}'],
                            cwd=repository, capture_output=True)
    if result.returncode != 0:
        raise ValueError('archive commit is not retained in this repository')


def retain_commit(repository, commit):
    pin_commit(repository, commit)
    reference = 'refs/qgroup/artifact-sources/' + commit
    result = subprocess.run(['git', 'rev-parse', '--verify', '--quiet', reference],
                            cwd=repository, capture_output=True, text=True)
    if result.returncode == 0:
        if result.stdout.strip() != commit:
            raise ValueError('source retention reference points to another commit')
    else:
        subprocess.run(['git', 'update-ref', reference, commit, '0' * 40],
                       cwd=repository, capture_output=True, check=True)
    return reference


def materialize(repository, record, output):
    pin_commit(repository, record['commit'])
    require_growth_space(output.parent, estimate_restore_bytes([record['archiveBytes']]))
    # An exclusive-open failure must never unlink somebody else's file.
    stream = output.open('xb')
    try:
        with stream:
            with subprocess.Popen(['git', 'archive', '--format=tar', record['commit']],
                                  cwd=repository, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE) as process:
                size = 0
                try:
                    for data in iter(lambda: process.stdout.read(1024 * 1024), b''):
                        size += len(data)
                        if size > record['archiveBytes']:
                            raise ValueError('Git reconstruction exceeds the original archive size')
                        stream.write(data)
                    if process.wait() != 0:
                        raise ValueError('Git archive could not be reconstructed')
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.wait()
        if (output.stat().st_size, digest(output)) != (record['archiveBytes'], record['archiveSha256']):
            raise ValueError('Git reconstruction differs from the original archive')
        info = output.stat()
        if (info.st_uid, info.st_gid) != (record['uid'], record['gid']):
            os.chown(output, record['uid'], record['gid'])
        output.chmod(record['mode'])
        attributes(output, record['xattrs'])
        os.utime(output, ns=(record['mtimeNs'], record['mtimeNs']))
    except BaseException:
        output.unlink(missing_ok=True)
        raise


def restore(repository, reference, output=None):
    artifact_path(repository, reference)
    record = json.loads(reference.read_text())
    if (record.get('kind') != KIND or not record.get('actualReconstructionVerified')
            or not re.fullmatch('[0-9a-f]{64}', record.get('archiveSha256', ''))):
        raise ValueError('unsupported or unverified Git archive reference')
    original = artifact_path(repository, Path(record['originalPath']))
    output = artifact_path(repository, output or original)
    if output.exists() or output.is_symlink():
        raise ValueError('restore requires a new archive file')
    materialize(repository, record, output)
    return {'output': str(output), 'sha256': record['archiveSha256'],
            'bytes': record['archiveBytes'], 'commit': record['commit']}


def pack(repository, source, remove_original=False):
    repository = repository.resolve()
    source = artifact_path(repository, source)
    if not source.is_file() or source.suffix != '.tar':
        raise ValueError('only uncompressed Git source tar files may be retired')
    reference = Path(str(source) + '.packed.json')
    if reference.exists() or reference.is_symlink():
        raise ValueError('archive already has a preservation reference')
    idle(repository, source)
    info = source.stat()
    with source.open('rb') as stream:
        result = subprocess.run(['git', 'get-tar-commit-id'], stdin=stream,
                                capture_output=True, check=True)
    commit = result.stdout.decode().strip()
    pin_commit(repository, commit)
    record = {'kind': KIND, 'originalPath': str(source), 'commit': commit,
              'archiveSha256': digest(source), 'archiveBytes': info.st_size,
              'mode': info.st_mode & 0o777, 'uid': info.st_uid, 'gid': info.st_gid,
              'mtimeNs': info.st_mtime_ns, 'xattrs': attributes(source),
              'gitVersion': subprocess.check_output(['git', '--version'], text=True).strip(),
              'productionReleasePackage': False,
              'purpose': 'Historical exact Git source archive; content remains in the fixed commit',
              'retirementCondition': 'Real reconstruction of full original bytes and metadata verified',
              'restoreCommand': 'python3 tools/maintenance/compact_git_archives.py '
                                '--repository <project> restore --reference <archive.packed.json>'}
    private = repository / 'artifacts/private'
    private.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='git-source-verify-', dir=private) as temporary:
        replay = Path(temporary) / 'source.tar'
        materialize(repository, record, replay)
        recovered = replay.stat()
        if ((recovered.st_mode & 0o777, recovered.st_uid, recovered.st_gid, recovered.st_mtime_ns)
                != (record['mode'], record['uid'], record['gid'], record['mtimeNs'])
                or attributes(replay) != record['xattrs']):
            raise ValueError('Git archive metadata reconstruction differs')
    current = source.stat()
    if (current.st_dev, current.st_ino, current.st_size, current.st_mode, current.st_mtime_ns) != (
            info.st_dev, info.st_ino, info.st_size, info.st_mode, info.st_mtime_ns):
        raise ValueError('source archive changed during verification')
    if digest(source) != record['archiveSha256'] or attributes(source) != record['xattrs']:
        raise ValueError('source archive content changed during verification')
    record.update({'actualReconstructionVerified': True,
                   'retentionRef': retain_commit(repository, commit),
                   'verifiedAt': datetime.now(timezone.utc).isoformat()})
    with reference.open('x') as stream:
        json.dump(record, stream, indent=2)
        stream.write('\n')
    reference.chmod(0o600)
    if remove_original:
        idle(repository, source)
        source.unlink()
    return {'reference': str(reference), 'commit': commit,
            'archiveSha256': record['archiveSha256'], 'archiveBytes': record['archiveBytes'],
            'actualReconstructionVerified': True, 'originalRemoved': remove_original}


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repository', type=Path, required=True)
    commands = parser.add_subparsers(dest='command', required=True)
    packing = commands.add_parser('pack')
    packing.add_argument('--source', type=Path, required=True)
    packing.add_argument('--remove-original', action='store_true')
    restoring = commands.add_parser('restore')
    restoring.add_argument('--reference', type=Path, required=True)
    restoring.add_argument('--output', type=Path)
    args = parser.parse_args()
    repo = args.repository.resolve()
    if args.command == 'pack':
        print(json.dumps(pack(repo, args.source, args.remove_original)))
    else:
        print(json.dumps(restore(repo, args.reference, args.output)))


if __name__ == '__main__':
    main()
