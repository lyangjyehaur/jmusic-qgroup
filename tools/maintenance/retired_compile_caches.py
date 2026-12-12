"""Retire regenerable compiler-only payloads while preserving failed results."""
import gzip
import hashlib
import json
from pathlib import Path
import re
import stat
import subprocess

KIND = 'retired-regenerable-compile-cache-v1'


def compile_path(path):
    return bool(re.fullmatch(r'[A-Za-z0-9_-]{21}/ssr/[a-f0-9]{40}', path) or
                re.fullmatch(r'tsx-[0-9]+/[A-Za-z0-9_-]+(?:\.json)?', path))


def retired(reference):
    marker = Path(str(reference) + '.retired.json')
    if not marker.exists():
        return False
    record = json.loads(marker.read_text())
    if record.get('kind') != KIND or record.get('manifestSha256') != hashlib.sha256(reference.read_bytes()).hexdigest():
        raise ValueError('invalid retired compiler-cache manifest')
    return True


def clean(roots, busy):
    from compact_fixture_archives import verify
    owners, candidates = {}, []
    report = {'removed': [], 'skipped': [], 'allocatedBytesRemoved': 0}
    private = [root / 'artifacts/private' for root in roots]
    for checkout, directory in zip(roots, private):
        if not directory.is_dir():
            continue
        tracked = set(subprocess.check_output(['git', 'ls-files', '-z', '--', 'artifacts/private'], cwd=checkout).decode().split('\0'))
        ignored = subprocess.run(['git', 'check-ignore', '-q', '--', 'artifacts/private'], cwd=checkout).returncode == 0
        for reference in directory.rglob('*.packed.json'):
            if reference.is_symlink() or Path(str(reference) + '.retired.json').exists():
                continue
            record = json.loads(reference.read_text())
            if record.get('kind') == 'exact-private-tar-v1':
                manifest = Path(record['manifest'])
                if hashlib.sha256(manifest.read_bytes()).hexdigest() != record['manifestSha256']:
                    raise ValueError('content manifest changed')
                with gzip.open(manifest, 'rt') as stream:
                    record = json.load(stream)
            if 'store' not in record:
                continue
            entries = [r['content'] for r in record['files']] if record.get('kind') == 'content-addressed-test-fixtures-v1' else record.get('segments')
            if entries is None:
                raise ValueError('unrecognized content-store owner')
            objects = set()
            for entry in entries:
                if 'object' not in entry:
                    continue
                path = Path(record['store']) / entry['object']
                if not re.fullmatch(r'[a-f0-9]{64}\.(gz|raw)', entry['object']) or not any(path.is_relative_to(p) for p in private):
                    raise ValueError('unsafe content-store owner')
                owners.setdefault(path, set()).add(reference)
                objects.add(path)
            if record.get('kind') != 'content-addressed-test-fixtures-v1' or reference.name != 'temp-evidence-v1.packed.json' or not reference.parent.name.startswith('bounded-stage-'):
                continue
            files = record['files']
            if not any(compile_path(r['path']) for r in files) or any(r['path'] != '.qgroup-stage-owner.json' and not compile_path(r['path']) for r in files):
                continue  # A database, unknown fixture or application output is retained.
            result = reference.parent / 'result.json'
            state = json.loads(result.read_text())
            if not state.get('finishedAt') or any(p == checkout or p.is_relative_to(checkout) for p in busy) or not ignored:
                continue
            if reference.relative_to(checkout).as_posix() in tracked:
                continue
            for path in objects:
                info = path.lstat()
                if not stat.S_ISREG(info.st_mode) or path.is_symlink() or info.st_uid != reference.stat().st_uid:
                    raise ValueError('cache object is not an owned regular file')
                owner = next(root for root in roots if path.is_relative_to(root))
                if subprocess.check_output(['git', 'ls-files', '--', str(path)], cwd=owner):
                    raise ValueError('cache object is tracked')
            verify(record)  # Complete bytes/SHA preservation was verified before retirement.
            candidates.append((reference, result, objects))
    selected = {reference for reference, _, _ in candidates}
    payload = [path for path, refs in owners.items() if refs and refs <= selected]
    for offset in range(0, len(payload), 64):
        probe = subprocess.run(['lsof', '-t', '--', *map(str, payload[offset:offset + 64])], capture_output=True, timeout=30)
        if probe.returncode != 1 or probe.stdout or probe.stderr:
            report['skipped'].append({'reason': 'packed compiler cache in use or incomplete open-file inspection'})
            return report
    for reference, result, objects in candidates:
        marker = {'kind': KIND, 'manifestSha256': hashlib.sha256(reference.read_bytes()).hexdigest(),
                  'originalResultSha256': hashlib.sha256(result.read_bytes()).hexdigest(),
                  'resultHashIsSnapshotAtRetirement': True,
                  'originalCommandLogSha256': hashlib.sha256((reference.parent / 'command.log').read_bytes()).hexdigest(),
                  'purpose': 'Regenerable compiler-only temporary; original failed test result, log and complete file manifest remain.',
                  'regeneration': 'Re-run the original fixed source and command with retained inputs in an isolated bounded stage. This does not reconstruct the original cache bytes or change its failed result.',
                  'payloadLocallyRestorable': False, 'allOriginalBytesVerifiedBeforeRetirement': True}
        with Path(str(reference) + '.retired.json').open('x') as stream:
            json.dump(marker, stream, indent=2)
        Path(str(reference) + '.retired.json').chmod(0o600)
    for path in payload:
        info = path.stat()
        path.unlink()
        report['removed'].append({'path': str(path), 'allocatedBytes': info.st_blocks * 512, 'regenerable': True, 'kind': 'packed-compiler-cache'})
        if info.st_nlink == 1:
            report['allocatedBytesRemoved'] += info.st_blocks * 512
    return report
