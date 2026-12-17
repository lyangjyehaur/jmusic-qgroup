"""Account for a runner-created empty directory through its retained descriptor.

An unreadable fixture remains observable through the descriptor opened before
its test removes permissions. Unknown, replaced or nonempty directories still
fail accounting. No child can replace the parent process's retained descriptor.
"""
import errno
import fcntl
import os
from pathlib import Path
import stat
import sys

_owned = {}


def create(temporary):
    root = temporary / 'import-unreadable-fixture'
    root.mkdir(mode=0o700)
    path = root / 'unrelated'
    path.mkdir(mode=0o700)
    fd = os.open(path, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
    try:
        info = os.fstat(fd)
        if path.resolve() != path or os.listdir(fd) or info.st_uid != os.getuid():
            raise ValueError('empty fixture must be private, canonical and empty')
        _owned[path] = {'fd': fd, 'device': info.st_dev, 'inode': info.st_ino,
                        'uid': info.st_uid}
    except BaseException:
        os.close(fd)
        raise
    return root


def verify(path):
    row = _owned.get(path)
    if row is None:
        return False
    named, opened = path.lstat(), os.fstat(row['fd'])
    if (not stat.S_ISDIR(named.st_mode) or path.resolve() != path
            or (named.st_dev, named.st_ino, named.st_uid)
            != (row['device'], row['inode'], row['uid'])
            or (opened.st_dev, opened.st_ino, opened.st_uid)
            != (row['device'], row['inode'], row['uid'])
            or stat.S_IMODE(named.st_mode) not in {0, 0o700}
            or os.listdir(row['fd'])):
        raise ValueError('owned empty fixture identity or contents differ')
    return True


def accounts_for(error):
    return (error.errno == errno.EACCES and bool(error.filename)
            and verify(Path(error.filename)))


def finish(root):
    path = root / 'unrelated'
    row = _owned.get(path)
    if row is None:
        raise ValueError('empty fixture descriptor not retained')
    try:
        if not path.exists() and not path.is_symlink():
            if sys.platform == 'darwin':
                # APFS retains a positive link count on an open removed
                # directory. F_GETPATH preserves its last path; a rename
                # changes that path and must not be treated as removal.
                last_path = os.fsdecode(fcntl.fcntl(row['fd'], fcntl.F_GETPATH, bytes(1024)).split(b'\0')[0])
                removed = last_path == str(path) and not os.listdir(row['fd'])
            else:
                removed = os.fstat(row['fd']).st_nlink == 0
            if not removed:
                raise ValueError('empty fixture moved outside its owned path')
            return {'fixtureRoot': str(root), 'state': 'removed by completed fixture'}
        verify(path)
        before = path.lstat()
        # Only after the runner has stopped its children, restore readable
        # permissions for normal full-content failure preservation/cleanup.
        os.fchmod(row['fd'], 0o700)
        return {'fixtureRoot': str(root), 'state': 'empty original inode verified',
                'modeBeforeFinalization': stat.S_IMODE(before.st_mode),
                'mtimeNs': before.st_mtime_ns,
                'unreadableContentsVerifiedThroughRetainedDescriptor': True}
    finally:
        os.close(row['fd'])
        del _owned[path]
