import gzip
import io
import json
import os
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import compact_tar_archives as archives
import compact_source_archives as sources


class ExactArchiveTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.private = Path(self.temp.name).resolve() / 'artifacts/private'
        self.private.mkdir(parents=True)
        self.store = self.private / 'objects'
        self.space = patch.object(shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(2 ** 30, 0, 2 ** 30))
        self.space.start()

    def tearDown(self):
        self.space.stop()
        self.temp.cleanup()

    def archive(self, name, level=6, native=False):
        raw = io.BytesIO()
        with tarfile.open(fileobj=raw, mode='w', format=tarfile.PAX_FORMAT) as tar:
            for filename, content in [('long-' * 30 + '.txt', b'common source\n' * 8192),
                                      ('native-release.json' if native else 'app.py', b'print(1)\n')]:
                member = tarfile.TarInfo(filename)
                member.size = len(content)
                member.mode = 0o640
                member.mtime = 1234567890.123456
                tar.addfile(member, io.BytesIO(content))
            link = tarfile.TarInfo('alias')
            link.type = tarfile.SYMTYPE
            link.linkname = 'app.py'
            tar.addfile(link)
        path = self.private / name
        if path.suffix == '.gz':
            with path.open('wb') as output, gzip.GzipFile(filename='original-name.tar', mode='wb',
                                                        fileobj=output, mtime=1234567890,
                                                        compresslevel=level) as zipped:
                zipped.write(raw.getvalue())
        else:
            path.write_bytes(raw.getvalue())
        path.chmod(0o640)
        return path

    def test_exact_gzip_wrapper_pax_and_links_with_shared_content(self):
        for level in (1, 6, 9):
            source = self.archive(f'source-{level}.tar.gz', level)
            expected = source.read_bytes()
            wrapper = archives.pack(source, self.store, True)
            self.assertFalse(source.exists())
            archives.restore(Path(str(source) + '.packed.json'), source)
            self.assertEqual(source.read_bytes(), expected)
            self.assertEqual(source.stat().st_mode & 0o777, 0o640)
            self.assertTrue(wrapper['originalCompressedBytesReproducible'])
        self.assertEqual(len(list(self.store.iterdir())), 2)

    def test_raw_tar_and_context_retire_materialized_archive(self):
        source = self.archive('source.tar')
        expected = source.read_bytes()
        archives.pack(source, self.store, True)
        with archives.readable_archive(source):
            self.assertEqual(source.read_bytes(), expected)
        self.assertFalse(source.exists())

    def test_archive_format_comes_from_bytes_with_misleading_extensions(self):
        for original_name, stored_name in [('gzip.tar.gz', 'gzip.tar'),
                                           ('raw.tar', 'raw.tar.gz')]:
            source = self.archive(original_name)
            renamed = self.private / stored_name
            source.rename(renamed)
            expected = renamed.read_bytes()
            archives.pack(renamed, self.store, True)
            archives.restore(Path(str(renamed) + '.packed.json'), renamed)
            self.assertEqual(renamed.read_bytes(), expected)
            self.assertEqual(renamed.stat().st_mode & 0o777, 0o640)

    def test_corruption_cannot_create_partial_restored_archive(self):
        source = self.archive('source.tar.gz')
        archives.pack(source, self.store, True)
        reference = Path(str(source) + '.packed.json')
        record = archives.load(reference)
        object_name = next(s['object'] for s in record['segments'] if 'object' in s)
        (self.store / object_name).write_bytes(b'corrupt')
        with self.assertRaises((ValueError, OSError, EOFError)):
            archives.restore(reference, source)
        self.assertFalse(source.exists())

    def test_unreproducible_compression_preserves_original_and_native_is_rejected(self):
        source = self.archive('source.tar.gz')
        expected = source.read_bytes()
        with patch.object(archives, 'replay', return_value={'sha256': 'wrong', 'bytes': 0}):
            with self.assertRaisesRegex(ValueError, 'original retained'):
                archives.pack(source, self.store, True)
        self.assertEqual(source.read_bytes(), expected)
        self.assertFalse(Path(str(source) + '.packed.json').exists())
        native = self.archive('native.tar.gz', native=True)
        with self.assertRaisesRegex(ValueError, 'native release'):
            archives.pack(native, self.store, True)
        self.assertTrue(native.exists())

    def test_existing_source_reference_restores_without_changing_its_archive_pin(self):
        root = self.private / 'context'
        root.mkdir(mode=0o750)
        (root / 'app.py').write_text('print(1)\n')
        archive = self.private / 'context.tar.gz'
        original = sources.inventory(root)
        record = sources.pack(root, archive, self.private, True)
        reference = Path(str(root) + '.packed.json')
        reference_bytes = reference.read_bytes()
        archives.pack(archive, self.store, True)
        sources.restore(reference)
        self.assertEqual(sources.inventory(root), original)
        self.assertEqual(reference.read_bytes(), reference_bytes)
        self.assertFalse(archive.exists())
        with archives.readable_archive(archive):
            self.assertEqual(archives.digest(archive), record['archiveSha256'])

    def test_space_budget_counts_new_outputs_without_reserving_existing_input_again(self):
        raw = io.BytesIO()
        with tarfile.open(fileobj=raw, mode='w') as tar:
            content = os.urandom(1024 * 1024)
            member = tarfile.TarInfo('unique-failure-trace.bin')
            member.size = len(content)
            tar.addfile(member, io.BytesIO(content))
        source = self.private / 'failed-stage.tar.gz'
        source.write_bytes(gzip.compress(raw.getvalue(), mtime=0))
        expected = source.read_bytes()
        available = len(raw.getvalue()) * 2 + 16 * 1024 ** 2
        with patch.object(shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(
                available, 0, available)):
            archives.pack(source, self.store, True)
            archives.restore(Path(str(source) + '.packed.json'), source)
        self.assertEqual(source.read_bytes(), expected)


if __name__ == '__main__':
    unittest.main()
