import json
import errno
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import check_disk_usage
import owned_stage_temporary as owned
import owned_empty_fixture
import compact_fixture_archives


class OwnedStageTemporaryTest(unittest.TestCase):
    def setUp(self):
        self.base = tempfile.TemporaryDirectory()
        self.root = Path(self.base.name).resolve()
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        self.stage = self.root / 'artifacts/private/bounded-stage-test'
        self.stage.mkdir(parents=True, mode=0o700)
        self.temporary = owned.create(self.stage)

    def tearDown(self):
        if self.temporary.exists():
            shutil.rmtree(self.temporary)
        self.base.cleanup()

    def test_short_canonical_path_keeps_the_full_unix_socket_filename(self):
        self.assertLess(len(os.fsencode(self.temporary)), 64)
        fixture = self.temporary / 'qgroup-rollback-fixture-12345678'
        fixture.mkdir()
        path = fixture / 'docker.sock'
        with socket.socket(socket.AF_UNIX) as server:
            server.bind(str(path))
            self.assertTrue(path.is_socket())
        path.unlink()
        roots, errors = owned.registered_roots([self.root])
        self.assertEqual(roots, [self.temporary])
        self.assertEqual(errors, [])

    def test_owned000_empty_directory_keeps_complete_total_and_artifact_accounting(self):
        fixture = owned_empty_fixture.create(self.temporary)
        before = check_disk_usage.inspect(self.root)
        payload = self.temporary / 'still-accounted-payload'
        payload.write_bytes(b'actual private capacity' * 4096)
        unreadable = fixture / 'unrelated'
        unreadable.chmod(0)
        try:
            after = check_disk_usage.inspect(self.root)
            self.assertEqual(after['errors'], [])
            self.assertEqual(after['verifiedEmptyOwnedFixtureDirectories'], 1)
            size = payload.stat().st_blocks * 512
            self.assertEqual(after['allocatedBytes'] - before['allocatedBytes'], size)
            self.assertEqual(after['artifactBytes'] - before['artifactBytes'], size)
            self.assertEqual(unreadable.lstat().st_mode & 0o777, 0)
        finally:
            owned_empty_fixture.finish(fixture)

    def test_external_files_count_in_total_artifact_and_cache_even_after_a_root_hard_link(self):
        before = check_disk_usage.inspect(self.root)
        source = self.root / 'source'
        source.write_bytes(b'bytes' * 2048)
        cache = self.temporary / '.cache'
        cache.mkdir()
        os.link(source, cache / 'shared')
        after = check_disk_usage.inspect(self.root)
        size = source.stat().st_blocks * 512
        self.assertEqual(after['allocatedBytes'] - before['allocatedBytes'], size)
        self.assertEqual(after['artifactBytes'] - before['artifactBytes'], size)
        self.assertEqual(after['cacheBytes'], size)
        self.assertEqual(after['errors'], [])
        self.assertTrue(any(row.get('kind') == 'owned-stage-temporary' for row in after['roots']))

    def test_failed_stage_relocation_preserves_bytes_inode_mode_and_mtime(self):
        file = self.temporary / 'failed.sqlite3'
        file.write_bytes(b'original failure')
        file.chmod(0o600)
        os.utime(file, ns=(1234567890123456, 1234567890123456))
        before = file.stat()
        destination = owned.transition(self.stage, 'relocated')
        retained = destination / file.name
        self.assertEqual(retained.read_bytes(), b'original failure')
        after = retained.stat()
        self.assertEqual((after.st_ino, after.st_mode, after.st_mtime_ns),
                         (before.st_ino, before.st_mode, before.st_mtime_ns))
        self.assertFalse(self.temporary.exists())
        self.assertEqual(owned.registered_roots([self.root]), ([], []))

    def test_only_removed_owned_temporary_directories_are_transient(self):
        payload = self.temporary / 'remaining-payload'
        payload.write_bytes(b'remaining capacity' * 1024)
        real_walk = os.walk
        for external, error_number in [(True, errno.ENOENT),
                                       (True, errno.EACCES),
                                       (False, errno.ENOENT)]:
            with self.subTest(external=external, errno=error_number):
                target = self.temporary if external else self.root
                def racing_walk(path, *args, **kwargs):
                    if Path(path) == target and kwargs.get('onerror').__name__ == 'walk_error':
                        kwargs['onerror'](OSError(error_number, 'scan race', str(target / 'gone')))
                    return real_walk(path, *args, **kwargs)
                with patch.object(check_disk_usage.os, 'walk', racing_walk):
                    result = check_disk_usage.inspect(self.root)
                transient = external and error_number == errno.ENOENT
                self.assertEqual(bool(result['errors']), not transient)
                self.assertEqual(result.get('transientTemporaryDirectoriesSkipped', 0), int(transient))
                self.assertGreaterEqual(result['artifactBytes'], payload.stat().st_blocks * 512)

    def test_completed_stage_removes_only_its_verified_owned_directory(self):
        other = self.root / 'other-data'
        other.write_text('keep')
        owned.transition(self.stage, 'removed')
        self.assertFalse(self.temporary.exists())
        self.assertEqual(other.read_text(), 'keep')
        self.assertEqual(owned.registered_roots([self.root]), ([], []))

    def test_nested_fixture_scan_allows_removed_directories_but_rejects_unreadable_ones(self):
        real_walk = os.walk
        for number in (errno.ENOENT, errno.EACCES):
            def fixture_walk(path, *args, **kwargs):
                if Path(path) == self.temporary:
                    kwargs['onerror'](OSError(number, 'fixture changed', str(self.temporary / 'finished')))
                return real_walk(path, *args, **kwargs)
            with patch.object(owned.os, 'walk', fixture_walk):
                roots, errors = owned.registered_roots([], temporary_roots=[self.temporary])
            self.assertEqual(roots, [])
            self.assertEqual(bool(errors), number == errno.EACCES)

    def test_changed_marker_prevents_deletion_and_surfaces_a_budget_error(self):
        marker = self.temporary / owned.MARKER
        marker.write_text(json.dumps({'stage': str(self.stage), 'nonce': 'changed'}))
        with self.assertRaisesRegex(ValueError, 'marker differs'):
            owned.transition(self.stage, 'removed')
        self.assertTrue(self.temporary.exists())
        result = check_disk_usage.inspect(self.root)
        self.assertTrue(result['errors'])

    def test_registry_cannot_redirect_accounting_or_cleanup_to_another_directory(self):
        other = self.root / 'other'
        other.mkdir()
        (other / 'keep').write_text('keep')
        registry = self.stage / owned.REGISTRY
        record = json.loads(registry.read_text())
        record['temporary'] = str(other)
        record['temporaryIdentity'] = owned.identity(other)
        registry.write_text(json.dumps(record))
        self.assertTrue(check_disk_usage.inspect(self.root)['errors'])
        with self.assertRaises(ValueError):
            owned.transition(self.stage, 'removed')
        self.assertEqual((other / 'keep').read_text(), 'keep')

    def test_nested_runner_temporary_is_counted_and_cannot_be_orphaned(self):
        nested_stage = self.temporary / 'fake-repo/artifacts/private/bounded-stage-child'
        nested_stage.mkdir(parents=True, mode=0o700)
        child = owned.create(nested_stage)
        try:
            before = check_disk_usage.inspect(self.root)
            file = child / '.cache/payload'
            file.parent.mkdir()
            file.write_bytes(b'child bytes' * 4096)
            after = check_disk_usage.inspect(self.root)
            size = file.stat().st_blocks * 512
            self.assertEqual(after['allocatedBytes'] - before['allocatedBytes'], size)
            self.assertEqual(after['artifactBytes'] - before['artifactBytes'], size)
            self.assertEqual(after['cacheBytes'], size)
            self.assertEqual(after['errors'], [])
            self.assertEqual(set(owned.registered_roots([self.root])[0]), {self.temporary, child})
            with self.assertRaisesRegex(ValueError, 'nested stage temporary'):
                owned.transition(self.stage, 'removed')
            self.assertTrue(child.exists())
            owned.transition(nested_stage, 'removed')
            owned.transition(self.stage, 'removed')
            self.assertEqual(owned.registered_roots([self.root]), ([], []))
        finally:
            if child.exists():
                shutil.rmtree(child)

    def test_retired_compile_cache_objects_remain_in_the_cache_budget(self):
        fixture = self.root / 'artifacts/private/finished-evidence-v1'
        cache = fixture / ('tsx-' + str(os.getuid()))
        cache.mkdir(parents=True)
        (cache / 'compiled').write_bytes(b'compiled test source' * 2048)
        (fixture / 'input.sqlite3').write_bytes(b'unique test input' * 2048)
        transforms = fixture / ('A' * 21) / 'ssr'
        transforms.mkdir(parents=True)
        (transforms / ('a' * 40)).write_bytes(b'Vitest temporary transformed module' * 2048)
        (transforms / 'entry.ts').write_bytes(b'ordinary SSR source fixture' * 2048)
        store = self.root / 'artifacts/private/immutable-test-objects'
        result = compact_fixture_archives.pack(fixture, store, True)
        record = json.loads(Path(result['reference']).read_text())
        row = next(row for row in record['files'] if row['path'].endswith('/compiled'))
        size = (store / row['content']['object']).stat().st_blocks * 512
        transformed = next(row for row in record['files'] if row['path'].endswith('/' + 'a' * 40))
        size += (store / transformed['content']['object']).stat().st_blocks * 512
        usage = check_disk_usage.inspect(self.root)
        self.assertEqual(usage['errors'], [])
        self.assertEqual(usage['cacheBytes'], size)
        self.assertGreaterEqual(usage['artifactBytes'], size)
        self.assertFalse(fixture.exists())

    def test_worktree_without_private_artifacts_is_an_empty_packed_cache_inventory(self):
        empty = self.root / 'empty-worktree'
        empty.mkdir()
        self.assertEqual(check_disk_usage.packed_fixture_cache_objects([empty]), (set(), []))

    def test_invalid_retirement_state_keeps_registry_and_payload_active(self):
        registry = (self.stage / owned.REGISTRY).read_bytes()
        with self.assertRaisesRegex(ValueError, 'unsupported'):
            owned.transition(self.stage, 'invalid')
        self.assertEqual((self.stage / owned.REGISTRY).read_bytes(), registry)
        self.assertTrue(self.temporary.exists())


if __name__ == '__main__':
    unittest.main()
