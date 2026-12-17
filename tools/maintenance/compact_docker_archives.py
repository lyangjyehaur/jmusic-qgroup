#!/usr/bin/env python3
"""Deduplicate historical Docker tar contents; restore exact decompressed tar bytes.

Gzip wrapper bytes are retired, with their original digest retained as provenance.
Native release packages and non-Docker archives are never compacted.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import tarfile
import tempfile

from storage_budget import estimate_restore_bytes, require_growth_space

BLOCK = 1024 * 1024


def chunks(stream, size=None):
    while size is None or size:
        data = stream.read(BLOCK if size is None else min(BLOCK, size))
        if not data:
            if size:
                raise ValueError('truncated archive segment')
            return
        yield data
        if size is not None:
            size -= len(data)


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for data in chunks(stream):
            h.update(data)
    return h.hexdigest()


def replay(record, store, output=None):
    marker = Path(record['originalPath'] + '.packed.json.retired.json') if record.get('originalPath') else None
    if marker is not None and marker.exists():
        retirement = json.loads(marker.read_text())
        if (retirement.get('referenceSha256') != digest(Path(record['originalPath'] + '.packed.json'))
                or retirement.get('tarSha256') != record['tarSha256']):
            raise ValueError('historical Docker retirement marker differs')
        raise ValueError('historical Docker payload explicitly retired: ' + retirement.get('reason', str(marker)))
    h = hashlib.sha256()
    total = 0
    for segment in record['segments']:
        item = store / segment['object']
        opener = gzip.open if segment['encoding'] == 'gzip' else open
        part = hashlib.sha256()
        size = 0
        with opener(item, 'rb') as stream:
            for data in chunks(stream):
                part.update(data)
                h.update(data)
                size += len(data)
                total += len(data)
                if output is not None:
                    output.write(data)
        if part.hexdigest() != segment['sha256'] or size != segment['bytes']:
            raise ValueError('corrupt content object: ' + str(item))
    if h.hexdigest() != record['tarSha256'] or total != record['tarBytes']:
        raise ValueError('reconstructed tar differs from original')


def store_segment(stream, size, store):
    h = hashlib.sha256()
    with tempfile.NamedTemporaryFile(dir=store, delete=False) as raw:
        path = Path(raw.name)
        for data in chunks(stream, size):
            h.update(data)
            raw.write(data)
    pin = h.hexdigest()
    for encoding, suffix in [('gzip', '.gz'), ('raw', '.raw')]:
        target = store / (pin + suffix)
        if target.exists():
            path.unlink()
            return {'object': target.name, 'encoding': encoding,
                    'sha256': pin, 'bytes': size}
    zipped = path.with_suffix('.gz')
    with path.open('rb') as source, zipped.open('xb') as output:
        with gzip.GzipFile(fileobj=output, mode='wb', mtime=0) as compressed:
            for data in chunks(source):
                compressed.write(data)
    if zipped.stat().st_size + 4096 < size:
        target = store / (pin + '.gz')
        os.replace(zipped, target)
        path.unlink()
        encoding = 'gzip'
    else:
        target = store / (pin + '.raw')
        os.replace(path, target)
        zipped.unlink()
        encoding = 'raw'
    target.chmod(0o600)
    return {'object': target.name, 'encoding': encoding,
            'sha256': pin, 'bytes': size}


def pack(source, store, remove_original=False):
    reference = Path(str(source) + '.packed.json')
    if reference.exists():
        raise ValueError('reference already exists: ' + str(reference))
    original_sha = digest(source)
    original_info = source.stat()
    store.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(dir=store) as temporary:
        raw = Path(temporary) / 'archive.tar'
        opener = gzip.open if source.name.endswith('.gz') else open
        with opener(source, 'rb') as stream, raw.open('xb') as output:
            for data in chunks(stream):
                output.write(data)
        try:
            archive = tarfile.open(raw, 'r:')
        except tarfile.ReadError:
            return None
        with archive:
            members = archive.getmembers()
            names = {item.name.lstrip('./') for item in members}
            if 'manifest.json' not in names and not {'index.json', 'oci-layout'} <= names:
                return None
            by_name = {item.name.lstrip('./'): item for item in members}
            if 'manifest.json' in names:
                value = json.load(archive.extractfile(by_name['manifest.json']))
                if not isinstance(value, list) or not value or not all(
                    isinstance(item, dict) and isinstance(item.get('Config'), str)
                    and isinstance(item.get('Layers'), list)
                    and all(isinstance(layer, str) for layer in item['Layers'])
                    for item in value
                ):
                    return None
            else:
                value = json.load(archive.extractfile(by_name['index.json']))
                layout = json.load(archive.extractfile(by_name['oci-layout']))
                if value.get('schemaVersion') != 2 or not isinstance(value.get('manifests'), list) or layout.get('imageLayoutVersion') != '1.0.0':
                    return None
            for item in members:
                path = Path(item.name)
                if path.is_absolute() or '..' in path.parts:
                    raise ValueError('unsafe Docker archive member')
                normalized = item.name.lstrip('./')
                if item.isfile() and normalized.startswith('blobs/sha256/'):
                    with archive.extractfile(item) as stream:
                        h = hashlib.sha256()
                        for data in chunks(stream):
                            h.update(data)
                    if h.hexdigest() != normalized.rsplit('/', 1)[-1]:
                        raise ValueError('Docker content digest mismatch')
        record = {'originalPath': str(source), 'originalArchiveSha256': original_sha,
                  'originalArchiveBytes': original_info.st_size,
                  'originalMode': original_info.st_mode & 0o777,
                  'tarSha256': digest(raw), 'tarBytes': raw.stat().st_size,
                  'store': str(store), 'segments': [], 'memberCount': len(members),
                  'dockerContentsAndIdentityUnchanged': True,
                  'gzipWrapperBytesRetired': source.name.endswith('.gz'),
                  'restoreCommand': 'python3 tools/maintenance/compact_docker_archives.py '
                                   'restore --reference <packed.json> --output <new.tar>'}
        cursor = 0
        with raw.open('rb') as stream:
            for item in members:
                header_size = item.offset_data - cursor
                if header_size < 0:
                    raise ValueError('overlapping Docker tar members')
                if header_size:
                    record['segments'].append(store_segment(stream, header_size, store))
                if item.size:
                    record['segments'].append(store_segment(stream, item.size, store))
                cursor = item.offset_data + item.size
            if raw.stat().st_size > cursor:
                record['segments'].append(store_segment(stream, raw.stat().st_size - cursor, store))
        replay(record, store)
        if digest(source) != original_sha:
            raise ValueError('source changed during compaction')
        with reference.open('x') as output:
            json.dump(record, output, indent=2)
            output.write('\n')
        reference.chmod(0o600)
        if remove_original:
            source.unlink()
        return record


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    packing = commands.add_parser('pack')
    packing.add_argument('--source', type=Path, required=True)
    packing.add_argument('--store', type=Path, required=True)
    packing.add_argument('--remove-original', action='store_true')
    restoring = commands.add_parser('restore')
    restoring.add_argument('--reference', type=Path, required=True)
    restoring.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.command == 'pack':
        record = pack(args.source.resolve(), args.store.resolve(), args.remove_original)
        print(json.dumps({'packed': record is not None,
                          'tarSha256': record['tarSha256'] if record else None}))
    else:
        record = json.loads(args.reference.read_text())
        if args.output.exists():
            raise ValueError('output already exists')
        require_growth_space(args.output.parent, estimate_restore_bytes([record['tarBytes']]))
        created = False
        try:
            with args.output.open('xb') as output:
                created = True
                replay(record, Path(record['store']), output)
        except Exception:
            if created:
                args.output.unlink(missing_ok=True)
            raise
        args.output.chmod(record['originalMode'])
        print(json.dumps({'output': str(args.output), 'sha256': digest(args.output),
                          'gzipWrapperBytesRecreated': False}))


if __name__ == '__main__':
    main()
