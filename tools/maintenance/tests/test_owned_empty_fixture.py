import errno
import os
from pathlib import Path
import shutil
import stat
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import owned_empty_fixture as owned
import auto_cleanup


class OwnedEmptyFixtureTest(unittest.TestCase):
    def setUp(self):
        self.base = tempfile.TemporaryDirectory()
        self.temporary = Path(self.base.name).resolve()
        self.root = owned.create(self.temporary)
        self.path = self.root / 'unrelated'

    def tearDown(self):
        if self.path in owned._owned:
            try:
                owned.finish(self.root)
            except (ValueError, OSError):
                pass
        if self.path.exists() and not self.path.is_symlink():
            self.path.chmod(0o700)
        self.base.cleanup()

    def test_real000_directory_is_read_through_parent_descriptor_without_changing_permissions(self):
        self.path.chmod(0)
        error = PermissionError(errno.EACCES, 'unreadable', str(self.path))
        self.assertTrue(owned.accounts_for(error))
        self.assertEqual(stat.S_IMODE(self.path.lstat().st_mode), 0)
        payload = self.temporary / 'accounted-payload'
        payload.write_bytes(b'actual capacity' * 4096)
        self.assertEqual(auto_cleanup.allocated(self.temporary), payload.stat().st_blocks * 512)
        result = owned.finish(self.root)
        self.assertEqual(result['modeBeforeFinalization'], 0)
        self.assertEqual(stat.S_IMODE(self.path.lstat().st_mode), 0o700)

    def test_unknown_unreadable_directory_is_not_accepted(self):
        unknown = self.temporary / 'unknown'
        unknown.mkdir()
        self.assertFalse(owned.accounts_for(PermissionError(errno.EACCES, 'unreadable', str(unknown))))

    def test_nonempty_owned_directory_is_rejected_even_when_unreadable(self):
        (self.path / 'unique-database').write_bytes(b'keep unique bytes')
        self.path.chmod(0)
        with self.assertRaisesRegex(ValueError, 'contents differ'):
            owned.accounts_for(PermissionError(errno.EACCES, 'unreadable', str(self.path)))
        self.path.chmod(0o700)
        self.assertEqual((self.path / 'unique-database').read_bytes(), b'keep unique bytes')

    def test_replaced_directory_does_not_borrow_original_descriptor(self):
        self.path.rename(self.path.with_name('original-saved'))
        self.path.mkdir(mode=0o700)
        with self.assertRaisesRegex(ValueError, 'identity'):
            owned.verify(self.path)

    def test_symlink_and_foreign_permissions_are_rejected(self):
        self.path.chmod(0o755)
        with self.assertRaisesRegex(ValueError, 'identity'):
            owned.verify(self.path)
        self.path.chmod(0o700)
        self.path.rename(self.path.with_name('original-saved'))
        self.path.symlink_to(self.path.with_name('original-saved'))
        with self.assertRaisesRegex(ValueError, 'identity'):
            owned.verify(self.path)

    def test_deleted_fixture_closes_only_its_retained_descriptor(self):
        shutil.rmtree(self.root)
        self.assertEqual(owned.finish(self.root)['state'], 'removed by completed fixture')
        self.assertFalse(owned._owned)

    def test_moved_fixture_is_not_mistaken_for_a_removed_directory(self):
        self.root.rename(self.root.with_name('moved-fixture'))
        with self.assertRaisesRegex(ValueError, 'moved outside'):
            owned.finish(self.root)


if __name__ == '__main__':
    unittest.main()
