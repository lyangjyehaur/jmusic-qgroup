"""Retire only compiler members of ended mixed test temporaries."""
import gzip
import hashlib
import json
import lzma
from pathlib import Path
from retained_gzip_metadata import read_bytes as read_gzip_metadata_bytes, read_json as read_gzip_metadata_json
import re
import stat
import subprocess

from retired_compile_caches import compile_path, retired

KIND = 'retired-regenerable-compile-members-v1'


def original_log_digest(repository, path):
    from compact_fixture_archives import digest
    if path.exists():
        return digest(path)
    from compact_result_archives import load
    record = load(repository, Path(str(path) + '.packed.json'))
    if record['originalPath'] != str(path) or digest(Path(record['payload'])) != record['payloadSha256']:
        raise ValueError('retired command log reference differs')
    h, size = hashlib.sha256(), 0
    with lzma.open(record['payload'], 'rb') as stream:
        for data in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(data)
            size += len(data)
    if (h.hexdigest(), size) != (record['original']['sha256'], record['original']['bytes']):
        raise ValueError('retired command log content differs')
    return h.hexdigest()


def compiler_content(record, row):
    item = row['content']
    path = Path(record['store']) / item['object']
    with (gzip.open if item['encoding'] == 'gzip' else open)(path, 'rb') as stream:
        raw = stream.read(16 * 1024 * 1024 + 1)
    if len(raw) > 16 * 1024 * 1024:
        return False
    try:
        code = raw.decode('utf-8')
    except UnicodeError:
        return False
    if '/ssr/' in row['path']:
        return '__vite_ssr_' in code and 'sourceMappingURL' in code
    try:
        document = json.loads(code)
    except ValueError:
        return False
    return isinstance(document, dict) and isinstance(document.get('code'), str) and 'map' in document


def marker_path(reference):
    return Path(str(reference) + '.compile-retired.json')


def retired_members(reference):
    marker = marker_path(reference)
    if not marker.exists():
        return set()
    if marker.is_symlink():
        raise ValueError('aliased compiler-member retirement')
    state = json.loads(marker.read_text())
    record = json.loads(reference.read_text())
    selected = state.get('members')
    if (state.get('kind') != KIND or not state.get('allOriginalBytesVerifiedBeforeRetirement')
            or not state.get('compilerContentVerifiedBeforeRetirement')
            or state.get('compilerPayloadLocallyRestorable') is not False
            or state.get('nonCompilerPayloadRetained') is not True
            or state.get('manifestSha256') != hashlib.sha256(reference.read_bytes()).hexdigest()
            or not isinstance(selected, list) or not selected or len(set(selected)) != len(selected)):
        raise ValueError('invalid compiler-member retirement proof')
    paths = {row['path'] for row in record['files']}
    if not set(selected) <= paths or not all(compile_path(p) for p in selected):
        raise ValueError('retirement includes a non-compiler member')
    if (reference.name != 'temp-evidence-v1.packed.json' or not reference.parent.name.startswith('bounded-stage-')
            or record.get('kind') != 'content-addressed-test-fixtures-v1'):
        raise ValueError('retirement is not an owned test temporary')
    return set(selected)


def clean(roots, busy):
    from compact_fixture_archives import verify
    owners, eligible, pins, candidates, proofs, tracked_roots = {}, set(), {}, [], [], {}
    report = {'removed': [], 'skipped': [], 'allocatedBytesRemoved': 0}
    private = [root / 'artifacts/private' for root in roots]
    commands = subprocess.check_output(['ps', '-axo', 'command='], text=True)
    for checkout, directory in zip(roots, private):
        if not directory.is_dir():
            continue
        ignored = subprocess.run(['git', 'check-ignore', '-q', '--', 'artifacts/private'], cwd=checkout).returncode == 0
        tracked = set(subprocess.check_output(['git', 'ls-files', '-z', '--', 'artifacts/private'], cwd=checkout).decode().split('\0'))
        tracked_roots[checkout] = tracked
        for reference in directory.rglob('*.packed.json'):
            if reference.is_symlink():
                continue
            raw = reference.read_bytes()
            record = json.loads(raw)
            whole = Path(str(reference) + '.retired.json')
            fully_retired = whole.exists() and json.loads(whole.read_text()).get('kind') == 'retired-regenerable-compile-cache-v1' and retired(reference)
            if fully_retired:
                proof = json.loads(whole.read_text())
                files = record.get('files', [])
                if (not files or not proof.get('allOriginalBytesVerifiedBeforeRetirement')
                        or proof.get('payloadLocallyRestorable') is not False
                        or not all(r['path'] == '.qgroup-stage-owner.json' or compile_path(r['path'])
                                   or re.fullmatch(r'(?:api|bot)/[A-Za-z0-9_./-]+\.mjs', r['path']) for r in files)):
                    raise ValueError('whole retirement lacks compiler-only proof')
                proofs.append((reference, hashlib.sha256(raw).hexdigest(), whole, whole.read_bytes()))
            selected = retired_members(reference)
            if record.get('kind') == 'exact-private-tar-v1':
                manifest = Path(record['manifest'])
                if hashlib.sha256(read_gzip_metadata_bytes(manifest)).hexdigest() != record['manifestSha256']:
                    raise ValueError('content manifest changed')
                record = read_gzip_metadata_json(manifest)
            if 'store' not in record:
                continue
            fixture = record.get('kind') == 'content-addressed-test-fixtures-v1'
            if not fixture and 'segments' not in record:
                raise ValueError('unrecognized mixed content-store owner')
            entries = [(r['path'], r['content']) for r in record['files']] if fixture else [(None, s) for s in record.get('segments', [])]
            for member, entry in entries:
                if 'object' not in entry:
                    continue
                path = Path(record['store']) / entry['object']
                if not re.fullmatch(r'[a-f0-9]{64}\.(gz|raw)', entry['object']) or not any(path.is_relative_to(p) for p in private):
                    raise ValueError('unsafe mixed compiler-cache owner')
                owner = (reference, member)
                owners.setdefault(path, set()).add(owner)
                if all(k in entry for k in ['encoding', 'sha256', 'bytes']):
                    pin = (entry['encoding'], entry['sha256'], entry['bytes'])
                    if path in pins and pins[path] != pin:
                        raise ValueError('conflicting mixed content owner')
                    pins[path] = pin
                if fully_retired or member in selected:
                    eligible.add(owner)
            if not fixture or fully_retired:
                continue
            if selected:
                verify({**record, 'files': [r for r in record['files'] if r['path'] not in selected]})
                proofs.append((reference, hashlib.sha256(raw).hexdigest(), marker_path(reference), marker_path(reference).read_bytes()))
                continue
            if whole.exists() or reference.name != 'temp-evidence-v1.packed.json' or not reference.parent.name.startswith('bounded-stage-'):
                continue
            selected = {r['path'] for r in record['files'] if compile_path(r['path'])}
            noncache = {r['path'] for r in record['files']} - selected - {'.qgroup-stage-owner.json'}
            stage = reference.parent
            result = stage / 'result.json'
            if not selected or not noncache or not ignored or reference.relative_to(checkout).as_posix() in tracked:
                continue
            if not json.loads(result.read_text()).get('finishedAt') or str(stage) in commands or any(p == stage or p.is_relative_to(stage) for p in busy):
                continue
            verify(record)
            selected = {r['path'] for r in record['files'] if r['path'] in selected and compiler_content(record, r)}
            if not selected:
                continue
            eligible.update((reference, member) for member in selected)
            candidates.append((reference, selected, hashlib.sha256(raw).hexdigest(), result))
    payload = []
    for path, references in owners.items():
        if not references <= eligible or not path.exists():
            continue
        info = path.lstat()
        if path.is_symlink() or not stat.S_ISREG(info.st_mode):
            raise ValueError('aliased mixed compiler-cache object')
        if info.st_nlink != 1:
            report['skipped'].append({'path': str(path), 'reason': 'additional inode aliases; object and members retained'})
            continue
        if path.resolve() != path or any(info.st_uid != reference.stat().st_uid for reference, _ in references):
            raise ValueError('mixed compiler object ownership differs')
        checkout = next(r for r in roots if path.is_relative_to(r))
        if path.relative_to(checkout).as_posix() in tracked_roots[checkout]:
            raise ValueError('tracked compiler object')
        encoding, expected, length = pins[path]
        if encoding not in {'gzip', 'raw'} or path.name != expected + ('.gz' if encoding == 'gzip' else '.raw'):
            raise ValueError('mixed compiler object encoding differs')
        h, size = hashlib.sha256(), 0
        with (gzip.open if encoding == 'gzip' else open)(path, 'rb') as stream:
            for data in iter(lambda: stream.read(1024 * 1024), b''):
                h.update(data)
                size += len(data)
        if (h.hexdigest(), size) != (expected, length):
            raise ValueError('mixed compiler object corrupt')
        payload.append(path)
    for offset in range(0, len(payload), 64):
        probe = subprocess.run(['lsof', '-t', '--', *map(str, payload[offset:offset + 64])], capture_output=True, timeout=30)
        if probe.returncode != 1 or probe.stdout or probe.stderr:
            report['skipped'].append({'reason': 'mixed compiler cache open or inspection incomplete'})
            return report
    for reference, pin, marker, proof in proofs:
        if hashlib.sha256(reference.read_bytes()).hexdigest() != pin or marker.read_bytes() != proof:
            raise ValueError('mixed retirement proof changed')
    for checkout, tracked in tracked_roots.items():
        current = set(subprocess.check_output(['git', 'ls-files', '-z', '--', 'artifacts/private'], cwd=checkout).decode().split('\0'))
        if current != tracked:
            raise ValueError('private Git tracking changed during inspection')
    planned = set(payload)
    for reference, selected, pin, result in candidates:
        if hashlib.sha256(reference.read_bytes()).hexdigest() != pin:
            raise ValueError('mixed fixture changed')
        record = json.loads(reference.read_text())
        selected = {r['path'] for r in record['files'] if r['path'] in selected
                    and Path(record['store']) / r['content']['object'] in planned}
        if not selected:
            continue
        marker = {'kind': KIND, 'manifestSha256': pin, 'members': sorted(selected),
                  'originalResultSha256': hashlib.sha256(result.read_bytes()).hexdigest(),
                  'resultHashIsSnapshotAtRetirement': True,
                  'originalCommandLogSha256': original_log_digest(roots[0], reference.parent / 'command.log'),
                  'allOriginalBytesVerifiedBeforeRetirement': True, 'compilerPayloadLocallyRestorable': False,
                  'compilerContentVerifiedBeforeRetirement': True,
                  'nonCompilerPayloadRetained': True,
                  'purpose': 'Ended temporary compiler members only; every database, unknown file and original failure remains.',
                  'regeneration': 'Re-run the fixed original test command; this does not reconstruct original compiler bytes or change its result.'}
        with marker_path(reference).open('x') as stream:
            json.dump(marker, stream, separators=(',', ':'))
        marker_path(reference).chmod(0o600)
    for path in payload:
        size = path.stat().st_blocks * 512
        path.unlink()
        report['removed'].append({'path': str(path), 'allocatedBytes': size, 'regenerable': True, 'kind': 'packed-mixed-compiler-cache'})
        report['allocatedBytesRemoved'] += size
    return report
