import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import auto_cleanup
import compact_fixture_archives as fixtures
from storage_budget import MIB


class AutoCleanupTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name).resolve()
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        (self.root / '.gitignore').write_text('__pycache__/\n.cache/\nartifacts/\n')
        self.runtime = patch.object(auto_cleanup, 'runtime_cwds', return_value=[])
        self.runtime.start()

    def tearDown(self):
        self.runtime.stop()
        self.temporary.cleanup()

    def cache(self, relative):
        path = self.root / relative
        path.mkdir(parents=True)
        (path / 'generated').write_bytes(b'cache' * 1024)
        return path

    def test_only_idle_ignored_regenerable_cache_is_removed(self):
        generated = self.cache('__pycache__')
        tracked = self.cache('tracked/.cache')
        subprocess.run(['git', 'add', '-f', str(tracked / 'generated')], cwd=self.root, check=True)
        private = self.cache('artifacts/private/__pycache__')
        outside = self.root.parent / (self.root.name + '-outside')
        outside.mkdir()
        try:
            (outside / 'kept').write_text('outside')
            (self.root / '.cache').symlink_to(outside)
            original_run = subprocess.run
            def closed_cache(command, **kwargs):
                if command[0] == 'lsof':
                    return subprocess.CompletedProcess(command, 1, b'', b'')
                return original_run(command, **kwargs)
            with patch.object(auto_cleanup.subprocess, 'run', side_effect=closed_cache):
                report = auto_cleanup.clean(self.root)
            self.assertFalse(generated.exists())
            self.assertTrue(tracked.exists())
            self.assertTrue(private.exists())
            self.assertTrue((outside / 'kept').exists())
            self.assertGreater(report['allocatedBytesRemoved'], 0)
        finally:
            (outside / 'kept').unlink()
            outside.rmdir()

    def test_active_runtime_and_open_cache_are_preserved(self):
        cache = self.cache('__pycache__')
        with patch.object(auto_cleanup, 'runtime_cwds', return_value=[self.root]):
            self.assertEqual(auto_cleanup.clean(self.root)['removed'], [])
        original_run = subprocess.run
        def opened_cache(command, **kwargs):
            if command[0] == 'lsof':
                return subprocess.CompletedProcess(command, 0, b'123\n', b'')
            return original_run(command, **kwargs)
        with patch.object(auto_cleanup.subprocess, 'run', side_effect=opened_cache):
            self.assertEqual(auto_cleanup.clean(self.root)['removed'], [])
        self.assertTrue(cache.exists())

    def test_monitor_tolerates_a_temporary_file_removed_during_sampling(self):
        temporary = self.root / 'sampling'
        temporary.mkdir()
        disappearing = temporary / 'renamed-by-worker'
        disappearing.write_text('temporary')
        original_lstat = Path.lstat
        def changed(path, *args, **kwargs):
            if path == disappearing:
                raise FileNotFoundError(str(path))
            return original_lstat(path, *args, **kwargs)
        with patch.object(Path, 'lstat', changed):
            self.assertEqual(auto_cleanup.allocated(temporary), 0)

    def stage(self, code, growth=2 * MIB):
        with patch.object(auto_cleanup, 'clean', return_value={'removed': [], 'allocatedBytesRemoved': 0}):
            result = auto_cleanup.run_stage(self.root, growth, [sys.executable, '-c', code])
        path = next((self.root / 'artifacts/private').glob('bounded-stage-*/result.json'))
        return result, json.loads(path.read_text())

    def test_success_removes_owned_temporary_files_and_keeps_log(self):
        result, record = self.stage("import os,pathlib; pathlib.Path(os.environ['TMPDIR'],'scratch').write_text('temp'); print('done')")
        self.assertEqual(result, 0)
        self.assertTrue(record['passed'])
        self.assertFalse(Path(record['temporary']).exists())
        self.assertIn('done', (Path(record['stage']) / 'command.log').read_text())

    def test_failure_preserves_fixture_bytes_with_independent_restore(self):
        result, record = self.stage("import os,pathlib; pathlib.Path(os.environ['TMPDIR'],'failed.sqlite3').write_bytes(b'failed evidence'); raise SystemExit(7)")
        self.assertEqual(result, 1)
        self.assertFalse(record['passed'])
        self.assertEqual(record['exitCode'], 7)
        reference = Path(record['temporaryPreservation']['reference'])
        fixtures.restore(reference)
        self.assertEqual((Path(record['temporary']) / 'failed.sqlite3').read_bytes(), b'failed evidence')

    def test_quick_success_that_exceeds_growth_budget_still_fails(self):
        result, record = self.stage("import os,pathlib; pathlib.Path(os.environ['TMPDIR'],'too-large').write_bytes(b'x'*(2*1024**2))", MIB)
        self.assertEqual(result, 1)
        self.assertEqual(record['terminationReason'], 'stage-growth-budget')
        self.assertFalse(record['passed'])

    def packed_cache(self, name, database=False):
        stage = self.root / 'artifacts/private' / name
        fixture = stage / 'temp-evidence-v1'
        cache = fixture / ('A' * 21) / 'ssr'
        cache.mkdir(parents=True)
        (cache / ('a' * 40)).write_bytes(b'compiled temporary module' * 1024)
        if database:
            (fixture / 'failed.sqlite3').write_bytes(b'unique failed database')
        result = stage / 'result.json'
        result.write_text(json.dumps({'finishedAt': '2026-12-13', 'passed': False, 'exitCode': 7}))
        (stage / 'command.log').write_text('Original failure')
        packed = fixtures.pack(fixture, self.root / 'artifacts/private/content', True)
        return Path(packed['reference']), result

    def test_finished_compiler_only_payload_is_retired_without_changing_failed_result(self):
        ref, result = self.packed_cache('bounded-stage-failed-cache')
        original = result.read_bytes()
        report = auto_cleanup.clean(self.root)
        self.assertGreater(report['allocatedBytesRemoved'], 0)
        self.assertEqual(result.read_bytes(), original)
        self.assertTrue(Path(str(ref) + '.retired.json').is_file())
        with self.assertRaisesRegex(ValueError, 'not locally restorable'):
            fixtures.restore(ref)
        from check_disk_usage import inspect
        self.assertEqual(inspect(self.root)['errors'], [])

    def test_cache_with_unique_failed_database_is_fully_preserved(self):
        ref, result = self.packed_cache('bounded-stage-failed-data', database=True)
        auto_cleanup.clean(self.root)
        self.assertFalse(Path(str(ref) + '.retired.json').exists())
        fixtures.restore(ref, without_retired_caches=True)
        self.assertEqual((ref.with_suffix('').with_suffix('') / 'failed.sqlite3').read_bytes(), b'unique failed database')

    def test_shared_input_object_survives_compiler_cache_retirement(self):
        ref, _ = self.packed_cache('bounded-stage-shared-cache')
        other = self.root / 'artifacts/private/input-evidence-v1'
        other.mkdir()
        (other / 'unique-input').write_bytes(b'compiled temporary module' * 1024)
        other_ref = Path(fixtures.pack(other, self.root / 'artifacts/private/content', True)['reference'])
        auto_cleanup.clean(self.root)
        fixtures.restore(other_ref)
        self.assertEqual((other / 'unique-input').read_bytes(), b'compiled temporary module' * 1024)
        self.assertTrue(Path(str(ref) + '.retired.json').is_file())

    def mark_retired(self, reference):
        import hashlib
        fixtures.verify(json.loads(reference.read_text()))
        marker = {'kind': 'retired-regenerable-compile-cache-v1',
                  'manifestSha256': hashlib.sha256(reference.read_bytes()).hexdigest(),
                  'allOriginalBytesVerifiedBeforeRetirement': True,
                  'payloadLocallyRestorable': False}
        Path(str(reference) + '.retired.json').write_text(json.dumps(marker))

    def test_later_cleanup_removes_shared_objects_after_all_owners_retire(self):
        first, first_result = self.packed_cache('bounded-stage-old-first')
        second, second_result = self.packed_cache('bounded-stage-old-second')
        results = [p.read_bytes() for p in [first_result, second_result]]
        objects = list((self.root / 'artifacts/private/content').iterdir())
        self.mark_retired(first)
        self.mark_retired(second)
        # Other active work in the checkout does not own these retired objects.
        with patch.object(auto_cleanup, 'runtime_cwds', return_value=[self.root]):
            report = auto_cleanup.clean(self.root)
        self.assertGreater(report['allocatedBytesRemoved'], 0)
        self.assertTrue(all(not p.exists() for p in objects))
        self.assertEqual([p.read_bytes() for p in [first_result, second_result]], results)

    def test_retired_shared_object_with_a_live_owner_remains(self):
        first, _ = self.packed_cache('bounded-stage-retired-first')
        second, _ = self.packed_cache('bounded-stage-active-second')
        self.mark_retired(first)
        with patch.object(auto_cleanup, 'runtime_cwds', return_value=[self.root]):
            auto_cleanup.clean(self.root)
        self.assertFalse(Path(str(second) + '.retired.json').exists())
        fixtures.restore(second)
        self.assertEqual((second.with_suffix('').with_suffix('') / ('A' * 21) / 'ssr' / ('a' * 40)).read_bytes(),
                         b'compiled temporary module' * 1024)

    def test_invalid_retirement_proof_blocks_cleanup(self):
        reference, result = self.packed_cache('bounded-stage-invalid-retirement')
        self.mark_retired(reference)
        marker = Path(str(reference) + '.retired.json')
        state = json.loads(marker.read_text())
        state['manifestSha256'] = '0' * 64
        marker.write_text(json.dumps(state))
        original = result.read_bytes()
        report = auto_cleanup.clean(self.root)
        self.assertEqual(report['allocatedBytesRemoved'], 0)
        self.assertTrue(any('invalid retired compiler-cache manifest' in row.get('reason', '')
                            for row in report['skipped']))
        self.assertEqual(result.read_bytes(), original)
        self.assertTrue(list((self.root / 'artifacts/private/content').iterdir()))

    def test_live_opaque_content_owner_still_blocks_retired_object_deletion(self):
        reference, _ = self.packed_cache('bounded-stage-opaque-owner')
        record = json.loads(reference.read_text())
        self.mark_retired(reference)
        other = self.root / 'artifacts/private/opaque-owner.packed.json'
        other.write_text(json.dumps({'store': record['store'],
                                     'segments': [{'object': row['content']['object']}
                                                  for row in record['files']]}))
        report = auto_cleanup.clean(self.root)
        self.assertEqual(report['allocatedBytesRemoved'], 0)
        self.assertFalse(report['skipped'])
        self.assertTrue(list((self.root / 'artifacts/private/content').iterdir()))


if __name__ == '__main__':
    unittest.main()
