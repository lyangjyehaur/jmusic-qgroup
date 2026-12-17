import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import compact_git_archives as archives


class GitSourceArchives(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        (self.root / '.gitignore').write_text('artifacts/\n')
        (self.root / 'main.py').write_text('print("retained source")\n')
        subprocess.run(['git', 'add', '.'], cwd=self.root, check=True)
        subprocess.run(['git', '-c', 'user.name=Archive Test', '-c', 'user.email=test@example.invalid',
                        'commit', '-qm', 'retained source'], cwd=self.root, check=True)
        self.commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=self.root,
                                              text=True).strip()
        self.source = self.root / 'artifacts/releases/old/source.tar'
        self.source.parent.mkdir(parents=True)
        with self.source.open('wb') as output:
            subprocess.run(['git', 'archive', '--format=tar', self.commit], cwd=self.root,
                           stdout=output, check=True)
        self.source.chmod(0o640)
        os.utime(self.source, ns=(1700000000000000000, 1700000000000000000))
        # Tests isolate runtime inventory; actual cleanup independently uses lsof.
        self.runtime = patch.object(archives, 'runtime_cwds', return_value=[])
        self.runtime.start()
        self.addCleanup(self.runtime.stop)

    def test_retire_and_restore_original_bytes_and_metadata(self):
        original = self.source.read_bytes()
        result = archives.pack(self.root, self.source, True)
        self.assertFalse(self.source.exists())
        archives.restore(self.root, Path(result['reference']))
        self.assertEqual(self.source.read_bytes(), original)
        self.assertEqual(self.source.stat().st_mode & 0o777, 0o640)
        self.assertEqual(self.source.stat().st_mtime_ns, 1700000000000000000)
        self.assertEqual(self.source.stat().st_nlink, 1)

    def test_embedded_git_sha_is_insufficient_for_changed_payload(self):
        data = bytearray(self.source.read_bytes())
        offset = data.index(b'print("retained source")')
        data[offset] = ord('X')
        self.source.write_bytes(data)
        with self.assertRaisesRegex(ValueError, 'differs'):
            archives.pack(self.root, self.source, True)
        self.assertEqual(self.source.read_bytes(), data)
        self.assertFalse(Path(str(self.source) + '.packed.json').exists())

    def test_runtime_append_is_not_a_source_archive(self):
        with self.source.open('ab') as output:
            output.write(b'runtime package payload')
        original = self.source.read_bytes()
        with self.assertRaisesRegex(ValueError, 'differs'):
            archives.pack(self.root, self.source, True)
        self.assertEqual(self.source.read_bytes(), original)

    def test_missing_retained_git_commit_preserves_archive(self):
        (self.root / '.git/objects').rename(self.root / '.git/missing-objects')
        with self.assertRaisesRegex(ValueError, 'not retained'):
            archives.pack(self.root, self.source, True)
        self.assertTrue(self.source.exists())

    def test_active_runtime_and_open_source_are_refused(self):
        with patch.object(archives, 'runtime_cwds', return_value=[self.source.parent]):
            with self.assertRaisesRegex(ValueError, 'active runtime'):
                archives.pack(self.root, self.source, True)
        with self.source.open('rb'):
            with self.assertRaisesRegex(ValueError, 'in use'):
                archives.pack(self.root, self.source, True)
        self.assertTrue(self.source.exists())

    def test_source_and_parent_symlinks_are_refused(self):
        alias = self.source.with_name('alias.tar')
        alias.symlink_to(self.source)
        with self.assertRaisesRegex(ValueError, 'symbolic links'):
            archives.pack(self.root, alias, True)
        parent = self.root / 'artifacts/alias'
        parent.symlink_to(self.source.parent, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'symbolic links'):
            archives.pack(self.root, parent / 'source.tar', True)

    def test_restore_never_removes_an_existing_file(self):
        result = archives.pack(self.root, self.source)
        original = self.source.read_bytes()
        with self.assertRaisesRegex(ValueError, 'new archive'):
            archives.restore(self.root, Path(result['reference']))
        self.assertEqual(self.source.read_bytes(), original)
        record = json.loads(Path(result['reference']).read_text())
        with self.assertRaises(FileExistsError):
            archives.materialize(self.root, record, self.source)
        self.assertEqual(self.source.read_bytes(), original)

    def test_nonartifact_or_tracked_source_is_refused(self):
        outside = self.root / 'source.tar'
        outside.write_bytes(self.source.read_bytes())
        with self.assertRaisesRegex(ValueError, 'artifact directory'):
            archives.pack(self.root, outside, True)
        subprocess.run(['git', 'add', '-f', str(self.source)], cwd=self.root, check=True)
        with self.assertRaisesRegex(ValueError, 'tracked files'):
            archives.pack(self.root, self.source, True)

    def test_source_survives_deleted_branch_and_git_garbage_collection(self):
        original = self.source.read_bytes()
        branch = subprocess.check_output(['git', 'symbolic-ref', '--short', 'HEAD'],
                                         cwd=self.root, text=True).strip()
        result = archives.pack(self.root, self.source, True)
        subprocess.run(['git', 'checkout', '-q', '--orphan', 'replacement'], cwd=self.root, check=True)
        subprocess.run(['git', '-c', 'user.name=Archive Test', '-c', 'user.email=test@example.invalid',
                        'commit', '-qm', 'independent replacement'], cwd=self.root, check=True)
        subprocess.run(['git', 'branch', '-D', branch], cwd=self.root, check=True,
                       stdout=subprocess.DEVNULL)
        subprocess.run(['git', 'reflog', 'expire', '--expire=now', '--all'], cwd=self.root, check=True)
        subprocess.run(['git', 'gc', '--prune=now', '--quiet'], cwd=self.root, check=True)
        archives.restore(self.root, Path(result['reference']))
        self.assertEqual(self.source.read_bytes(), original)


if __name__ == '__main__':
    unittest.main()
