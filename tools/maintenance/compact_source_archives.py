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


def verify(archive, files):
    expected = {item['path']: item for item in files}
    with tarfile.open(archive, 'r:gz') as source:
        for member in source.getmembers():
            path = Path(member.name)
            if path.is_absolute() or '..' in path.parts:
                raise ValueError('unsafe packed source member')
            if member.issym() or member.islnk():
                anchor = Path('/__qgroup_source__')
                parent = path.parent if member.issym() else Path()
                target = (anchor / parent / member.linkname).resolve()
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
                if member.mode != row['mode']:
                    raise ValueError('source mode differs: ' + row['path'])
    if expected:
        raise ValueError('source files missing from pack')


def pack(root, archive, provider):
    if not root.name.endswith('-archive') or not {'artifacts', 'private'} <= set(root.parts) or (root / '.git').is_dir():
        raise ValueError('only inactive private rehearsal archives may be packed')
    if archive.exists() or Path(str(root) + '.packed.json').exists():
        raise ValueError('pack already exists')
    files = inventory(root)
    archive.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    def include(member):
        return None if 'node_modules' in Path(member.name).parts else member
    with tarfile.open(archive, 'w:gz', compresslevel=6) as output:
        output.add(root, arcname='.', filter=include)
    archive.chmod(0o600)
    verify(archive, files)
    if inventory(root) != files:
        raise ValueError('source changed during packing')
    with archive.open('rb') as stream:
        archive_sha = digest(stream)
    record = {'originalRoot': str(root), 'archive': str(archive),
              'archiveSha256': archive_sha, 'files': files,
              'dependencyProvider': str(provider),
              'dependencyLinksExcludedAndRebuiltOnRestore': True,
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
    root, archive = Path(record['originalRoot']), Path(record['archive'])
    if not root.name.endswith('-archive') or not {'artifacts', 'private'} <= set(root.parts):
        raise ValueError('restore target must be a private rehearsal archive')
    if root.exists():
        raise ValueError('original source directory already exists')
    with archive.open('rb') as stream:
        if digest(stream) != record['archiveSha256']:
            raise ValueError('packed archive digest differs')
    verify(archive, record['files'])
    with tarfile.open(archive, 'r:gz') as source:
        directory_count = sum(member.isdir() for member in source)
    require_growth_space(root.parent, estimate_restore_bytes(
        (f.get('bytes', 0) for f in record['files']), directory_count))
    root.mkdir(mode=0o700)
    try:
        with tarfile.open(archive, 'r:gz') as source:
            # Every path and link was validated above, including on Python 3.9.
            source.extractall(root)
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
    args = parser.parse_args()
    if args.command == 'pack':
        record = pack(args.source.resolve(), args.archive.resolve(), args.provider.resolve())
        print(json.dumps({'filesVerified': len(record['files']), 'archive': record['archive']}))
    else:
        print(str(restore(args.reference)))


if __name__ == '__main__':
    main()
