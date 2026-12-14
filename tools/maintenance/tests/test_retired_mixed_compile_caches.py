import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_auto_cleanup import AutoCleanupTest
import auto_cleanup
import check_disk_usage
import compact_fixture_archives as fixtures
import retired_mixed_compile_caches as mixed


class MixedCompileCacheTest(unittest.TestCase):
    setUp = AutoCleanupTest.setUp
    tearDown = AutoCleanupTest.tearDown
    compiled = b'__vite_ssr_exports__.test = true;\n//# sourceMappingURL=data:application/json;base64,e30=\n' * 1024

    def packed_cache(self, name, database=False):
        stage = self.root / 'artifacts/private' / name
        tree = stage / 'temp-evidence-v1'
        cache = tree / ('A' * 21) / 'ssr'
        cache.mkdir(parents=True)
        (cache / ('a' * 40)).write_bytes(self.compiled)
        if database:
            (tree / 'failed.sqlite3').write_bytes(b'unique failed database')
        result = stage / 'result.json'
        result.write_text(json.dumps({'finishedAt': '2026-12-15', 'passed': False, 'exitCode': 7}))
        (stage / 'command.log').write_text('Original failure')
        ref = fixtures.pack(tree, self.root / 'artifacts/private/content', True)['reference']
        return Path(ref), result

    def clean(self):
        return mixed.clean([self.root], [])

    def test_only_cache_is_removed_and_all_noncache_bytes_metadata_restore_twice(self):
        ref, result = self.packed_cache('bounded-stage-mixed', database=True)
        original = result.read_bytes()
        record = json.loads(ref.read_text())
        expected = {**record, 'files': [r for r in record['files'] if not mixed.compile_path(r['path'])]}
        before = sum(p.stat().st_blocks * 512 for p in (self.root / 'artifacts/private/content').iterdir())
        report = self.clean()
        self.assertGreater(report['allocatedBytesRemoved'], 0)
        self.assertEqual(result.read_bytes(), original)
        self.assertFalse(Path(str(ref) + '.retired.json').exists())
        with self.assertRaisesRegex(ValueError, '--without-retired-caches'):
            fixtures.restore(ref)
        for _ in range(2):
            restored = fixtures.restore(ref, True)
            root = Path(restored['restoredRoot'])
            self.assertFalse(restored['originalCompleteTemporaryRestored'])
            self.assertEqual(fixtures.inventory(root), {'files': [{k:v for k,v in r.items() if k != 'content'} for r in expected['files']], 'directories': expected['directories']})
            shutil.rmtree(root)
        after = sum(p.stat().st_blocks * 512 for p in (self.root / 'artifacts/private/content').iterdir())
        self.assertEqual(before - after, report['allocatedBytesRemoved'])
        self.assertEqual(self.clean()['allocatedBytesRemoved'], 0)
        self.assertEqual(check_disk_usage.inspect(self.root)['errors'], [])

    def test_shared_database_owner_keeps_the_same_object(self):
        ref, _ = self.packed_cache('bounded-stage-shared-mixed', database=True)
        other = self.root / 'artifacts/private/unique-input-evidence-v1'
        other.mkdir()
        (other / 'input.sqlite3').write_bytes(self.compiled)
        kept = Path(fixtures.pack(other, self.root / 'artifacts/private/content', True)['reference'])
        self.clean()
        fixtures.restore(kept)
        self.assertEqual((other / 'input.sqlite3').read_bytes(), self.compiled)
        self.assertEqual(check_disk_usage.inspect(self.root)['errors'], [])

    def test_database_cannot_be_added_to_retired_member_proof(self):
        ref, _ = self.packed_cache('bounded-stage-invalid-mixed', database=True)
        self.clean()
        marker = mixed.marker_path(ref)
        proof = json.loads(marker.read_text())
        proof['members'].append('failed.sqlite3')
        marker.write_text(json.dumps(proof))
        with self.assertRaisesRegex(ValueError, 'non-compiler'):
            fixtures.restore(ref, True)
        self.assertTrue(check_disk_usage.inspect(self.root)['errors'])

    def test_active_stage_or_incomplete_open_file_inspection_keeps_every_object(self):
        ref, _ = self.packed_cache('bounded-stage-active-mixed', database=True)
        original_output = subprocess.check_output
        def stage_in_use(command, **kwargs):
            if command[0] == 'ps':
                return str(ref.parent)
            return original_output(command, **kwargs)
        with patch.object(mixed.subprocess, 'check_output', side_effect=stage_in_use):
            self.assertEqual(self.clean()['removed'], [])
        self.assertFalse(mixed.marker_path(ref).exists())
        original = subprocess.run
        def incomplete(command, **kwargs):
            if command[0] == 'lsof':
                return subprocess.CompletedProcess(command, 1, b'', b'inspection failed')
            return original(command, **kwargs)
        with patch.object(mixed.subprocess, 'run', side_effect=incomplete):
            self.assertTrue(self.clean()['skipped'])
        self.assertFalse(mixed.marker_path(ref).exists())
        fixtures.restore(ref)

    def test_unknown_owner_blocks_every_deletion(self):
        ref, _ = self.packed_cache('bounded-stage-unknown-owner', database=True)
        record = json.loads(ref.read_text())
        (self.root / 'artifacts/private/unknown.packed.json').write_text(json.dumps({'store': record['store'], 'kind': 'unknown'}))
        with self.assertRaisesRegex(ValueError, 'unrecognized'):
            self.clean()
        self.assertFalse(mixed.marker_path(ref).exists())
        fixtures.restore(ref)

    def test_cache_and_database_members_in_same_reference_share_no_retirement(self):
        stage = self.root / 'artifacts/private/bounded-stage-internal-shared'
        tree = stage / 'temp-evidence-v1'
        cache = tree / ('A' * 21) / 'ssr'
        cache.mkdir(parents=True)
        (cache / ('a' * 40)).write_bytes(self.compiled)
        (tree / 'unique.sqlite3').write_bytes(self.compiled)
        (stage / 'result.json').write_text(json.dumps({'finishedAt': '2026-12-15', 'passed': False}))
        (stage / 'command.log').write_text('original failure')
        ref = Path(fixtures.pack(tree, self.root / 'artifacts/private/content', True)['reference'])
        self.assertEqual(self.clean()['allocatedBytesRemoved'], 0)
        fixtures.restore(ref, True)
        self.assertEqual((tree / 'unique.sqlite3').read_bytes(), self.compiled)

    def test_database_under_a_compiler_shaped_path_is_preserved(self):
        stage = self.root / 'artifacts/private/bounded-stage-disguised-data'
        tree = stage / 'temp-evidence-v1'
        cache = tree / ('A' * 21) / 'ssr'
        cache.mkdir(parents=True)
        (cache / ('a' * 40)).write_bytes(b'SQLite format 3\x00unique database')
        (tree / 'unknown-input').write_bytes(b'keep')
        (stage / 'result.json').write_text(json.dumps({'finishedAt': '2026-12-15', 'passed': False}))
        (stage / 'command.log').write_text('original failure')
        ref = Path(fixtures.pack(tree, self.root / 'artifacts/private/content', True)['reference'])
        self.assertEqual(self.clean()['allocatedBytesRemoved'], 0)
        self.assertFalse(mixed.marker_path(ref).exists())
        fixtures.restore(ref)
        self.assertEqual((cache / ('a' * 40)).read_bytes(), b'SQLite format 3\x00unique database')

    def test_exactly_retired_original_command_log_is_verified_without_expansion(self):
        import hashlib
        import compact_result_archives as results
        ref, result = self.packed_cache('bounded-stage-packed-log', database=True)
        log = ref.parent / 'command.log'
        raw = b'Original failed test observation\n' * 32768
        log.write_bytes(raw)
        with patch.object(results, 'runtime_cwds', return_value=[]):
            packed = results.pack(self.root, log, self.root / 'artifacts/private/results', 'Ended original failed command log', True)
        self.assertTrue(packed['packed'])
        self.assertFalse(log.exists())
        original = result.read_bytes()
        self.assertGreater(self.clean()['allocatedBytesRemoved'], 0)
        proof = json.loads(mixed.marker_path(ref).read_text())
        self.assertEqual(proof['originalCommandLogSha256'], hashlib.sha256(raw).hexdigest())
        self.assertEqual(result.read_bytes(), original)
        self.assertFalse(log.exists())
        fixtures.restore(ref, True)

    def test_additional_inode_alias_keeps_its_member_and_allows_other_cache_cleanup(self):
        ref, _ = self.packed_cache('bounded-stage-aliased-cache', database=True)
        record = json.loads(ref.read_text())
        cache = next(r for r in record['files'] if mixed.compile_path(r['path']))
        path = Path(record['store']) / cache['content']['object']
        os.link(path, self.root / 'unknown-alias')
        report = self.clean()
        self.assertEqual(report['allocatedBytesRemoved'], 0)
        self.assertTrue(report['skipped'])
        self.assertTrue(path.exists())
        self.assertFalse(mixed.marker_path(ref).exists())
        fixtures.restore(ref)
        self.assertEqual((Path(record['originalRoot']) / cache['path']).read_bytes(), self.compiled)


if __name__ == '__main__':
    unittest.main()
