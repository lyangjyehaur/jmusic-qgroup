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
        self.assertIn('done', (Path(record['temporary']).parent / 'command.log').read_text())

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


if __name__ == '__main__':
    unittest.main()
