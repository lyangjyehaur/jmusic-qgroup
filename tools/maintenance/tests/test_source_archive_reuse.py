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
import compact_source_archives as sources
import compact_docker_archives as docker


class SourceReuseTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.private = Path(self.temporary.name).resolve() / 'artifacts/private'
        self.private.mkdir(parents=True)
        self.source = self.private / 'context'
        self.source.mkdir(mode=0o750)
        self.source.chmod(0o750)
        (self.source / 'app.py').write_text('print("pinned source")\n')
        (self.source / 'app.py').chmod(0o640)
        (self.source / 'empty').mkdir(mode=0o710)
        (self.source / 'empty').chmod(0o710)
        self.archive = self.private / 'context.tar.gz'
        with tarfile.open(self.archive, 'w:gz') as tar:
            def legacy_modes(member):
                member.mode = 0o755 if member.isdir() else 0o644
                return member
            tar.add(self.source, arcname='source', filter=legacy_modes)
        self.original_archive = self.archive.read_bytes()

    def tearDown(self):
        self.temporary.cleanup()

    def test_reuses_prefixed_archive_and_restores_original_modes_and_empty_directories(self):
        original = sources.inventory(self.source)
        record = sources.pack(self.source, self.archive, self.private, True, True, 'source')
        self.assertFalse(self.source.exists())
        self.assertEqual(self.archive.read_bytes(), self.original_archive)
        reference = Path(str(self.source) + '.packed.json')
        with patch.object(shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(1024 ** 3, 0, 1024 ** 3)):
            sources.restore(reference)
        self.assertEqual(sources.inventory(self.source), original)
        self.assertEqual(self.source.stat().st_mode & 0o777, 0o750)
        self.assertEqual((self.source / 'empty').stat().st_mode & 0o777, 0o710)
        self.assertTrue(record['originalArchiveReused'])

    def test_mismatched_contents_cannot_delete_source_or_change_existing_archive(self):
        (self.source / 'app.py').write_text('unique unfinished source\n')
        with self.assertRaisesRegex(ValueError, 'bytes differ'):
            sources.pack(self.source, self.archive, self.private, True, True, 'source')
        self.assertTrue(self.source.exists())
        self.assertEqual(self.archive.read_bytes(), self.original_archive)
        self.assertFalse(Path(str(self.source) + '.packed.json').exists())

    def test_new_archive_restores_hard_linked_sources_as_independent_files(self):
        os.link(self.source / 'app.py', self.source / 'copy.py')
        (self.source / 'link.py').symlink_to('app.py')
        original = sources.inventory(self.source)
        self.archive.unlink()
        record = sources.pack(self.source, self.archive, self.private, True)
        reference = Path(str(self.source) + '.packed.json')
        sources.restore(reference)
        self.assertFalse(record['originalArchiveReused'])
        self.assertEqual(sources.inventory(self.source), original)
        app, copy = self.source / 'app.py', self.source / 'copy.py'
        self.assertNotEqual(app.stat().st_ino, copy.stat().st_ino)
        self.assertEqual(app.stat().st_nlink, 1)
        self.assertEqual(copy.stat().st_nlink, 1)
        copy.write_text('independent editable source\n')
        self.assertEqual(app.read_text(), 'print("pinned source")\n')
        self.assertEqual(self.source.stat().st_mode & 0o777, 0o750)
        self.assertEqual((self.source / 'empty').stat().st_mode & 0o777, 0o710)

    def test_dangling_dependency_link_is_excluded_consistently(self):
        (self.source / 'node_modules').symlink_to(self.private / 'missing-provider')
        self.archive.unlink()
        record = sources.pack(self.source, self.archive, self.private, True)
        self.assertNotIn('node_modules', [row['path'] for row in record['files']])
        sources.restore(Path(str(self.source) + '.packed.json'))
        self.assertEqual(sources.inventory(self.source), record['files'])

    def test_explicit_selection_still_rejects_git_checkout_and_native_release(self):
        for name in ['.git', 'native-release.json']:
            file = self.source / name
            file.write_text('protected')
            with self.assertRaisesRegex(ValueError, 'inactive private'):
                sources.pack(self.source, self.archive, self.private, True, True, 'source')
            file.unlink()
        with self.assertRaises(ValueError):
            sources.pack(self.private, self.archive, self.private, True, True)

    def test_retired_docker_payload_reports_explicit_retirement_without_replaying(self):
        original = self.private / 'image.tar.gz'
        reference = Path(str(original) + '.packed.json')
        record = {'originalPath': str(original), 'tarSha256': 'a' * 64, 'segments': []}
        reference.write_text(json.dumps(record))
        marker = Path(str(reference) + '.retired.json')
        marker.write_text(json.dumps({'referenceSha256': docker.digest(reference),
                                      'tarSha256': record['tarSha256'], 'reason': 'obsolete Docker runtime'}))
        with self.assertRaisesRegex(ValueError, 'explicitly retired'):
            docker.replay(record, self.private)
        marker.write_text(json.dumps({'referenceSha256': 'bad', 'tarSha256': record['tarSha256']}))
        with self.assertRaisesRegex(ValueError, 'marker differs'):
            docker.replay(record, self.private)


if __name__ == '__main__':
    unittest.main()
