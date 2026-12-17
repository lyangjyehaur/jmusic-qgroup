#!/usr/bin/env python3
"""Retire inactive private test fixtures into verified content objects.

Restore each file separately, including databases; no writable hard links are used.
"""
import argparse
import base64
import ctypes
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys

from compact_docker_archives import store_segment
from storage_budget import estimate_restore_bytes, require_growth_space


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for data in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(data)
    return h.hexdigest()


def attributes(path, values=None):
    """Use Darwin's native interface, absent from Python's os module on macOS."""
    if sys.platform != 'darwin':
        if values is None:
            return {name: base64.b64encode(os.getxattr(path, name)).decode()
                    for name in sorted(os.listxattr(path))}
        for name in os.listxattr(path):
            if name not in values:
                os.removexattr(path, name)
        for name, value in values.items():
            os.setxattr(path, name, base64.b64decode(value, validate=True))
        return
    native = ctypes.CDLL(None, use_errno=True)
    raw = os.fsencode(path)
    native.listxattr.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int]
    native.listxattr.restype = ctypes.c_ssize_t
    native.getxattr.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_void_p,
                               ctypes.c_size_t, ctypes.c_uint32, ctypes.c_int]
    native.getxattr.restype = ctypes.c_ssize_t
    size = native.listxattr(raw, None, 0, 0)
    if size < 0:
        raise OSError(ctypes.get_errno(), 'listxattr failed')
    names = ctypes.create_string_buffer(size)
    if native.listxattr(raw, names, size, 0) != size:
        raise OSError('attributes changed while reading')
    found = {}
    for name in sorted(n for n in names.raw.split(b'\0') if n):
        size = native.getxattr(raw, name, None, 0, 0, 0)
        if size < 0:
            raise OSError(ctypes.get_errno(), 'getxattr failed')
        data = ctypes.create_string_buffer(size)
        if native.getxattr(raw, name, data, size, 0, 0) != size:
            raise OSError('attribute changed while reading')
        found[os.fsdecode(name)] = base64.b64encode(data.raw).decode()
    if values is None:
        return found
    native.removexattr.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int]
    native.setxattr.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_void_p,
                               ctypes.c_size_t, ctypes.c_uint32, ctypes.c_int]
    for name in found.keys() - values.keys():
        if native.removexattr(raw, os.fsencode(name), 0):
            raise OSError(ctypes.get_errno(), 'removexattr failed')
    for name, value in values.items():
        data = base64.b64decode(value, validate=True)
        if native.setxattr(raw, os.fsencode(name), data, len(data), 0, 0):
            raise OSError(ctypes.get_errno(), 'setxattr failed')


def inventory(root):
    files, directories = [], []
    for base, dirs, names in os.walk(root, followlinks=False):
        for path in [Path(base), *(Path(base, name) for name in names)]:
            info = path.lstat()
            if not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)):
                raise ValueError('fixture contains a link or special file')
            # UF_COMPRESSED describes transparent storage, not readable bytes
            # or operation metadata; restored files need not use that encoding.
            storage_compression = getattr(stat, 'UF_COMPRESSED', 0x20) if sys.platform == 'darwin' else 0
            if getattr(info, 'st_flags', 0) & ~storage_compression:
                raise ValueError('fixture has unsupported filesystem flags')
            row = {'path': path.relative_to(root).as_posix(),
                   'mode': info.st_mode & 0o777, 'uid': info.st_uid, 'gid': info.st_gid,
                   'mtimeNs': info.st_mtime_ns, 'xattrs': attributes(path)}
            if path.is_dir():
                directories.append(row)
            else:
                row.update({'bytes': info.st_size, 'sha256': digest(path)})
                files.append(row)
        if any(Path(base, name).is_symlink() for name in dirs):
            raise ValueError('fixture contains a directory link')
    return {'files': sorted(files, key=lambda x: x['path']),
            'directories': sorted(directories, key=lambda x: x['path'])}


def safe_relative(value, directory=False):
    p = Path(value)
    if not isinstance(value, str) or p.is_absolute() or '..' in p.parts or (value == '.' and not directory):
        raise ValueError('unsafe fixture member')
    if p.as_posix() != value:
        raise ValueError('non-canonical fixture member')
    return p


def verify(record):
    if record.get('kind') != 'content-addressed-test-fixtures-v1':
        raise ValueError('unsupported fixture reference')
    paths = set()
    for row in record['directories']:
        safe_relative(row['path'], directory=True)
        if row['path'] in paths:
            raise ValueError('duplicate fixture member')
        paths.add(row['path'])
    checked = {}
    for row in record['files']:
        safe_relative(row['path'])
        if row['path'] in paths or row['sha256'] != row['content']['sha256'] or row['bytes'] != row['content']['bytes']:
            raise ValueError('fixture reference differs')
        paths.add(row['path'])
        item = row['content']
        if not re.fullmatch('[0-9a-f]{64}\\.(gz|raw)', item['object']):
            raise ValueError('unsafe fixture content object')
        if item['encoding'] not in {'gzip', 'raw'} or item['object'] != item['sha256'] + ('.gz' if item['encoding'] == 'gzip' else '.raw'):
            raise ValueError('content encoding differs')
        pin = (item['sha256'], item['bytes'])
        if item['object'] in checked:
            if checked[item['object']] != pin:
                raise ValueError('content object has conflicting metadata')
            continue
        h, size = hashlib.sha256(), 0
        opener = gzip.open if item['encoding'] == 'gzip' else open
        with opener(Path(record['store']) / item['object'], 'rb') as stream:
            for data in iter(lambda: stream.read(1024 * 1024), b''):
                h.update(data)
                size += len(data)
        if (h.hexdigest(), size) != pin:
            raise ValueError('fixture content corrupt')
        checked[item['object']] = pin
    return len(checked)


def private_descendant(path):
    # The nearest artifacts root owns the path. A public tree nested in a
    # private runner temporary directory must not inherit that outer consent.
    indexes = [index for index, part in enumerate(path.parts) if part == 'artifacts']
    return bool(path.is_absolute() and indexes
                and path.parts[indexes[-1]:indexes[-1] + 2] == ('artifacts', 'private')
                and len(path.parts) > indexes[-1] + 2)


def fixture_root_allowed(root, explicitly_selected=False):
    return private_descendant(root) and (
        explicitly_selected is True or bool(re.fullmatch('.+-evidence-v[0-9]+', root.name)))


def pack(root, store, remove_original, inactive_test_tree=False):
    if not fixture_root_allowed(root, inactive_test_tree) or root.is_symlink():
        raise ValueError('only inactive private test evidence trees may be retired')
    if store == root or store.is_relative_to(root) or not private_descendant(store):
        raise ValueError('content store must be outside the fixture tree in private artifacts')
    if inactive_test_tree:
        for base, directories, names in os.walk(root, followlinks=False):
            if {'.git', 'node_modules'} & set(directories + names):
                raise ValueError('source checkouts and dependency trees cannot be retired as fixtures')
    reference = Path(str(root) + '.packed.json')
    if reference.exists():
        raise ValueError('reference already exists')
    original = inventory(root)
    if any(row['bytes'] * 2 > 512 * 1024 ** 2 for row in original['files']):
        raise ValueError('single fixture object would exceed the 512 MiB stage budget')
    store.mkdir(parents=True, exist_ok=True, mode=0o700)
    record = {'kind': 'content-addressed-test-fixtures-v1', 'originalRoot': str(root),
              'store': str(store), **original, 'productionReleasePackage': False,
              'restoreCommand': 'python3 tools/maintenance/compact_fixture_archives.py '
                                'restore --reference <fixture-tree.packed.json>'}
    if inactive_test_tree:
        record['inactiveTestTreeExplicitlySelected'] = True
    new_object_bytes = 0
    metadata_reserve = len(json.dumps(record).encode()) + 5 * 1024 ** 2
    for row in record['files']:
        existed = any((store / (row['sha256'] + suffix)).exists() for suffix in ['.gz', '.raw'])
        if not existed and new_object_bytes + metadata_reserve + row['bytes'] * 2 > 512 * 1024 ** 2:
            raise ValueError('fixture packing would exceed the 512 MiB stage budget')
        with (root / row['path']).open('rb') as stream:
            item = store_segment(stream, row['bytes'], store)
        if item['sha256'] != row['sha256']:
            raise ValueError('fixture changed during packing')
        if not existed:
            new_object_bytes += (store / item['object']).stat().st_blocks * 512
        row['content'] = item
    objects = verify(record)
    current = inventory(root)
    expected = {'files': [{k: v for k, v in row.items() if k != 'content'} for row in record['files']],
                'directories': record['directories']}
    if current != expected:
        raise ValueError('fixture changed before retirement')
    with reference.open('x') as output:
        json.dump(record, output, indent=2)
        output.write('\n')
    reference.chmod(0o600)
    if remove_original:
        shutil.rmtree(root)
    return {'reference': str(reference), 'filesVerified': len(record['files']), 'contentObjects': objects,
            'originalRemoved': remove_original}


def restore(reference, without_retired_caches=False):
    from retired_compile_caches import retired
    marker = Path(str(reference) + '.retired.json')
    if marker.exists() and retired(reference):
        raise ValueError('regenerable compiler cache was retired; original payload is not locally restorable')
    record = json.loads(reference.read_text())
    from retired_mixed_compile_caches import retired_members
    excluded = retired_members(reference)
    if excluded and not without_retired_caches:
        raise ValueError('compiler members retired; explicitly use --without-retired-caches for the retained evidence')
    if excluded:
        record = {**record, 'files': [r for r in record['files'] if r['path'] not in excluded]}
    verify(record)  # Validate every member and object before creating any output.
    root = Path(record['originalRoot'])
    if not fixture_root_allowed(root, record.get('inactiveTestTreeExplicitlySelected', False)):
        raise ValueError('unsafe fixture restore root')
    if root.exists():
        raise ValueError('fixture root already exists')
    require_growth_space(root.parent, estimate_restore_bytes(
        (row['bytes'] for row in record['files']), len(record['directories'])))
    root.mkdir(mode=0o700)
    try:
        for row in sorted(record['directories'], key=lambda x: len(Path(x['path']).parts)):
            (root / row['path']).mkdir(mode=0o700, exist_ok=True)
        for row in record['files']:
            item = row['content']
            opener = gzip.open if item['encoding'] == 'gzip' else open
            with opener(Path(record['store']) / item['object'], 'rb') as source, (root / row['path']).open('xb') as output:
                shutil.copyfileobj(source, output, 1024 * 1024)
        for row in [*record['files'], *sorted(record['directories'], key=lambda x: -len(Path(x['path']).parts))]:
            p = root / row['path']
            info = p.stat()
            if (info.st_uid, info.st_gid) != (row['uid'], row['gid']):
                os.chown(p, row['uid'], row['gid'])
            p.chmod(row['mode'])
            attributes(p, row['xattrs'])
            os.utime(p, ns=(row['mtimeNs'], row['mtimeNs']))
        expected = {'files': [{k: v for k, v in row.items() if k != 'content'} for row in record['files']],
                    'directories': record['directories']}
        if inventory(root) != expected:
            raise ValueError('restored fixture bytes or metadata differ')
    except Exception:
        shutil.rmtree(root)
        raise
    return {'restoredRoot': str(root), 'filesVerified': len(record['files']), 'writableHardLinksUsed': False,
            'regenerableCompilerMembersExcluded': len(excluded), 'originalCompleteTemporaryRestored': not excluded}


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    packing = sub.add_parser('pack')
    packing.add_argument('--source', type=Path, required=True)
    packing.add_argument('--store', type=Path, required=True)
    packing.add_argument('--remove-original', action='store_true')
    packing.add_argument('--inactive-test-tree', action='store_true',
                         help='explicitly select a reviewed inactive private test tree with another name; '
                              'never use for source checkouts, dependencies or production packages')
    restoring = sub.add_parser('restore')
    restoring.add_argument('--reference', type=Path, required=True)
    restoring.add_argument('--without-retired-caches', action='store_true')
    checking = sub.add_parser('verify')
    checking.add_argument('--reference', type=Path, required=True)
    args = parser.parse_args()
    if args.command == 'pack':
        result = pack(args.source.resolve(), args.store.resolve(), args.remove_original, args.inactive_test_tree)
    elif args.command == 'restore':
        result = restore(args.reference, args.without_retired_caches)
    else:
        result = {'contentObjectsVerified': verify(json.loads(args.reference.read_text()))}
    print(json.dumps(result))


if __name__ == '__main__':
    main()
