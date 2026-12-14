import base64
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import compact_fixture_archives as fixtures


class FixtureArchivesTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.private = Path(self.temporary.name) / 'artifacts' / 'private'
        self.private.mkdir(parents=True, mode=0o700)
        self.root = self.private / 'roundtrip-evidence-v1'
        self.root.mkdir(mode=0o700)
        for index, name in enumerate(['first.sqlite3', 'second.sqlite3']):
            p = self.root / name
            p.write_bytes(b'same content, independent writable database\n' * 20)
            p.chmod(0o600)
            os.utime(p, ns=(1760000000123456789 + index, 1760000000123456789 + index))
        self.disk = patch.object(shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(200 * 1024 ** 3, 0, 200 * 1024 ** 3))
        self.disk.start()

    def tearDown(self):
        self.disk.stop()
        self.temporary.cleanup()

    def pack(self):
        original = fixtures.inventory(self.root)
        result = fixtures.pack(self.root, self.private / 'objects', True)
        self.reference = Path(result['reference'])
        self.record = json.loads(self.reference.read_text())
        self.assertFalse(self.root.exists())
        return original

    def change_reference(self, record):
        self.reference.write_text(json.dumps(record))

    def test_roundtrip_keeps_metadata_and_independent_database_inodes(self):
        fixtures.attributes(self.root / 'first.sqlite3', {'com.qgroup.fixture-check': base64.b64encode(b'proof').decode()})
        original = self.pack()
        self.assertEqual(fixtures.verify(self.record), 1)
        fixtures.restore(self.reference)
        self.assertEqual(fixtures.inventory(self.root), original)
        first, second = self.root / 'first.sqlite3', self.root / 'second.sqlite3'
        self.assertNotEqual(first.stat().st_ino, second.stat().st_ino)
        first.write_bytes(b'changed')
        self.assertEqual(second.read_bytes(), b'same content, independent writable database\n' * 20)

    def test_corrupt_content_is_rejected_before_restore_creates_output(self):
        self.pack()
        item = self.record['files'][0]['content']
        (Path(self.record['store']) / item['object']).write_bytes(b'corrupt')
        with self.assertRaises((ValueError, OSError, EOFError)):
            fixtures.restore(self.reference)
        self.assertFalse(self.root.exists())

    def test_path_traversal_and_unknown_encoding_are_rejected_before_output(self):
        self.pack()
        for mutation in ['path', 'encoding']:
            record = json.loads(json.dumps(self.record))
            if mutation == 'path':
                record['files'][0]['path'] = '../escape'
            else:
                record['files'][0]['content']['encoding'] = 'unknown'
            self.change_reference(record)
            with self.assertRaises(ValueError):
                fixtures.restore(self.reference)
            self.assertFalse(self.root.exists())
        self.assertFalse((self.private / 'escape').exists())

    def test_restore_budget_is_checked_before_creating_directories(self):
        self.pack()
        record = json.loads(json.dumps(self.record))
        record['directories'] += [{'path': 'empty-' + str(index)} for index in range(132000)]
        self.change_reference(record)
        with self.assertRaisesRegex(ValueError, '512 MiB'):
            fixtures.restore(self.reference)
        self.assertFalse(self.root.exists())

    def test_restore_uses_actual_estimate_instead_of_ten_gib_reserve(self):
        original = self.pack()
        with patch.object(shutil, 'disk_usage', return_value=shutil._ntuple_diskusage(1024 ** 3, 0, 1024 ** 3)):
            fixtures.restore(self.reference)
        self.assertEqual(fixtures.inventory(self.root), original)

    def test_other_private_test_names_require_explicit_selection_and_roundtrip(self):
        target = self.private / 'candidate-ui-v9'
        self.root.rename(target)
        self.root = target
        original = fixtures.inventory(target)
        with self.assertRaises(ValueError):
            fixtures.pack(target, self.private / 'objects', True)
        result = fixtures.pack(target, self.private / 'objects', True, inactive_test_tree=True)
        fixtures.restore(Path(result['reference']))
        self.assertEqual(fixtures.inventory(target), original)

    def test_explicit_selection_still_rejects_checkouts_and_outside_private_paths(self):
        target = self.private / 'candidate-ui-v9'
        self.root.rename(target)
        for directory in ['.git', 'node_modules']:
            (target / directory).mkdir()
            with self.assertRaisesRegex(ValueError, 'source checkouts'):
                fixtures.pack(target, self.private / 'objects', True, inactive_test_tree=True)
            (target / directory).rmdir()
        (target / '.git').write_text('gitdir: /another/checkout\n')
        with self.assertRaisesRegex(ValueError, 'source checkouts'):
            fixtures.pack(target, self.private / 'objects', True, inactive_test_tree=True)
        (target / '.git').unlink()
        for path in [self.private, self.private.parent / 'public' / 'candidate-ui-v9',
                     Path(self.temporary.name) / 'artifacts' / 'public' / 'private' / 'candidate-ui-v9']:
            with self.assertRaises(ValueError):
                fixtures.pack(path, self.private / 'objects', True, inactive_test_tree=True)
        self.assertTrue(target.exists())


if __name__ == '__main__':
    unittest.main()
