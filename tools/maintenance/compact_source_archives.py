#!/usr/bin/env python3
"""Pack inactive rehearsal source trees with verified contents; restore on demand."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tarfile

from storage_budget import estimate_restore_bytes, require_growth_space
from compact_tar_archives import readable_archive
from compact_fixture_archives import private_descendant


def digest(stream):
    h = hashlib.sha256()
    for data in iter(lambda: stream.read(1024 * 1024), b''):
        h.update(data)
    return h.hexdigest()


def inventory(root):
    files = []
    for base, dirs, names in os.walk(root, followlinks=False):
        dirs[:] = [d for d in dirs if d != 'node_modules']
        for name in [*dirs, *names]:
            if name == 'node_modules':
                continue  # A dangling dependency link appears in names, not dirs.
            file = Path(base, name)
            relative = file.relative_to(root).as_posix()
            if file.is_symlink():
                files.append({'path': relative, 'link': os.readlink(file)})
            elif file.is_file():
                with file.open('rb') as stream:
                    pin = digest(stream)
                files.append({'path': relative, 'sha256': pin,
                              'bytes': file.stat().st_size,
                              'mode': file.stat().st_mode & 0o777})
    return sorted(files, key=lambda item: item['path'])


def selected_name(name, prefix):
    path = Path(name)
    if path.is_absolute() or '..' in path.parts:
        raise ValueError('unsafe packed source member')
    if not prefix:
        return path
    anchor = Path(prefix)
    if anchor.is_absolute() or '..' in anchor.parts:
        raise ValueError('unsafe archive member prefix')
    return path.relative_to(anchor) if path.is_relative_to(anchor) else None


def verify(archive, files, prefix='', restore_modes=False):
    with readable_archive(archive):
        return verify_expanded(archive, files, prefix, restore_modes)


def verify_expanded(archive, files, prefix='', restore_modes=False):
    expected = {item['path']: item for item in files}
    with tarfile.open(archive, 'r:*') as source:
        for member in source.getmembers():
            path = selected_name(member.name, prefix)
            if path is None:
                continue
            if member.issym() or member.islnk():
                anchor = Path('/__qgroup_source__')
                parent = path.parent if member.issym() else Path()
                link = member.linkname if member.issym() else selected_name(member.linkname, prefix)
                if link is None:
                    raise ValueError('source link escapes selected tree')
                target = (anchor / parent / link).resolve()
                if not target.is_relative_to(anchor):
                    raise ValueError('source link escapes archive')
            if member.isdir():
                continue
            row = expected.pop(path.as_posix())
            if 'link' in row:
                if not member.issym() or member.linkname != row['link']:
                    raise ValueError('source link differs')
            else:
                with source.extractfile(member) as stream:
                    pin = digest(stream)
                if pin != row['sha256'] or member.size != row['bytes'] and not member.islnk():
                    raise ValueError('source bytes differ: ' + row['path'])
                if not restore_modes and member.mode != row['mode']:
                    raise ValueError('source mode differs: ' + row['path'])
    if expected:
        raise ValueError('source files missing from pack')


def source_root_allowed(root, explicitly_selected=False):
    return (private_descendant(root) and (root.name.endswith('-archive') or explicitly_selected)
            and root.name not in {'private', '.git', 'node_modules', 'runtime'}
            and not (root / '.git').exists() and not (root / '.git').is_symlink()
            and not (root / 'native-release.json').exists())


def pack(root, archive, provider, inactive_source_tree=False, reuse_archive=False, member_prefix=''):
    if not source_root_allowed(root, inactive_source_tree):
        raise ValueError('only inactive private rehearsal archives may be packed')
    if (archive.exists() and not reuse_archive) or Path(str(root) + '.packed.json').exists():
        raise ValueError('pack already exists')
    files = inventory(root)
    directory_modes = []
    for base, dirs, _ in os.walk(root, followlinks=False):
        dirs[:] = [d for d in dirs if d != 'node_modules' and not Path(base, d).is_symlink()]
        path = Path(base)
        directory_modes.append({'path': path.relative_to(root).as_posix(), 'mode': path.stat().st_mode & 0o777})
    archive.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    def include(member):
        return None if 'node_modules' in Path(member.name).parts else member
    if not reuse_archive:
        with tarfile.open(archive, 'w:gz', compresslevel=6) as output:
            output.add(root, arcname='.', filter=include)
        archive.chmod(0o600)
    verify(archive, files, member_prefix, reuse_archive)
    if inventory(root) != files:
        raise ValueError('source changed during packing')
    with archive.open('rb') as stream:
        archive_sha = digest(stream)
    record = {'originalRoot': str(root), 'archive': str(archive),
              'archiveSha256': archive_sha, 'files': files,
              'dependencyProvider': str(provider),
              'dependencyLinksExcludedAndRebuiltOnRestore': True,
              'inactiveSourceTreeExplicitlySelected': inactive_source_tree,
              'originalArchiveReused': reuse_archive,
              'archiveMemberPrefix': member_prefix,
              'originalModesRestoredFromInventory': reuse_archive,
              'originalDirectoryModes': directory_modes,
              'allOriginalSourceAndRuntimeBytesAndModesVerified': True,
              'rehearsalOnly': True, 'productionReleasePackage': False,
              'restoreCommand': 'python3 tools/maintenance/compact_source_archives.py '
                               'restore --reference <source-archive.packed.json>'}
    reference = Path(str(root) + '.packed.json')
    with reference.open('x') as output:
        json.dump(record, output, indent=2)
        output.write('\n')
    reference.chmod(0o600)
    shutil.rmtree(root)
    return record


def restore(reference):
    record = json.loads(reference.read_text())
    with readable_archive(Path(record['archive'])):
        return restore_expanded(reference)


def restore_expanded(reference):
    record = json.loads(reference.read_text())
    root, archive = Path(record['originalRoot']), Path(record['archive'])
    if not source_root_allowed(root, record.get('inactiveSourceTreeExplicitlySelected', False)):
        raise ValueError('restore target must be a private rehearsal archive')
    if root.exists():
        raise ValueError('original source directory already exists')
    with archive.open('rb') as stream:
        if digest(stream) != record['archiveSha256']:
            raise ValueError('packed archive digest differs')
    prefix = record.get('archiveMemberPrefix', '')
    verify(archive, record['files'], prefix, record.get('originalModesRestoredFromInventory', False))
    with tarfile.open(archive, 'r:*') as source:
        directory_count = sum(member.isdir() and selected_name(member.name, prefix) is not None for member in source)
    require_growth_space(root.parent, estimate_restore_bytes(
        (f.get('bytes', 0) for f in record['files']), directory_count))
    root.mkdir(mode=0o700)
    try:
        archive_directory_modes = []
        with tarfile.open(archive, 'r:*') as source:
            expected = {row['path']: row for row in record['files']}
            for member in source:
                path = selected_name(member.name, prefix)
                if path is None:
                    continue
                if member.isdir():
                    (root / path).mkdir(parents=True, exist_ok=True, mode=0o700)
                    archive_directory_modes.append({'path': path.as_posix(), 'mode': member.mode})
                    continue
                row = expected[path.as_posix()]
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                if 'link' in row:
                    target.symlink_to(row['link'])
                else:
                    # Read hard-link members as bytes too: writable sources
                    # must never share an inode after restoration.
                    with source.extractfile(member) as stream, target.open('xb') as output:
                        shutil.copyfileobj(stream, output)
                    target.chmod(row['mode'])
        directory_modes = record.get('originalDirectoryModes', archive_directory_modes)
        for row in sorted(directory_modes, key=lambda row: -len(Path(row['path']).parts)):
            path = selected_name(row['path'], '')
            (root / path).mkdir(parents=True, exist_ok=True, mode=0o700)
            (root / path).chmod(row['mode'])
    except Exception:
        shutil.rmtree(root)
        raise
    if inventory(root) != record['files']:
        raise ValueError('restored source differs')
    if not (root / 'package.json').is_file():
        return root  # Preserved empty/partial failed archives have no runtime to install.
    provider = Path(record['dependencyProvider'])
    modules = root / 'node_modules'
    modules.mkdir(mode=0o700)
    for dependency in provider.iterdir():
        if dependency.name != '@qgroup':
            (modules / dependency.name).symlink_to(dependency.resolve())
    workspace = modules / '@qgroup'
    workspace.mkdir(mode=0o700)
    for parent in ['packages', 'apps']:
        for package in (root / parent).iterdir():
            manifest = package / 'package.json'
            if manifest.is_file():
                name = json.loads(manifest.read_text()).get('name', '')
                if name.startswith('@qgroup/'):
                    (workspace / name.split('/')[1]).symlink_to(package)
    return root


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['pack', 'restore'])
    parser.add_argument('--source', type=Path)
    parser.add_argument('--archive', type=Path)
    parser.add_argument('--provider', type=Path)
    parser.add_argument('--reference', type=Path)
    parser.add_argument('--inactive-source-tree', action='store_true',
                        help='Explicitly select a reviewed inactive source copy; never a Git checkout or native package')
    parser.add_argument('--reuse-archive', action='store_true',
                        help='Verify and reuse an existing archive without creating another copy')
    parser.add_argument('--member-prefix', default='', help='Root prefix of the selected source tree in a reused archive')
    args = parser.parse_args()
    if args.command == 'pack':
        record = pack(args.source.resolve(), args.archive.resolve(), args.provider.resolve(),
                      args.inactive_source_tree, args.reuse_archive, args.member_prefix)
        print(json.dumps({'filesVerified': len(record['files']), 'archive': record['archive']}))
    else:
        print(str(restore(args.reference)))


if __name__ == '__main__':
    main()
