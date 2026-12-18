#!/usr/bin/env python3
"""Deduplicate inactive private tar archives and reproduce their exact original bytes.

Native release packages are excluded. Gzip headers and trailers remain literal;
retirement requires reproducing the original compressed SHA with local zlib.
"""
import argparse
import base64
from contextlib import contextmanager
import gzip
import hashlib
import json
import os
from pathlib import Path
from retained_gzip_metadata import read_bytes as read_gzip_metadata_bytes, read_json as read_gzip_metadata_json
import re
import struct
import tarfile
import tempfile
import zlib

from compact_docker_archives import chunks, digest, store_segment
from compact_fixture_archives import private_descendant
from storage_budget import estimate_restore_bytes, require_growth_space


KIND = 'exact-private-tar-v1'


def gzip_header(source):
    with source.open('rb') as stream:
        header = stream.read(10)
        if len(header) != 10 or header[:3] != b'\x1f\x8b\x08' or header[3] & 0xe0:
            raise ValueError('unsupported gzip header')
        flags = header[3]
        if flags & 4:
            size = stream.read(2)
            if len(size) != 2:
                raise ValueError('truncated gzip extra header')
            extra = stream.read(struct.unpack('<H', size)[0])
            if len(extra) != struct.unpack('<H', size)[0]:
                raise ValueError('truncated gzip extra header')
            header += size + extra
        for flag in (8, 16):
            if flags & flag:
                while True:
                    byte = stream.read(1)
                    if not byte or len(header) > 1024 * 1024:
                        raise ValueError('invalid gzip text header')
                    header += byte
                    if byte == b'\0':
                        break
        if flags & 2:
            checksum = stream.read(2)
            if len(checksum) != 2:
                raise ValueError('truncated gzip header checksum')
            header += checksum
        stream.seek(-8, 2)
        return header, stream.read(8)


def tar_chunks(record):
    total, whole = 0, hashlib.sha256()
    for segment in record['segments']:
        part, size = hashlib.sha256(), 0
        if 'literal' in segment:
            data = base64.b64decode(segment['literal'], validate=True)
            iterator = (data,)
            stream = None
        else:
            name = segment['object']
            encoding = segment['encoding']
            suffix = '.gz' if encoding == 'gzip' else '.raw'
            if (encoding not in {'gzip', 'raw'} or not re.fullmatch('[0-9a-f]{64}', segment['sha256'])
                    or name != segment['sha256'] + suffix):
                raise ValueError('unsafe archive content object')
            opener = gzip.open if encoding == 'gzip' else open
            stream = opener(Path(record['store']) / name, 'rb')
            iterator = chunks(stream)
        try:
            for data in iterator:
                size += len(data)
                total += len(data)
                part.update(data)
                whole.update(data)
                yield data
        finally:
            if stream is not None:
                stream.close()
        if (size, part.hexdigest()) != (segment['bytes'], segment['sha256']):
            raise ValueError('archive content object differs')
    if (total, whole.hexdigest()) != (record['tarBytes'], record['tarSha256']):
        raise ValueError('reconstructed tar differs')


def replay(record, output=None, level=None):
    total, pin = 0, hashlib.sha256()
    def write(data):
        nonlocal total
        total += len(data)
        pin.update(data)
        if output is not None:
            output.write(data)
    if record['encoding'] == 'gzip':
        write(base64.b64decode(record['gzipHeader'], validate=True))
        compressor = zlib.compressobj(record['compressionLevel'] if level is None else level,
                                      zlib.DEFLATED, -15)
        for data in tar_chunks(record):
            write(compressor.compress(data))
        write(compressor.flush())
        write(base64.b64decode(record['gzipTrailer'], validate=True))
    elif record['encoding'] == 'tar':
        for data in tar_chunks(record):
            write(data)
    else:
        raise ValueError('unsupported archive encoding')
    return {'sha256': pin.hexdigest(), 'bytes': total}


def load(reference):
    wrapper = json.loads(reference.read_text())
    if wrapper.get('kind') != KIND:
        raise ValueError('unsupported tar reference')
    manifest = Path(wrapper['manifest'])
    if not private_descendant(manifest) or hashlib.sha256(read_gzip_metadata_bytes(manifest)).hexdigest() != wrapper['manifestSha256']:
        raise ValueError('tar manifest differs')
    record = read_gzip_metadata_json(manifest)
    if any(record.get(key) != wrapper.get(key) for key in ['kind', 'originalPath', 'archiveSha256', 'archiveBytes']):
        raise ValueError('tar reference differs')
    if not private_descendant(Path(record['store'])):
        raise ValueError('unsafe archive content store')
    return record


def pack(source, store, remove_original=False):
    if not private_descendant(source) or source.is_symlink() or not private_descendant(store):
        raise ValueError('only explicitly reviewed inactive private archives may be packed')
    reference = Path(str(source) + '.packed.json')
    manifest = Path(str(source) + '.members.json.gz')
    if reference.exists() or manifest.exists():
        raise ValueError('archive already has a reference')
    info, source_sha = source.stat(), digest(source)
    # Historical rehearsal files can be gzip streams named *.tar. The bytes,
    # rather than the extension, determine how to reconstruct the archive.
    with source.open('rb') as stream:
        encoding = 'gzip' if stream.read(3) == b'\x1f\x8b\x08' else 'tar'
    record = {'kind': KIND, 'originalPath': str(source), 'archiveSha256': source_sha,
              'archiveBytes': info.st_size, 'originalMode': info.st_mode & 0o777,
              'encoding': encoding, 'store': str(store), 'segments': [],
              'zlibVersion': zlib.ZLIB_RUNTIME_VERSION, 'productionReleasePackage': False}
    if encoding == 'gzip':
        header, trailer = gzip_header(source)
        record.update({'gzipHeader': base64.b64encode(header).decode(),
                       'gzipTrailer': base64.b64encode(trailer).decode()})
    store.mkdir(mode=0o700, parents=True, exist_ok=True)
    # The gzip size is an estimate only (ISIZE wraps at 4 GiB); the streaming
    # limit below independently rejects archives that exceed this stage budget.
    raw_estimate = struct.unpack('<I', trailer[4:])[0] if encoding == 'gzip' else info.st_size
    # The original archive already exists. Packing adds the raw temporary tar,
    # content objects and metadata; restoration runs after that temporary tar
    # has gone. Reserving the original compressed bytes again would reject
    # archives that fit within the actual stage growth budget.
    require_growth_space(store, raw_estimate * 2 + 16 * 1024 ** 2)
    with tempfile.TemporaryDirectory(dir=store) as temporary:
        raw = Path(temporary) / 'archive.tar'
        opener = gzip.open if encoding == 'gzip' else open
        total = 0
        with opener(source, 'rb') as stream, raw.open('xb') as target:
            for data in chunks(stream):
                total += len(data)
                if total * 2 + 16 * 1024 ** 2 > 512 * 1024 ** 2:
                    raise ValueError('archive compaction would exceed stage growth budget')
                target.write(data)
        with tarfile.open(raw, 'r:') as archive:
            members = archive.getmembers()
            if any(Path(m.name).name == 'native-release.json' for m in members):
                raise ValueError('native release packages cannot be transformed')
        record.update({'tarBytes': total, 'tarSha256': digest(raw), 'memberCount': len(members)})
        cursor = 0
        with raw.open('rb') as stream:
            for member in members:
                gap = member.offset_data - cursor
                if gap < 0:
                    raise ValueError('overlapping tar members')
                if gap:
                    literal = stream.read(gap)
                    if len(literal) != gap:
                        raise ValueError('truncated tar metadata')
                    record['segments'].append({'literal': base64.b64encode(literal).decode(),
                                               'bytes': gap, 'sha256': hashlib.sha256(literal).hexdigest()})
                # Hard links have no body even when their logical file size is nonzero.
                body = member.size if member.isfile() else 0
                if body:
                    record['segments'].append(store_segment(stream, body, store))
                cursor = member.offset_data + body
            literal = stream.read()
            if literal:
                record['segments'].append({'literal': base64.b64encode(literal).decode(),
                                           'bytes': len(literal), 'sha256': hashlib.sha256(literal).hexdigest()})
        expected = {'sha256': source_sha, 'bytes': info.st_size}
        if encoding == 'gzip':
            for level in (6, 9, 1, 5, 2, 3, 4, 7, 8, 0):
                if replay(record, level=level) == expected:
                    record['compressionLevel'] = level
                    break
            else:
                raise ValueError('original gzip bytes cannot be reproduced; original retained')
        elif replay(record) != expected:
            raise ValueError('original tar bytes cannot be reproduced')
        if digest(source) != source_sha or source.stat().st_mode != info.st_mode:
            raise ValueError('source archive changed during compaction')
        with gzip.open(manifest, 'wt', compresslevel=9) as target:
            json.dump(record, target, separators=(',', ':'))
        manifest.chmod(0o600)
        wrapper = {key: record[key] for key in ['kind', 'originalPath', 'archiveSha256', 'archiveBytes']}
        wrapper.update({'manifest': str(manifest), 'manifestSha256': digest(manifest),
                        'originalCompressedBytesReproducible': True,
                        'restoreCommand': 'python3 tools/maintenance/compact_tar_archives.py '
                                          'restore --reference <archive.packed.json> --output <original-path>'})
        with reference.open('x') as target:
            json.dump(wrapper, target, indent=2)
            target.write('\n')
        reference.chmod(0o600)
        # Read the persisted reference, not only the in-memory inventory.
        if replay(load(reference)) != expected:
            raise ValueError('persisted archive differs; original retained')
        if remove_original:
            source.unlink()
        return wrapper


def restore(reference, output):
    record = load(reference)
    if output.exists() or output.is_symlink() or not private_descendant(output):
        raise ValueError('restore requires a new private file')
    require_growth_space(output.parent, estimate_restore_bytes([record['archiveBytes']]))
    try:
        with output.open('xb') as stream:
            result = replay(record, stream)
        if result != {'sha256': record['archiveSha256'], 'bytes': record['archiveBytes']}:
            raise ValueError('original compressed archive differs')
        output.chmod(record['originalMode'])
    except BaseException:
        output.unlink(missing_ok=True)
        raise
    return result


@contextmanager
def readable_archive(archive):
    """Materialize retired payload only for a source verification or restoration."""
    temporary = not archive.exists()
    if temporary:
        restore(Path(str(archive) + '.packed.json'), archive)
    try:
        yield archive
    finally:
        if temporary:
            # A caller cannot silently replace the verified immutable archive.
            record = load(Path(str(archive) + '.packed.json'))
            if digest(archive) != record['archiveSha256']:
                raise ValueError('materialized archive was modified; retained for inspection')
            archive.unlink()


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    packing = sub.add_parser('pack')
    packing.add_argument('--source', type=Path, required=True)
    packing.add_argument('--store', type=Path, required=True)
    packing.add_argument('--remove-original', action='store_true')
    restoring = sub.add_parser('restore')
    restoring.add_argument('--reference', type=Path, required=True)
    restoring.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.command == 'pack':
        print(json.dumps(pack(args.source.resolve(), args.store.resolve(), args.remove_original)))
    else:
        print(json.dumps(restore(args.reference.resolve(), args.output.absolute())))


if __name__ == '__main__':
    main()
