"""Verify and independently copy an externally pinned offline media tree.

No live database, source mutation, service activation or delivery is performed.
Failed output and its incomplete marker remain available for preservation.
"""
import base64
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

LIMIT = 128 * 1024 * 1024
SHA = re.compile(r'[a-f0-9]{64}')
os.umask(0o077)


def strict_json(data):
    def object_pairs(pairs):
        result = {}
        for name, value in pairs:
            if name in result:
                raise ValueError('Duplicate manifest key')
            result[name] = value
        return result
    def reject_constant(value):
        raise ValueError('Nonfinite manifest value: ' + value)
    return json.loads(data.decode('utf-8'), object_pairs_hook=object_pairs,
                      parse_constant=reject_constant)


def canonical(path):
    path = Path(path)
    if not path.is_absolute() or str(path) != os.path.abspath(path) or path.resolve() != path:
        raise ValueError('Canonical absolute path required')
    return path


def identity(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_uid, info.st_gid,
            info.st_nlink, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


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



def metadata(path, info):
    return {'mode': stat.S_IMODE(info.st_mode), 'uid': info.st_uid, 'gid': info.st_gid,
            'mtimeNs': str(info.st_mtime_ns), 'xattrs': attributes(path)}


def file_digest(path, expected):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        if identity(os.fstat(fd)) != identity(expected):
            raise ValueError('Source changed before reading')
        digest, size = hashlib.sha256(), 0
        while block := os.read(fd, 1024 * 1024):
            digest.update(block)
            size += len(block)
            if size > LIMIT:
                raise ValueError('Media tree exceeds bounded source limit')
        if size != expected.st_size or identity(os.fstat(fd)) != identity(expected) or identity(path.lstat()) != identity(expected):
            raise ValueError('Source changed during reading')
        return digest.hexdigest()
    finally:
        os.close(fd)


def inventory(root):
    root = canonical(root)
    rows, identities, size = [], {}, 0
    def visit(path, relative):
        nonlocal size
        info = path.lstat()
        if path.is_symlink() or path.resolve() != path or not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)):
            raise ValueError('Media tree contains an alias or special entry')
        identities[relative] = identity(info)
        row = {'path': relative, 'kind': 'directory' if stat.S_ISDIR(info.st_mode) else 'file', **metadata(path, info)}
        if stat.S_ISDIR(info.st_mode):
            rows.append(row)
            for name in sorted(os.listdir(path)):
                visit(path / name, name if relative == '.' else relative + '/' + name)
        else:
            if info.st_nlink != 1:
                raise ValueError('Media files require independent source inodes')
            size += info.st_size
            if size > LIMIT:
                raise ValueError('Media tree exceeds bounded source limit')
            row.update(bytes=info.st_size, sha256=file_digest(path, info))
            rows.append(row)
        if identity(path.lstat()) != identity(info):
            raise ValueError('Media tree changed during inventory')
        if len(rows) > 100000:
            raise ValueError('Media manifest exceeds bounded entry limit')
    visit(root, '.')
    return {'version': 1, 'kind': 'qgroup-offline-original-files', 'root': str(root), 'entries': rows}, identities


def validate_manifest(raw, root):
    if not isinstance(raw, dict) or set(raw) != {'version', 'kind', 'root', 'entries'} or type(raw['version']) is not int or raw['version'] != 1 or raw['kind'] != 'qgroup-offline-original-files' or raw['root'] != str(root):
        raise ValueError('Wrong externally pinned media manifest')
    rows = raw['entries']
    if not isinstance(rows, list) or not rows or len(rows) > 100000:
        raise ValueError('Invalid media entry count')
    seen, size = set(), 0
    for row in rows:
        if not isinstance(row, dict) or row.get('kind') not in {'file', 'directory'}:
            raise ValueError('Invalid media entry')
        expected = {'path', 'kind', 'mode', 'uid', 'gid', 'mtimeNs', 'xattrs'}
        if row['kind'] == 'file':
            expected |= {'bytes', 'sha256'}
        if set(row) != expected:
            raise ValueError('Invalid media entry fields')
        name = row['path']
        if not isinstance(name, str) or not name or name in seen or '\\' in name or '\0' in name or name != '.' and (name.startswith('/') or any(part in {'', '.', '..'} for part in name.split('/'))):
            raise ValueError('Unsafe media relative path')
        seen.add(name)
        if name != '.' and str(Path(name).parent) not in seen:
            raise ValueError('Media directory must precede its children')
        for field in ('mode', 'uid', 'gid'):
            if type(row[field]) is not int or row[field] < 0 or field == 'mode' and row[field] > 0o7777:
                raise ValueError('Invalid media metadata')
        if not isinstance(row['mtimeNs'], str) or not re.fullmatch(r'-?[0-9]+', row['mtimeNs']) or not isinstance(row['xattrs'], dict):
            raise ValueError('Invalid media time or attributes')
        for name, encoded in row['xattrs'].items():
            if not isinstance(name, str) or '\0' in name or not isinstance(encoded, str) or base64.b64encode(base64.b64decode(encoded, validate=True)).decode('ascii') != encoded:
                raise ValueError('Invalid encoded media attribute')
        if row['kind'] == 'file':
            if type(row['bytes']) is not int or row['bytes'] < 0 or not isinstance(row['sha256'], str) or not SHA.fullmatch(row['sha256']):
                raise ValueError('Invalid media content pin')
            size += row['bytes']
    if rows[0]['path'] != '.' or rows[0]['kind'] != 'directory' or size > LIMIT:
        raise ValueError('Invalid media root or tree size')
    return raw


def pinned(root, manifest_path, pin):
    root, manifest_path = canonical(root), canonical(manifest_path)
    parent = manifest_path.parent.lstat()
    info = manifest_path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size > 16 * 1024 * 1024 or not SHA.fullmatch(pin):
        raise ValueError('Private media manifest and external pin required')
    if file_digest(manifest_path, info) != pin:
        raise ValueError('External media manifest pin differs')
    fd = os.open(manifest_path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        if identity(os.fstat(fd)) != identity(info):
            raise ValueError('Media manifest replaced')
        data = b''
        while block := os.read(fd, 1024 * 1024):
            data += block
        if identity(os.fstat(fd)) != identity(info) or identity(manifest_path.lstat()) != identity(info) or hashlib.sha256(data).hexdigest() != pin:
            raise ValueError('Media manifest changed')
    finally:
        os.close(fd)
    expected = validate_manifest(strict_json(data), root)
    actual, source_identities = inventory(root)
    if actual != expected:
        raise ValueError('Original media inventory, metadata or content differs')
    def unchanged():
        current, identities = inventory(root)
        if current != expected or identities != source_identities or identity(manifest_path.lstat()) != identity(info) or file_digest(manifest_path, info) != pin or manifest_path.parent.lstat().st_ino != parent.st_ino:
            raise ValueError('Pinned media source changed')
    return expected, source_identities, unchanged


def set_metadata(path, row):
    current = path.lstat()
    if (current.st_uid, current.st_gid) != (row['uid'], row['gid']):
        os.chown(path, row['uid'], row['gid'], follow_symlinks=False)
    attributes(path, row['xattrs'])
    os.chmod(path, row['mode'], follow_symlinks=False)
    os.utime(path, ns=(current.st_atime_ns, int(row['mtimeNs'])), follow_symlinks=False)


def copy_tree(root, manifest_path, pin, destination):
    expected, identities, unchanged = pinned(root, manifest_path, pin)
    root = canonical(root)
    destination = Path(destination)
    parent = canonical(destination.parent)
    parent_info = parent.lstat()
    if not destination.is_absolute() or str(destination) != os.path.abspath(destination) or destination.exists() or destination.is_symlink() or root == destination or root in destination.parents or destination in root.parents:
        raise ValueError('A distinct new media destination is required')
    marker = Path(str(destination) + '.incomplete')
    with marker.open('x') as stream:
        stream.write('Original file copy incomplete; no activation or delivery.\n')
        stream.flush()
        os.fsync(stream.fileno())
    destination.mkdir(mode=0o700)
    try:
        for row in expected['entries']:
            target = destination if row['path'] == '.' else destination / row['path']
            source = root if row['path'] == '.' else root / row['path']
            if row['kind'] == 'directory':
                if row['path'] != '.':
                    target.mkdir(mode=0o700)
                continue
            fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW)
            out = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
            try:
                if identity(os.fstat(fd)) != identities[row['path']]:
                    raise ValueError('Original file changed before copying')
                copied = 0
                while block := os.read(fd, 1024 * 1024):
                    copied += len(block)
                    if copied > row['bytes']:
                        raise ValueError('Original file grew while copying')
                    view = memoryview(block)
                    while view:
                        written = os.write(out, view)
                        view = view[written:]
                os.fsync(out)
                if identity(os.fstat(fd)) != identities[row['path']] or identity(source.lstat()) != identities[row['path']] or os.fstat(fd).st_ino == os.fstat(out).st_ino and os.fstat(fd).st_dev == os.fstat(out).st_dev:
                    raise ValueError('Original copy source changed or shares an inode')
            finally:
                os.close(out)
                os.close(fd)
            set_metadata(target, row)
            descriptor = os.open(target, os.O_RDONLY | os.O_NOFOLLOW)
            try:
                os.fsync(descriptor)
            finally:
                os.close(descriptor)
        for row in reversed(expected['entries']):
            if row['kind'] == 'directory':
                directory = destination if row['path'] == '.' else destination / row['path']
                set_metadata(directory, row)
                descriptor = os.open(directory, os.O_RDONLY | os.O_NOFOLLOW)
                try:
                    os.fsync(descriptor)
                finally:
                    os.close(descriptor)
        actual, output_identities = inventory(destination)
        if {**actual, 'root': str(root)} != expected:
            raise ValueError('Copied media bytes or metadata differ')
        if any(identities[name][:2] == output_identities[name][:2] for name in identities):
            raise ValueError('Media output shares a source inode')
        unchanged()
        current_parent = parent.lstat()
        if (current_parent.st_dev, current_parent.st_ino) != (parent_info.st_dev, parent_info.st_ino):
            raise ValueError('Media destination parent replaced')
        marker.unlink()
        descriptor = os.open(parent, os.O_RDONLY | os.O_NOFOLLOW)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
        return {'passed': True, 'files': sum(row['kind'] == 'file' for row in expected['entries']),
                'entries': len(expected['entries']), 'manifestSha256': pin,
                'allBytesAndMetadataPreserved': True, 'independentInodes': True,
                'sourceUnchanged': True, 'deploymentPerformed': False, 'releaseEligible': False}
    except BaseException:
        # No deletion here: the bounded runner retains the original failure
        # and complete incomplete output before retiring a failed temporary.
        raise


if __name__ == '__main__':
    try:
        action, root, manifest_path, pin, *extra = sys.argv[1:]
        if action == 'verify' and not extra:
            expected, _, unchanged = pinned(root, manifest_path, pin)
            unchanged()
            result = {'passed': True, 'entries': len(expected['entries']), 'manifestSha256': pin}
        elif action == 'copy' and len(extra) == 1:
            result = copy_tree(root, manifest_path, pin, extra[0])
        else:
            raise ValueError('Expected verify/copy and canonical pinned offline sources')
        print(json.dumps(result))
    except Exception:
        print('Original files rejected; preserve source and incomplete output.', file=sys.stderr)
        raise
