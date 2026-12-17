import gzip
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import compact_result_archives as archives


class ResultArchives(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        (self.root / '.gitignore').write_text('artifacts/\n')
        subprocess.run(['git', 'add', '.gitignore'], cwd=self.root, check=True)
        self.source = self.root / 'artifacts/private/failed-original-evidence/observations.jsonl.gz'
        self.source.parent.mkdir(parents=True)
        # Existing gzip contains repeated encoded blocks outside gzip's window.
        block = gzip.compress(bytes(range(256)) * 1024, mtime=123)
        self.original = block * 64
        self.source.write_bytes(self.original)
        self.source.chmod(0o640)
        os.utime(self.source, ns=(1700000000000000123, 1700000000000000123))
        self.store = self.root / 'artifacts/private/retained-results'
        self.runtime = patch.object(archives, 'runtime_cwds', return_value=[])
        self.runtime.start()
        self.addCleanup(self.runtime.stop)

    def pack(self):
        return archives.pack(self.root, self.source, self.store,
                             'Original failed comparison; preserve the failure and all observations.', True)

    def test_failed_gzip_replays_exact_wrapper_and_all_metadata(self):
        original = archives.metadata(self.source)
        result = self.pack()
        self.assertTrue(result['packed'])
        self.assertFalse(self.source.exists())
        ref = Path(result['reference'])
        record = json.loads(ref.read_text())
        self.assertTrue(record['originalSuccessFailureResultUnchanged'])
        archives.restore(self.root, ref)
        self.assertEqual(self.source.read_bytes(), self.original)
        self.assertEqual(archives.metadata(self.source), original)
        self.assertEqual(self.source.stat().st_nlink, 1)
        archives.retire(self.root, ref)
        self.assertFalse(self.source.exists())
        self.assertTrue(Path(record['payload']).exists())

    def test_existing_file_is_never_removed_by_restore(self):
        result = self.pack()
        self.source.write_bytes(b'user replacement')
        with self.assertRaises(FileExistsError):
            archives.restore(self.root, Path(result['reference']))
        self.assertEqual(self.source.read_bytes(), b'user replacement')

    def test_corrupt_payload_refuses_restore_without_output(self):
        result = self.pack()
        ref = Path(result['reference'])
        payload = Path(json.loads(ref.read_text())['payload'])
        payload.write_bytes(b'corrupt')
        with self.assertRaisesRegex(ValueError, 'digest differs'):
            archives.restore(self.root, ref)
        self.assertFalse(self.source.exists())

    def test_invalid_declared_size_limits_actual_expansion(self):
        result = self.pack()
        ref = Path(result['reference'])
        record = json.loads(ref.read_text())
        record['original']['bytes'] = 1
        ref.write_text(json.dumps(record))
        with self.assertRaisesRegex(ValueError, 'exceeds original size'):
            archives.restore(self.root, ref)
        self.assertFalse(self.source.exists())

    def test_changed_restored_result_cannot_be_retired(self):
        result = self.pack()
        ref = Path(result['reference'])
        archives.restore(self.root, ref)
        self.source.write_bytes(b'new evidence')
        with self.assertRaisesRegex(ValueError, 'changed'):
            archives.retire(self.root, ref)
        self.assertEqual(self.source.read_bytes(), b'new evidence')

    def test_active_and_open_results_are_preserved(self):
        with patch.object(archives, 'runtime_cwds', return_value=[self.source.parent]):
            with self.assertRaisesRegex(ValueError, 'active runtime'):
                self.pack()
        with self.source.open('rb'):
            with self.assertRaisesRegex(ValueError, 'open'):
                self.pack()
        self.assertEqual(self.source.read_bytes(), self.original)

    def test_tracked_public_source_database_and_native_package_are_refused(self):
        subprocess.run(['git', 'add', '-f', str(self.source)], cwd=self.root, check=True)
        with self.assertRaisesRegex(ValueError, 'tracked'):
            self.pack()
        for relative in ['artifacts/public/result.json', 'artifacts/private/main.ts',
                         'artifacts/private/state.sqlite3', 'artifacts/private/bot.tar.gz']:
            path = self.root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(self.original)
            with self.assertRaises(ValueError):
                archives.pack(self.root, path, self.store, 'test', True)
            self.assertEqual(path.read_bytes(), self.original)

    def test_symlink_parent_payload_and_shared_writable_result_are_refused(self):
        alias = self.source.parent / 'alias.jsonl.gz'
        alias.symlink_to(self.source)
        with self.assertRaisesRegex(ValueError, 'symbolic links'):
            archives.pack(self.root, alias, self.store, 'test', True)
        linked = self.source.parent / 'linked.jsonl.gz'
        os.link(self.source, linked)
        with self.assertRaisesRegex(ValueError, 'shared result'):
            self.pack()
        linked.unlink()
        self.store.mkdir(parents=True)
        payload = self.store / (archives.digest(self.source) + '.xz')
        payload.symlink_to(self.source)
        with self.assertRaisesRegex(ValueError, 'symbolic links'):
            self.pack()
        self.assertEqual(self.source.read_bytes(), self.original)

    def test_nonbeneficial_compression_and_conflicting_object_preserve_source(self):
        random = self.source.parent / 'random.jsonl.gz'
        random.write_bytes(os.urandom(32768))
        result = archives.pack(self.root, random, self.store, 'test', True)
        self.assertFalse(result['packed'])
        self.assertTrue(random.exists())
        self.store.mkdir(parents=True, exist_ok=True)
        payload = self.store / (archives.digest(self.source) + '.xz')
        payload.write_bytes(b'different existing object')
        with self.assertRaisesRegex(ValueError, 'existing result object differs'):
            self.pack()
        self.assertEqual(payload.read_bytes(), b'different existing object')
        self.assertEqual(self.source.read_bytes(), self.original)

    def test_ownership_failure_keeps_original_and_removes_unreferenced_new_object(self):
        with patch.object(archives, 'materialize', side_effect=PermissionError('original owner unavailable')):
            with self.assertRaises(PermissionError):
                self.pack()
        self.assertEqual(self.source.read_bytes(), self.original)
        self.assertFalse(Path(str(self.source) + '.packed.json').exists())
        self.assertEqual(list(self.store.glob('*.xz')), [])

    def test_shared_archive_restores_different_metadata_to_independent_result_inodes(self):
        first = self.pack()
        other = self.source.with_name('second.jsonl.gz')
        other.write_bytes(self.original)
        other.chmod(0o600)
        second = archives.pack(self.root, other, self.store, 'Second original failed run.', True)
        self.assertEqual(len(list(self.store.glob('*.xz'))), 1)
        archives.restore(self.root, Path(first['reference']))
        archives.restore(self.root, Path(second['reference']))
        self.assertEqual(self.source.read_bytes(), other.read_bytes())
        self.assertNotEqual(self.source.stat().st_ino, other.stat().st_ino)
        self.assertEqual(self.source.stat().st_nlink, 1)
        self.assertEqual(other.stat().st_nlink, 1)
        self.assertEqual(self.source.stat().st_mode & 0o777, 0o640)
        self.assertEqual(other.stat().st_mode & 0o777, 0o600)

    def test_json_inside_dependencies_or_a_private_source_checkout_is_refused(self):
        dependency = self.root / 'artifacts/private/old/node_modules/package/package.json'
        dependency.parent.mkdir(parents=True)
        dependency.write_bytes(self.original)
        checkout = self.root / 'artifacts/private/old-source'
        subprocess.run(['git', 'init', '-q', str(checkout)], check=True)
        source = checkout / 'result.json'
        source.write_bytes(self.original)
        for path in [dependency, source]:
            with self.assertRaisesRegex(ValueError, 'untouched'):
                archives.pack(self.root, path, self.store, 'Do not pack application inputs.', True)
            self.assertEqual(path.read_bytes(), self.original)


if __name__ == '__main__':
    unittest.main()
