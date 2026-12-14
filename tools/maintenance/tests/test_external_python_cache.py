import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import auto_cleanup
import check_disk_usage


class ExternalPythonCacheTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.base = Path(self.temporary.name).resolve()
        self.root = self.base / 'repo'
        self.root.mkdir()
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        self.prefix = self.base / 'python-cache'
        self.cache = self.prefix / self.root.as_posix().lstrip('/')
        self.cache.mkdir(parents=True)
        self.override = patch.object(sys, 'pycache_prefix', str(self.prefix))
        self.override.start()
        self.runtime = patch.object(auto_cleanup, 'runtime_cwds', return_value=[])
        self.runtime.start()

    def tearDown(self):
        self.runtime.stop()
        self.override.stop()
        self.temporary.cleanup()

    def closed_files(self, command, **kwargs):
        if command[0] == 'lsof':
            return subprocess.CompletedProcess(command, 1, b'', b'')
        return self.original_run(command, **kwargs)

    def clean(self):
        self.original_run = subprocess.run
        with patch.object(auto_cleanup.subprocess, 'run', side_effect=self.closed_files):
            return auto_cleanup.clean(self.root)

    def test_external_cache_is_counted_once_in_total_and_cache_budget(self):
        source = self.root / 'existing-binary'
        source.write_bytes(b'x' * 4096)
        cached = self.cache / 'module.cpython-39.pyc'
        os.link(source, cached)
        before = check_disk_usage.inspect(self.root)
        self.assertEqual(before['cacheBytes'], source.stat().st_blocks * 512)
        report = self.clean()
        after = check_disk_usage.inspect(self.root)
        self.assertFalse(cached.exists())
        self.assertTrue(source.exists())
        self.assertEqual(before['allocatedBytes'], after['allocatedBytes'])
        self.assertEqual(after['cacheBytes'], 0)
        self.assertEqual(report['allocatedBytesRemoved'], 0)

    def test_cleanup_preserves_other_repositories_and_non_bytecode_files(self):
        cached = self.cache / 'module.cpython-39.pyc'
        cached.write_bytes(b'x' * 4096)
        note = self.cache / 'unknown.txt'
        note.write_text('retain unknown data')
        other = self.prefix / 'other-repository'
        other.mkdir()
        other_file = other / 'module.pyc'
        other_file.write_bytes(b'other repository')
        report = self.clean()
        self.assertFalse(cached.exists())
        self.assertTrue(note.exists())
        self.assertTrue(other_file.exists())
        self.assertGreater(report['allocatedBytesRemoved'], 0)

    def test_busy_checkout_open_files_and_directory_links_are_preserved(self):
        cached = self.cache / 'module.pyc'
        cached.write_bytes(b'cache')
        with patch.object(auto_cleanup, 'runtime_cwds', return_value=[self.root]):
            self.assertEqual(self.clean()['removed'], [])
        self.assertTrue(cached.exists())
        self.original_run = subprocess.run
        def opened(command, **kwargs):
            if command[0] == 'lsof':
                return subprocess.CompletedProcess(command, 0, b'123\n', b'')
            return self.original_run(command, **kwargs)
        with patch.object(auto_cleanup.subprocess, 'run', side_effect=opened):
            self.assertEqual(auto_cleanup.clean(self.root)['removed'], [])
        linked = self.cache.parent / 'alias'
        linked.symlink_to(self.cache, target_is_directory=True)
        with patch.object(sys, 'pycache_prefix', str(linked)):
            self.assertEqual(check_disk_usage.python_cache_roots([self.root]), [])
        self.assertTrue(cached.exists())


if __name__ == '__main__':
    unittest.main()
