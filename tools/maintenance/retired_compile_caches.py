"""Retire regenerable compiler-only payloads while preserving failed results."""
import gzip
import hashlib
import json
from pathlib import Path
from retained_gzip_metadata import read_bytes as read_gzip_metadata_bytes, read_json as read_gzip_metadata_json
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
    owners, candidates, already_retired, pins, reference_pins = {}, [], set(), {}, {}
    report = {'removed': [], 'skipped': [], 'allocatedBytesRemoved': 0}
    private = [root / 'artifacts/private' for root in roots]
    for checkout, directory in zip(roots, private):
        if not directory.is_dir():
            continue
        tracked = set(subprocess.check_output(['git', 'ls-files', '-z', '--', 'artifacts/private'], cwd=checkout).decode().split('\0'))
        ignored = subprocess.run(['git', 'check-ignore', '-q', '--', 'artifacts/private'], cwd=checkout).returncode == 0
        for reference in directory.rglob('*.packed.json'):
            if reference.is_symlink():
                continue
            record = json.loads(reference.read_text())
            marker = Path(str(reference) + '.retired.json')
            previously_retired = False
            if marker.exists():
                retirement = json.loads(marker.read_text())
                if retirement.get('kind') == KIND:
                    previously_retired = retired(reference)
                    files = record.get('files', [])
                    compiler_only = bool(files) and all(
                        r['path'] == '.qgroup-stage-owner.json' or compile_path(r['path']) or
                        re.fullmatch(r'(?:api|bot)/[A-Za-z0-9_./-]+\.mjs', r['path'])
                        for r in files)
                    if (not compiler_only or not retirement.get('allOriginalBytesVerifiedBeforeRetirement')
                            or retirement.get('payloadLocallyRestorable') is not False):
                        raise ValueError('retired payload lacks compiler-only preservation proof')
                    reference_pins[reference] = (hashlib.sha256(reference.read_bytes()).hexdigest(),
                                                 hashlib.sha256(marker.read_bytes()).hexdigest())
            if record.get('kind') == 'exact-private-tar-v1':
                manifest = Path(record['manifest'])
                if hashlib.sha256(read_gzip_metadata_bytes(manifest)).hexdigest() != record['manifestSha256']:
                    raise ValueError('content manifest changed')
                record = read_gzip_metadata_json(manifest)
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
                if all(key in entry for key in ['encoding', 'sha256', 'bytes']):
                    pin = (entry['encoding'], entry['sha256'], entry['bytes'])
                    if path in pins and pins[path] != pin:
                        raise ValueError('conflicting content-store owner')
                    pins[path] = pin
            if previously_retired:
                already_retired.add(reference)
                continue
            if marker.exists():
                continue  # Other retirement kinds remain owning references.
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
    selected = {reference for reference, _, _ in candidates} | already_retired
    payload = []
    for path, refs in owners.items():
        if not refs or not refs <= selected or not path.exists():
            continue
        info = path.lstat()
        if path.is_symlink() or not stat.S_ISREG(info.st_mode):
            raise ValueError('retired compiler object is not a regular file')
        if info.st_nlink != 1:
            report['skipped'].append({'path': str(path), 'reason': 'additional inode aliases'})
            continue
        encoding, pin, expected_bytes = pins[path]
        if encoding not in {'gzip', 'raw'} or path.name != pin + ('.gz' if encoding == 'gzip' else '.raw'):
            raise ValueError('retired compiler object encoding differs')
        checksum, size = hashlib.sha256(), 0
        with (gzip.open if encoding == 'gzip' else open)(path, 'rb') as stream:
            for data in iter(lambda: stream.read(1024 * 1024), b''):
                checksum.update(data)
                size += len(data)
        if (checksum.hexdigest(), size) != (pin, expected_bytes):
            raise ValueError('retired compiler object content differs')
        payload.append(path)
    for offset in range(0, len(payload), 64):
        probe = subprocess.run(['lsof', '-t', '--', *map(str, payload[offset:offset + 64])], capture_output=True, timeout=30)
        if probe.returncode != 1 or probe.stdout or probe.stderr:
            report['skipped'].append({'reason': 'packed compiler cache in use or incomplete open-file inspection'})
            return report
    for reference, (pin, marker_pin) in reference_pins.items():
        if (hashlib.sha256(reference.read_bytes()).hexdigest() != pin or
                hashlib.sha256(Path(str(reference) + '.retired.json').read_bytes()).hexdigest() != marker_pin):
            raise ValueError('retired compiler reference changed during inspection')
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
